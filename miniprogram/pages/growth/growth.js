const cloud = require('../../utils/cloud');
const utils = require('../../utils/babyUtils');

Page({
  data: {
    darkMode: false,
    baby: null,
    metric: 'weightKg',
    latestWeight: '--',
    latestHeight: '--',
    latestHead: '--',
    latestTemp: '--',
    growthHistory: [],
    hasChartPoints: false,
    sheetOpen: false,
    formWeightKg: '',
    formHeightCm: '',
    formHeadCm: '',
    formDate: utils.formatDateKey(new Date()),
    formNote: '',
  },

  async onShow() {
    const app = getApp();
    const dark = !!app.globalData.darkMode;
    this.setData({ darkMode: dark });
    wx.setNavigationBarColor({
      frontColor: dark ? '#ffffff' : '#000000',
      backgroundColor: dark ? '#0F1419' : '#F6F8FA',
    });
    await this.loadData();
  },

  async loadData() {
    const app = getApp();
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

    const growthLogs = logs
      .filter((l) => l.category === 'growth')
      .sort((a, b) => new Date(a.occurredAt).getTime() - new Date(b.occurredAt).getTime());

    const rev = [...growthLogs].reverse();
    const lw = rev.find((l) => l.weightKg !== undefined);
    const lh = rev.find((l) => l.heightCm !== undefined);
    const lhc = rev.find((l) => l.headCm !== undefined);
    const lt = rev.find((l) => l.tempC !== undefined);

    const growthHistory = rev.map((l) => ({
      ...l,
      summaryLine: utils.formatLogMetric(l) || '体测记录',
    }));

    this.setData(
      {
        baby,
        latestWeight: lw ? lw.weightKg : '--',
        latestHeight: lh ? lh.heightCm : '--',
        latestHead: lhc ? lhc.headCm : '--',
        latestTemp: lt ? lt.tempC : '--',
        growthLogs,
        growthHistory,
      },
      () => {
        this._drawCurve();
      }
    );
  },

  onSwitchMetric(e) {
    this.setData({ metric: e.currentTarget.dataset.metric }, () => {
      this._drawCurve();
    });
  },

  _drawCurve() {
    const { growthLogs = [], metric, darkMode } = this.data;
    const points = growthLogs
      .filter((l) => typeof l[metric] === 'number' && l[metric] > 0)
      .slice(-8)
      .map((l) => ({
        label: l.dateKey.slice(5),
        value: Number(l[metric]),
      }));

    if (points.length === 0) {
      this.setData({ hasChartPoints: false });
      return;
    }

    this.setData({ hasChartPoints: true }, () => {
      const query = wx.createSelectorQuery();
      query
        .select('#growthCanvas')
        .fields({ node: true, size: true })
        .exec((res) => {
          if (!res || !res[0] || !res[0].node) return;
          const canvas = res[0].node;
          const ctx = canvas.getContext('2d');
          const dpr = wx.getSystemInfoSync().pixelRatio || 2;
          const width = res[0].width;
          const height = res[0].height;
          canvas.width = width * dpr;
          canvas.height = height * dpr;
          ctx.scale(dpr, dpr);
          ctx.clearRect(0, 0, width, height);

          const vals = points.map((p) => p.value);
          const min = Math.min(...vals);
          const max = Math.max(...vals);
          const span = max - min || 1;
          const padX = 28;
          const padY = 26;

          const coords = points.map((p, i) => ({
            ...p,
            x:
              points.length === 1
                ? width / 2
                : padX + (i / (points.length - 1)) * (width - padX * 2),
            y: height - padY - ((p.value - min) / span) * (height - padY * 2),
          }));

          ctx.strokeStyle = '#BE185D';
          ctx.lineWidth = 2.5;
          ctx.lineJoin = 'round';
          ctx.lineCap = 'round';
          ctx.beginPath();
          coords.forEach((c, idx) => {
            if (idx === 0) ctx.moveTo(c.x, c.y);
            else ctx.lineTo(c.x, c.y);
          });
          ctx.stroke();

          ctx.font = '10px sans-serif';
          ctx.textAlign = 'center';
          coords.forEach((c) => {
            ctx.fillStyle = '#BE185D';
            ctx.beginPath();
            ctx.arc(c.x, c.y, 4, 0, Math.PI * 2);
            ctx.fill();

            ctx.fillStyle = darkMode ? '#E2E8F0' : '#0F172A';
            ctx.fillText(String(c.value), c.x, c.y - 9);

            ctx.fillStyle = '#94A3B8';
            ctx.fillText(c.label, c.x, height - 6);
          });
        });
    });
  },

  onOpenSheet() {
    this.setData({
      sheetOpen: true,
      formWeightKg: '',
      formHeightCm: '',
      formHeadCm: '',
      formDate: utils.formatDateKey(new Date()),
      formNote: '',
    });
  },

  noop() {},

  onCloseSheet() {
    this.setData({ sheetOpen: false });
  },

  onInput(e) {
    const { field } = e.currentTarget.dataset;
    this.setData({ [field]: e.detail.value });
  },

  async onSaveMeasurement() {
    const { baby, formWeightKg, formHeightCm, formHeadCm, formDate, formNote } = this.data;
    if (!baby) return;
    if (!formWeightKg && !formHeightCm && !formHeadCm) {
      wx.showToast({ title: '请至少填写一项测量数据', icon: 'none' });
      return;
    }

    const payload = {
      category: 'growth',
      subType: 'measurement',
      occurredAt: new Date(`${formDate.replace(/-/g, '/')} 12:00:00`).toISOString(),
      dateKey: formDate,
      caregiver: baby.caregiverName || '妈妈',
      note: (formNote || '').trim(),
    };
    if (formWeightKg && Number(formWeightKg) > 0) payload.weightKg = Number(formWeightKg);
    if (formHeightCm && Number(formHeightCm) > 0) payload.heightCm = Number(formHeightCm);
    if (formHeadCm && Number(formHeadCm) > 0) payload.headCm = Number(formHeadCm);

    wx.showLoading({ title: '保存中...' });
    try {
      await cloud.saveLog(baby._id, payload);
      const app = getApp();
      app.globalData.logs = await cloud.listLogs(baby._id);
      this.setData({ sheetOpen: false });
      await this.loadData();
      wx.showToast({ title: '已记录', icon: 'success' });
    } catch (err) {
      wx.showToast({ title: err.message || '保存失败', icon: 'none' });
    } finally {
      wx.hideLoading();
    }
  },
});
