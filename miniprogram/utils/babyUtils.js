const CATEGORY_LABELS = {
  feeding: '喂奶',
  sleep: '睡眠',
  diaper: '换尿布',
  growth: '成长',
  note: '随手记',
};

const SUBTYPE_LABELS = {
  breast_left: '左侧亲喂',
  breast_right: '右侧亲喂',
  bottle_breast: '瓶喂母乳',
  bottle_formula: '配方奶',
  solids: '辅食',
  nap: '白天小睡',
  night_sleep: '夜间睡眠',
  wet: '嘘嘘',
  dirty: '便便',
  mixed: '嘘嘘+便便',
  measurement: '身高体重',
  temperature: '体温测量',
  milestone: '成长里程碑',
  daily_note: '日常随手记',
};

function formatDateKey(dateInput) {
  const d = dateInput ? new Date(dateInput) : new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatTimeShort(isoStr) {
  if (!isoStr) return '--:--';
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return '--:--';
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

function formatTimeAgo(isoStr, nowMs) {
  if (!isoStr) return '暂无记录';
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return '暂无记录';
  const diffMin = Math.floor(((nowMs || Date.now()) - d.getTime()) / 60000);
  if (diffMin < 0) return '稍后';
  if (diffMin < 1) return '刚刚';
  if (diffMin < 60) return `${diffMin}分钟前`;
  const h = Math.floor(diffMin / 60);
  const m = diffMin % 60;
  if (h < 24) return m > 0 ? `${h}小时${m}分前` : `${h}小时前`;
  return `${Math.floor(h / 24)}天前`;
}

function formatDurationCompact(minutes) {
  if (!minutes || minutes <= 0) return '0分钟';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m}分钟`;
  if (m === 0) return `${h}小时`;
  return `${h}小时${m}分`;
}

function formatElapsedClock(ms) {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) {
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function formatBabyAge(birthDateStr) {
  if (!birthDateStr) return '';
  const birth = new Date(`${birthDateStr.replace(/-/g, '/')} 00:00:00`);
  const now = new Date();
  if (Number.isNaN(birth.getTime()) || birth > now) return '即将迎新';
  const diffDays = Math.floor((now.getTime() - birth.getTime()) / 86400000);
  if (diffDays < 30) return `出生第 ${diffDays + 1} 天`;

  let months = (now.getFullYear() - birth.getFullYear()) * 12 + (now.getMonth() - birth.getMonth());
  let days = now.getDate() - birth.getDate();
  if (days < 0) {
    months -= 1;
    const prevDays = new Date(now.getFullYear(), now.getMonth(), 0).getDate();
    days += prevDays;
  }
  if (months >= 12) {
    const y = Math.floor(months / 12);
    const rem = months % 12;
    return rem > 0 ? `${y}岁${rem}个月` : `${y}周岁`;
  }
  return days > 0 ? `${months}个月${days}天` : `${months}个月`;
}

function getRecentDays(count = 7) {
  const today = new Date();
  const todayKey = formatDateKey(today);
  const weekdays = ['日', '一', '二', '三', '四', '五', '六'];
  const list = [];
  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(today.getDate() - i);
    const key = formatDateKey(d);
    list.push({
      dateKey: key,
      weekday: key === todayKey ? '今' : weekdays[d.getDay()],
      dayNum: String(d.getDate()),
      isToday: key === todayKey,
    });
  }
  return list;
}

function computeDailySummary(logs, dateKey) {
  const dayLogs = (logs || []).filter((l) => l.dateKey === dateKey);
  let totalFeedMl = 0;
  let feedCount = 0;
  let breastMin = 0;
  let totalSleepMin = 0;
  let sleepCount = 0;
  let wetCount = 0;
  let dirtyCount = 0;

  dayLogs.forEach((log) => {
    if (log.category === 'feeding') {
      feedCount += 1;
      if (log.amountMl) totalFeedMl += Number(log.amountMl) || 0;
      if (log.durationMin) breastMin += Number(log.durationMin) || 0;
    } else if (log.category === 'sleep') {
      sleepCount += 1;
      if (log.durationMin) totalSleepMin += Number(log.durationMin) || 0;
    } else if (log.category === 'diaper') {
      if (log.subType === 'wet') wetCount += 1;
      else if (log.subType === 'dirty') dirtyCount += 1;
      else if (log.subType === 'mixed') {
        wetCount += 1;
        dirtyCount += 1;
      }
    }
  });

  return {
    totalFeedMl,
    feedCount,
    breastMin,
    totalSleepMin,
    sleepCount,
    wetCount,
    dirtyCount,
    diaperTotal: dayLogs.filter((l) => l.category === 'diaper').length,
  };
}

function formatLogMetric(log) {
  const parts = [];
  if (log.amountMl !== undefined && log.amountMl !== null) parts.push(`${log.amountMl} ml`);
  if (log.durationMin !== undefined && log.durationMin !== null) parts.push(formatDurationCompact(log.durationMin));
  if (log.weightKg !== undefined && log.weightKg !== null) parts.push(`${log.weightKg} kg`);
  if (log.heightCm !== undefined && log.heightCm !== null) parts.push(`${log.heightCm} cm`);
  if (log.headCm !== undefined && log.headCm !== null) parts.push(`头围 ${log.headCm} cm`);
  if (log.tempC !== undefined && log.tempC !== null) parts.push(`${log.tempC} °C`);
  if (log.diaperColor) parts.push(log.diaperColor);
  return parts.join(' · ');
}

module.exports = {
  CATEGORY_LABELS,
  SUBTYPE_LABELS,
  formatDateKey,
  formatTimeShort,
  formatTimeAgo,
  formatDurationCompact,
  formatElapsedClock,
  formatBabyAge,
  getRecentDays,
  computeDailySummary,
  formatLogMetric,
};
