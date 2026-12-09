const LOCAL_BABIES_KEY = 'sprout_mp_local_babies_v1';
const LOCAL_LOGS_KEY = 'sprout_mp_local_logs_v1';

function getAppInstance() {
  return getApp();
}

function makeLocalId(prefix) {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function makeLocalInviteCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return code;
}

async function callCloud(action, payload = {}) {
  const res = await wx.cloud.callFunction({
    name: 'babySync',
    data: { action, ...payload },
  });
  const result = res.result || {};
  if (!result.ok) {
    throw new Error(result.error || '云函数调用失败');
  }
  return result;
}

async function listBabies() {
  const app = getAppInstance();
  if (app.globalData.cloudReady) {
    const res = await callCloud('listBabies');
    app.globalData.babies = res.babies || [];
    app.globalData.openid = res.openid || '';
    return app.globalData.babies;
  }
  const local = wx.getStorageSync(LOCAL_BABIES_KEY) || [];
  app.globalData.babies = local;
  return local;
}

async function createBaby(payload) {
  const app = getAppInstance();
  if (app.globalData.cloudReady) {
    const res = await callCloud('createBaby', { payload });
    const baby = res.baby;
    app.globalData.babies = [...(app.globalData.babies || []), baby];
    app.globalData.activeBabyId = baby._id;
    wx.setStorageSync('sprout_active_baby_id', baby._id);
    return baby;
  }

  const baby = {
    _id: makeLocalId('baby'),
    inviteCode: makeLocalInviteCode(),
    name: payload.name || '小萌芽',
    birthDate: payload.birthDate,
    gender: payload.gender || 'unspecified',
    targetFeedMl: Number(payload.targetFeedMl) || 720,
    targetSleepHours: Number(payload.targetSleepHours) || 14,
    caregiverName: payload.caregiverName || '妈妈',
  };
  const list = [...(wx.getStorageSync(LOCAL_BABIES_KEY) || []), baby];
  wx.setStorageSync(LOCAL_BABIES_KEY, list);
  app.globalData.babies = list;
  app.globalData.activeBabyId = baby._id;
  wx.setStorageSync('sprout_active_baby_id', baby._id);
  return baby;
}

async function updateBaby(babyId, payload) {
  const app = getAppInstance();
  if (app.globalData.cloudReady) {
    const res = await callCloud('updateBaby', { babyId, payload });
    app.globalData.babies = (app.globalData.babies || []).map((b) =>
      b._id === babyId ? res.baby : b
    );
    return res.baby;
  }

  const list = (wx.getStorageSync(LOCAL_BABIES_KEY) || []).map((b) =>
    b._id === babyId ? { ...b, ...payload } : b
  );
  wx.setStorageSync(LOCAL_BABIES_KEY, list);
  app.globalData.babies = list;
  return list.find((b) => b._id === babyId);
}

async function joinBabyByCode(inviteCode) {
  const app = getAppInstance();
  if (!app.globalData.cloudReady) {
    throw new Error('请先在 app.js 配置 cloudEnvId 开通云开发后再使用邀请码同步');
  }
  const res = await callCloud('joinBaby', { inviteCode });
  const joined = res.baby;
  const exists = (app.globalData.babies || []).some((b) => b._id === joined._id);
  app.globalData.babies = exists
    ? app.globalData.babies.map((b) => (b._id === joined._id ? joined : b))
    : [...(app.globalData.babies || []), joined];
  app.globalData.activeBabyId = joined._id;
  wx.setStorageSync('sprout_active_baby_id', joined._id);
  return joined;
}

// Read old records under the photo category without rewriting stored history.
function normalizeLog(log) {
  if (log.category !== 'diaper') return log;
  return { ...log, category: 'note', subType: 'daily_note' };
}

async function listLogs(babyId, { includePhotoUrls = false } = {}) {
  const app = getAppInstance();
  if (!babyId) return [];
  if (app.globalData.cloudReady) {
    const res = await callCloud('listLogs', { babyId, includePhotoUrls });
    const sorted = (res.logs || []).map(normalizeLog).sort(
      (a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime()
    );
    app.globalData.logs = sorted;
    if (includePhotoUrls && res.photoUrls) {
      return sorted.map((log) => ({
        ...log,
        photoSources: Array.isArray(log.photos)
          ? log.photos.map((fileId) => res.photoUrls[fileId] || fileId)
          : [],
      }));
    }
    return sorted;
  }
  const all = wx.getStorageSync(LOCAL_LOGS_KEY) || [];
  const filtered = all
    .filter((l) => l.babyId === babyId)
    .map(normalizeLog)
    .sort((a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime());
  app.globalData.logs = filtered;
  return filtered;
}

async function saveLog(babyId, payload, logId) {
  const app = getAppInstance();
  if (app.globalData.cloudReady) {
    const res = await callCloud('saveLog', { babyId, logId, payload });
    return res.log;
  }

  const all = wx.getStorageSync(LOCAL_LOGS_KEY) || [];
  if (logId) {
    const next = all.map((l) => (l._id === logId ? { ...l, ...payload, babyId } : l));
    wx.setStorageSync(LOCAL_LOGS_KEY, next);
    return next.find((l) => l._id === logId);
  }
  const newLog = {
    _id: makeLocalId('log'),
    babyId,
    ...payload,
  };
  wx.setStorageSync(LOCAL_LOGS_KEY, [newLog, ...all]);
  return newLog;
}

async function deleteLog(babyId, logId) {
  const app = getAppInstance();
  if (app.globalData.cloudReady) {
    await callCloud('deleteLog', { babyId, logId });
    return;
  }
  const all = wx.getStorageSync(LOCAL_LOGS_KEY) || [];
  wx.setStorageSync(
    LOCAL_LOGS_KEY,
    all.filter((l) => l._id !== logId)
  );
}

function getActiveBaby(babies) {
  const app = getAppInstance();
  const list = babies || app.globalData.babies || [];
  if (list.length === 0) return null;
  const active = list.find((b) => b._id === app.globalData.activeBabyId);
  if (active) return active;
  app.globalData.activeBabyId = list[0]._id;
  wx.setStorageSync('sprout_active_baby_id', list[0]._id);
  return list[0];
}

module.exports = {
  listBabies,
  createBaby,
  updateBaby,
  joinBabyByCode,
  listLogs,
  saveLog,
  deleteLog,
  getActiveBaby,
};
