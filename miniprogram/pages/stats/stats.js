const cloud = require('../../utils/cloud');
const utils = require('../../utils/babyUtils');

Page({
  data: {
    darkMode: false,
    baby: null,
    series: [],
    selectedIdx: 6,
    activeDay: null,
    avgFeedMl: 0,
    avgSleepHours: '0.0',
  },

  async onShow() {
    const app = getApp();
    const dark = !!app.globalData.darkMode;
    this.setData({ darkMode: dark });
    wx.setNavigationBarColor({
      frontColor: dark ? '#ffffff' : '#000000',
      backgroundColor: dark ? '#0F1419' : '#F6F8FA',
    });

    const babies = app.globalData.babies.length
      ? app.globalData.babies
      : await cloud.listBabies();
    const baby = cloud.getActiveBaby(babies);
    if (!baby) {
      this.setData({ baby: null });
      return;
    }

    const logs = app.globalData.logs.length
      ? app.globalData.logs
      : await cloud.listLogs(baby._id);

    const days = utils.getRecentDays(7);
    const rawSeries = days.map((d) => {
      const s = utils.computeDailySummary(logs, d.dateKey);
      return {
        ...d,
        ...s,
        sleepHours: Number((s.totalSleepMin / 60).toFixed(1)),
      };
    });

    const maxFeed = Math.max(baby.targetFeedMl || 720, ...rawSeries.map((d) => d.totalFeedMl), 400);
    const maxSleep = Math.max(baby.targetSleepHours || 14, ...rawSeries.map((d) => d.sleepHours), 12);

    const series = rawSeries.map((d) => ({
      ...d,
      feedBarPct: d.totalFeedMl > 0 ? Math.max(8, Math.round((d.totalFeedMl / maxFeed) * 100)) : 4,
      sleepBarPct: d.sleepHours > 0 ? Math.max(8, Math.round((d.sleepHours / maxSleep) * 100)) : 4,
    }));

    const feedDays = series.filter((d) => d.totalFeedMl > 0);
    const avgFeedMl = feedDays.length
      ? Math.round(feedDays.reduce((a, b) => a + b.totalFeedMl, 0) / feedDays.length)
      : 0;

    const sleepDays = series.filter((d) => d.sleepHours > 0);
    const avgSleepHours = sleepDays.length
      ? (sleepDays.reduce((a, b) => a + b.sleepHours, 0) / sleepDays.length).toFixed(1)
      : '0.0';

    const idx = this.data.selectedIdx;
    this.setData({
      baby,
      series,
      avgFeedMl,
      avgSleepHours,
      activeDay: series[idx] || series[series.length - 1],
    });
  },

  onSelectBar(e) {
    const { idx } = e.currentTarget.dataset;
    this.setData({
      selectedIdx: idx,
      activeDay: this.data.series[idx],
    });
  },
});
