const cloud = require('wx-server-sdk');

cloud.init({
  env: cloud.DYNAMIC_CURRENT_ENV,
});

const db = cloud.database();
const _ = db.command;

function generateInviteCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return code;
}

function clampNumber(val, min, max, fallback) {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

function sanitizeString(val, maxLen, fallback = '') {
  if (typeof val !== 'string') return fallback;
  return val.trim().slice(0, maxLen);
}

async function assertBabyMember(babyId, openid) {
  if (!babyId) {
    throw new Error('缺少 babyId');
  }
  const res = await db.collection('babies').doc(babyId).get();
  const baby = res.data;
  if (!baby || !Array.isArray(baby.memberOpenIds) || !baby.memberOpenIds.includes(openid)) {
    throw new Error('无权访问该宝宝档案');
  }
  return baby;
}

async function getPhotoUrls(logs, babyId, envId) {
  if (!envId) return {};
  const fileIds = new Set();
  for (const log of logs) {
    if (!Array.isArray(log.photos)) continue;
    for (const fileId of log.photos) {
      if (typeof fileId !== 'string') continue;
      const match = /^cloud:\/\/([\w-]+)\.[\w-]+\/baby-photos\/([\w-]+)\/[\w-]+\.[a-z\d]+$/i.exec(fileId);
      if (match && match[1] === envId && match[2] === babyId) fileIds.add(fileId);
    }
  }

  const urls = {};
  const files = Array.from(fileIds);
  const batches = [];
  for (let start = 0; start < files.length; start += 50) {
    const fileList = files.slice(start, start + 50).map((fileID) => ({ fileID, maxAge: 600 }));
    batches.push(cloud.getTempFileURL({ fileList }));
  }
  for (const batch of await Promise.allSettled(batches)) {
    if (batch.status === 'rejected') {
      console.warn('无法生成家庭照片临时链接');
      continue;
    }
    for (const file of batch.value.fileList || []) {
      if (file.status === 0 && file.tempFileURL && fileIds.has(file.fileID)) {
        urls[file.fileID] = file.tempFileURL;
      }
    }
  }
  return urls;
}

exports.main = async (event) => {
  const wxContext = cloud.getWXContext();
  const openid = wxContext.OPENID;
  const { action } = event || {};

  if (!openid) {
    return { ok: false, error: '无法获取微信身份标识' };
  }

  try {
    if (action === 'getOpenId') {
      return { ok: true, openid };
    }

    if (action === 'listBabies') {
      const res = await db
        .collection('babies')
        .where({ memberOpenIds: openid })
        .limit(20)
        .get();
      return { ok: true, babies: res.data || [], openid };
    }

    if (action === 'createBaby') {
      const p = event.payload || {};
      const inviteCode = generateInviteCode();
      const docData = {
        ownerOpenId: openid,
        memberOpenIds: [openid],
        inviteCode,
        name: sanitizeString(p.name, 40, '小萌芽') || '小萌芽',
        birthDate: sanitizeString(p.birthDate, 10, new Date().toISOString().slice(0, 10)),
        gender: ['boy', 'girl', 'unspecified'].includes(p.gender) ? p.gender : 'unspecified',
        targetFeedMl: Math.round(clampNumber(p.targetFeedMl, 100, 2500, 720)),
        targetSleepHours: Number(clampNumber(p.targetSleepHours, 4, 22, 14).toFixed(1)),
        caregiverName: sanitizeString(p.caregiverName, 40, '妈妈') || '妈妈',
        createdAt: db.serverDate(),
        updatedAt: db.serverDate(),
      };
      const addRes = await db.collection('babies').add({ data: docData });
      return {
        ok: true,
        baby: { _id: addRes._id, ...docData },
      };
    }

    if (action === 'joinBaby') {
      const code = sanitizeString(event.inviteCode, 12).toUpperCase();
      if (!code) {
        return { ok: false, error: '请输入家庭邀请码' };
      }
      const queryRes = await db
        .collection('babies')
        .where({ inviteCode: code })
        .limit(1)
        .get();
      const target = (queryRes.data || [])[0];
      if (!target) {
        return { ok: false, error: '未找到该邀请码对应的宝宝档案' };
      }
      await db.collection('babies').doc(target._id).update({
        data: {
          memberOpenIds: _.addToSet(openid),
          updatedAt: db.serverDate(),
        },
      });
      const updated = await db.collection('babies').doc(target._id).get();
      return { ok: true, baby: updated.data };
    }

    if (action === 'updateBaby') {
      const { babyId, payload = {} } = event;
      await assertBabyMember(babyId, openid);
      const updateData = {
        name: sanitizeString(payload.name, 40, '小萌芽') || '小萌芽',
        birthDate: sanitizeString(payload.birthDate, 10),
        gender: ['boy', 'girl', 'unspecified'].includes(payload.gender)
          ? payload.gender
          : 'unspecified',
        targetFeedMl: Math.round(clampNumber(payload.targetFeedMl, 100, 2500, 720)),
        targetSleepHours: Number(clampNumber(payload.targetSleepHours, 4, 22, 14).toFixed(1)),
        caregiverName: sanitizeString(payload.caregiverName, 40, '妈妈') || '妈妈',
        updatedAt: db.serverDate(),
      };
      await db.collection('babies').doc(babyId).update({ data: updateData });
      const updated = await db.collection('babies').doc(babyId).get();
      return { ok: true, baby: updated.data };
    }

    if (action === 'listLogs') {
      const { babyId } = event;
      await assertBabyMember(babyId, openid);
      const res = await db
        .collection('logs')
        .where({ babyId })
        .orderBy('occurredAt', 'desc')
        .limit(250)
        .get();
      const logs = res.data || [];
      const photoUrls = event.includePhotoUrls === true
        ? await getPhotoUrls(logs, babyId, wxContext.ENV)
        : {};
      return { ok: true, logs, photoUrls };
    }

    if (action === 'saveLog') {
      const { babyId, logId, payload = {} } = event;
      await assertBabyMember(babyId, openid);

      const category = ['feeding', 'sleep', 'growth', 'note'].includes(payload.category)
        ? payload.category
        : 'note';

      const docData = {
        babyId,
        authorOpenId: openid,
        category,
        subType: payload.category === 'diaper'
          ? 'daily_note'
          : sanitizeString(payload.subType, 40, 'daily_note') || 'daily_note',
        occurredAt: sanitizeString(payload.occurredAt, 40, new Date().toISOString()),
        dateKey: sanitizeString(payload.dateKey, 10, new Date().toISOString().slice(0, 10)),
        caregiver: sanitizeString(payload.caregiver, 30, '妈妈'),
        note: sanitizeString(payload.note, 300, ''),
        updatedAt: db.serverDate(),
      };

      if (payload.amountMl !== undefined && payload.amountMl !== null && payload.amountMl !== '') {
        docData.amountMl = Math.round(clampNumber(payload.amountMl, 0, 1000, 0));
      }
      if (payload.durationMin !== undefined && payload.durationMin !== null && payload.durationMin !== '') {
        docData.durationMin = Math.round(clampNumber(payload.durationMin, 0, 1440, 0));
      }
      if (payload.weightKg !== undefined && payload.weightKg !== null && Number(payload.weightKg) > 0) {
        docData.weightKg = Number(clampNumber(payload.weightKg, 0.2, 50, 0).toFixed(2));
      }
      if (payload.heightCm !== undefined && payload.heightCm !== null && Number(payload.heightCm) > 0) {
        docData.heightCm = Number(clampNumber(payload.heightCm, 10, 150, 0).toFixed(1));
      }
      if (payload.headCm !== undefined && payload.headCm !== null && Number(payload.headCm) > 0) {
        docData.headCm = Number(clampNumber(payload.headCm, 10, 80, 0).toFixed(1));
      }
      if (payload.tempC !== undefined && payload.tempC !== null && Number(payload.tempC) >= 34) {
        docData.tempC = Number(clampNumber(payload.tempC, 34, 43, 36.5).toFixed(1));
      }
      if (Array.isArray(payload.photos)) {
        docData.photos = payload.photos
          .filter((item) => typeof item === 'string' && item.trim())
          .map((item) => item.trim().slice(0, 300))
          .slice(0, 4);
      }

      if (logId) {
        await db.collection('logs').doc(logId).update({ data: docData });
        return { ok: true, log: { _id: logId, ...docData } };
      } else {
        docData.createdAt = db.serverDate();
        const addRes = await db.collection('logs').add({ data: docData });
        return { ok: true, log: { _id: addRes._id, ...docData } };
      }
    }

    if (action === 'deleteLog') {
      const { babyId, logId } = event;
      await assertBabyMember(babyId, openid);
      if (!logId) return { ok: false, error: '缺少 logId' };
      await db.collection('logs').doc(logId).remove();
      return { ok: true };
    }

    return { ok: false, error: `未知操作: ${action}` };
  } catch (err) {
    return { ok: false, error: err.message || '云端请求失败' };
  }
};
