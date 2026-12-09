const cloud = require('../../utils/cloud');
const utils = require('../../utils/babyUtils');

const TIMER_KEY = 'sprout_active_timer_v1';

const DEFAULT_SUBTYPES = {
  feeding: 'bottle_formula',
  sleep: 'nap',
  growth: 'measurement',
  note: 'daily_note',
};

const SUBTYPE_OPTIONS = {
  feeding: [
    { key: 'bottle_formula', label: '配方奶' },
    { key: 'bottle_breast', label: '瓶喂母乳' },
    { key: 'breast_left', label: '左侧亲喂' },
    { key: 'breast_right', label: '右侧亲喂' },
    { key: 'solids', label: '辅食' },
  ],
  sleep: [
    { key: 'nap', label: '白天小睡' },
    { key: 'night_sleep', label: '夜间睡眠' },
  ],
  growth: [
    { key: 'measurement', label: '身高体重' },
    { key: 'temperature', label: '体温测量' },
  ],
  note: [
    { key: 'daily_note', label: utils.SUBTYPE_LABELS.daily_note },
    { key: 'milestone', label: '成长里程碑' },
  ],
};

Page({
  data: {
    darkMode: false,
    cloudReady: false,
    loading: true,
    baby: null,
    babyAgeText: '',
    logs: [],
    recentDays: [],
    selectedDateKey: utils.formatDateKey(new Date()),
    filterCategory: 'all',
    dayLogs: [],
    summary: {
      totalFeedMl: 0,
      feedCount: 0,
      totalSleepHours: '0.0',
      sleepCount: 0,
      photoCount: 0,
    },
    feedProgressPct: 0,
    sleepProgressPct: 0,
    lastFeedText: '暂无记录',

    // Active timer
    activeTimer: null,
    timerClockText: '00:00',

    // First-baby onboarding form
    firstBabyName: '',
    firstBirthDate: utils.formatDateKey(new Date()),
    firstGender: 'unspecified',
    firstCaregiver: '妈妈',
    joinCodeInput: '',

    // Bottom sheet modal
    sheetOpen: false,
    editingLogId: '',
    formCategory: 'feeding',
    formSubType: 'bottle_formula',
    subTypeList: SUBTYPE_OPTIONS.feeding,
    formDate: utils.formatDateKey(new Date()),
    formTime: '12:00',
    formAmountMl: '120',
    formDurationMin: '30',
    formWeightKg: '',
    formHeightCm: '',
    formHeadCm: '',
    formTempC: '36.5',
    formCaregiver: '妈妈',
    formNote: '',
    formPhotos: [],
    formPhotoSources: {},
    mlPresets: [60, 90, 120, 150, 180, 210],
    durationPresets: [15, 30, 45, 60, 90, 120],
    caregiverPresets: ['妈妈', '爸爸', '奶奶', '外婆', '月嫂'],
  },

  _timerInterval: null,
  _watcher: null,

  onLoad() {
    this._restoreTimer();
  },

  onShow() {
    const app = getApp();
    this.setData({
      darkMode: !!app.globalData.darkMode,
      cloudReady: !!app.globalData.cloudReady,
      recentDays: utils.getRecentDays(7),
    });
    this._syncNavColors(!!app.globalData.darkMode);
    this._restoreTimer();
    this.loadData();
  },

  onHide() {
    this._clearIntervals();
    this._closeWatcher();
  },

  onUnload() {
    this._clearIntervals();
    this._closeWatcher();
  },

  onPullDownRefresh() {
    this.loadData().finally(() => {
      wx.stopPullDownRefresh();
    });
  },

  _syncNavColors(dark) {
    wx.setNavigationBarColor({
      frontColor: dark ? '#ffffff' : '#000000',
      backgroundColor: dark ? '#0F1419' : '#F6F8FA',
    });
  },

  _clearIntervals() {
    if (this._timerInterval) {
      clearInterval(this._timerInterval);
      this._timerInterval = null;
    }
  },

  _closeWatcher() {
    if (this._watcher && typeof this._watcher.close === 'function') {
      this._watcher.close();
      this._watcher = null;
    }
  },

  _restoreTimer() {
    const saved = wx.getStorageSync(TIMER_KEY);
    if (saved && saved.startedAt) {
      this.setData({ activeTimer: saved });
      this._startTimerTick();
    }
  },

  _startTimerTick() {
    this._clearIntervals();
    const updateTick = () => {
      const t = this.data.activeTimer;
      if (!t) return;
      this.setData({
        timerClockText: utils.formatElapsedClock(Date.now() - t.startedAt),
      });
    };
    updateTick();
    this._timerInterval = setInterval(updateTick, 1000);
  },

  async loadData() {
    this.setData({ loading: true });
    try {
      const babies = await cloud.listBabies();
      const activeBaby = cloud.getActiveBaby(babies);
      if (!activeBaby) {
        this.setData({
          baby: null,
          logs: [],
          dayLogs: [],
          loading: false,
        });
        return;
      }
      const logs = await cloud.listLogs(activeBaby._id, { includePhotoUrls: true });
      this.setData({
        baby: activeBaby,
        babyAgeText: utils.formatBabyAge(activeBaby.birthDate),
        logs,
        loading: false,
      });
      this._recomputeView();
      this._startRealtimeWatch(activeBaby._id);
    } catch (err) {
      this.setData({ loading: false });
      wx.showToast({ title: err.message || '加载失败', icon: 'none' });
    }
  },

  _startRealtimeWatch(babyId) {
    const app = getApp();
    this._closeWatcher();
    if (!app.globalData.cloudReady || !babyId) return;
    try {
      const db = wx.cloud.database();
      this._watcher = db
        .collection('logs')
        .where({ babyId })
        .watch({
          onChange: async (snapshot) => {
            if (snapshot && snapshot.type !== 'init') {
              try {
                const logs = await cloud.listLogs(babyId, { includePhotoUrls: true });
                this.setData({ logs });
                this._recomputeView();
              } catch {
                // Ignore refresh errors on watch trigger
              }
            }
          },
          onError: () => {
            // Fall back silently to pull/manual refresh if watch disconnects
          },
        });
    } catch {
      // Ignore watch setup errors
    }
  },

  _recomputeView() {
    const { baby, logs, selectedDateKey, filterCategory } = this.data;
    if (!baby) return;

    const sum = utils.computeDailySummary(logs, selectedDateKey);
    const totalSleepHours = (sum.totalSleepMin / 60).toFixed(1);
    const feedProgressPct = Math.min(
      100,
      Math.round((sum.totalFeedMl / (baby.targetFeedMl || 720)) * 100)
    );
    const sleepProgressPct = Math.min(
      100,
      Math.round((sum.totalSleepMin / ((baby.targetSleepHours || 14) * 60)) * 100)
    );

    const lastFeed = logs.find((l) => l.category === 'feeding');
    const lastFeedText = lastFeed ? utils.formatTimeAgo(lastFeed.occurredAt) : '暂无记录';

    const dayLogs = logs
      .filter(
        (l) =>
          l.dateKey === selectedDateKey &&
          (filterCategory === 'all' || l.category === filterCategory)
      )
      .map((l) => ({
        ...l,
        displayTitle: utils.SUBTYPE_LABELS[l.subType] || utils.CATEGORY_LABELS[l.category],
        displayTime: utils.formatTimeShort(l.occurredAt),
        displayMetric: utils.formatLogMetric(l),
        displayPhotos: l.photoSources || l.photos || [],
      }));

    this.setData({
      summary: {
        ...sum,
        totalSleepHours,
      },
      feedProgressPct,
      sleepProgressPct,
      lastFeedText,
      dayLogs,
    });
  },

  onSelectDate(e) {
    const { key } = e.currentTarget.dataset;
    this.setData({ selectedDateKey: key });
    this._recomputeView();
  },

  onSelectFilter(e) {
    const { cat } = e.currentTarget.dataset;
    this.setData({ filterCategory: cat });
    this._recomputeView();
  },

  // --- First-baby onboarding ---
  onFirstBabyInput(e) {
    const { field } = e.currentTarget.dataset;
    this.setData({ [field]: e.detail.value });
  },

  onFirstGenderTap(e) {
    this.setData({ firstGender: e.currentTarget.dataset.gender });
  },

  async onCreateFirstBaby() {
    const { firstBabyName, firstBirthDate, firstGender, firstCaregiver } = this.data;
    if (!firstBabyName.trim()) {
      wx.showToast({ title: '请输入宝宝小名', icon: 'none' });
      return;
    }
    wx.showLoading({ title: '创建中...' });
    try {
      await cloud.createBaby({
        name: firstBabyName.trim(),
        birthDate: firstBirthDate,
        gender: firstGender,
        targetFeedMl: 720,
        targetSleepHours: 14,
        caregiverName: firstCaregiver.trim() || '妈妈',
      });
      await this.loadData();
    } catch (err) {
      wx.showToast({ title: err.message || '创建失败', icon: 'none' });
    } finally {
      wx.hideLoading();
    }
  },

  async onJoinByInviteCode() {
    const code = (this.data.joinCodeInput || '').trim().toUpperCase();
    if (!code) {
      wx.showToast({ title: '请输入 6 位邀请码', icon: 'none' });
      return;
    }
    wx.showLoading({ title: '加入中...' });
    try {
      await cloud.joinBabyByCode(code);
      this.setData({ joinCodeInput: '' });
      await this.loadData();
      wx.showToast({ title: '已加入家庭同步', icon: 'success' });
    } catch (err) {
      wx.showToast({ title: err.message || '加入失败', icon: 'none' });
    } finally {
      wx.hideLoading();
    }
  },

  // --- Live Timer ---
  onStartTimer(e) {
    const { type } = e.currentTarget.dataset;
    const { baby } = this.data;
    if (!baby) return;
    const timer = {
      type: type || 'sleep',
      startedAt: Date.now(),
      babyId: baby._id,
      label:
        type === 'breast_left'
          ? '左侧亲喂'
          : type === 'breast_right'
          ? '右侧亲喂'
          : '睡眠计时',
    };
    wx.setStorageSync(TIMER_KEY, timer);
    this.setData({
      activeTimer: timer,
      sheetOpen: false,
    });
    this._startTimerTick();
  },

  async onStopAndSaveTimer() {
    const { activeTimer, baby } = this.data;
    if (!activeTimer || !baby) return;

    const elapsedMin = Math.max(1, Math.round((Date.now() - activeTimer.startedAt) / 60000));
    const startDate = new Date(activeTimer.startedAt);
    const occurredAt = startDate.toISOString();
    const dateKey = utils.formatDateKey(startDate);

    let payload;
    if (activeTimer.type === 'sleep') {
      const h = startDate.getHours();
      payload = {
        category: 'sleep',
        subType: h >= 19 || h < 6 ? 'night_sleep' : 'nap',
        occurredAt,
        dateKey,
        durationMin: elapsedMin,
        caregiver: baby.caregiverName || '妈妈',
      };
    } else {
      payload = {
        category: 'feeding',
        subType: activeTimer.type,
        occurredAt,
        dateKey,
        durationMin: elapsedMin,
        caregiver: baby.caregiverName || '妈妈',
      };
    }

    wx.removeStorageSync(TIMER_KEY);
    this._clearIntervals();
    this.setData({ activeTimer: null, timerClockText: '00:00' });

    try {
      await cloud.saveLog(baby._id, payload);
      await this.loadData();
      wx.showToast({ title: `已保存 ${elapsedMin} 分钟`, icon: 'success' });
    } catch (err) {
      wx.showToast({ title: err.message || '保存失败', icon: 'none' });
    }
  },

  onCancelTimer() {
    wx.removeStorageSync(TIMER_KEY);
    this._clearIntervals();
    this.setData({ activeTimer: null, timerClockText: '00:00' });
  },

  // --- Bottom Sheet Add / Edit ---
  onOpenNewLog(e) {
    const cat = e.currentTarget.dataset.cat || 'feeding';
    const now = new Date();
    const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    this.setData({
      sheetOpen: true,
      editingLogId: '',
      formCategory: cat,
      formSubType: DEFAULT_SUBTYPES[cat],
      subTypeList: SUBTYPE_OPTIONS[cat],
      formDate: this.data.selectedDateKey,
      formTime: timeStr,
      formAmountMl: '120',
      formDurationMin: cat === 'sleep' ? '45' : '15',
      formWeightKg: '',
      formHeightCm: '',
      formHeadCm: '',
      formTempC: '36.5',
      formCaregiver: (this.data.baby && this.data.baby.caregiverName) || '妈妈',
      formNote: '',
      formPhotos: [],
      formPhotoSources: {},
    });
  },

  onEditLog(e) {
    const { id } = e.currentTarget.dataset;
    const target = this.data.logs.find((l) => l._id === id);
    if (!target) return;
    const photos = Array.isArray(target.photos) ? target.photos : [];
    const photoSources = {};
    if (target.photoSources) {
      photos.forEach((fileId, index) => {
        photoSources[fileId] = target.photoSources[index];
      });
    }
    const d = new Date(target.occurredAt);
    const timeStr = Number.isNaN(d.getTime())
      ? '12:00'
      : `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

    this.setData({
      sheetOpen: true,
      editingLogId: target._id,
      formCategory: target.category,
      formSubType: target.subType,
      subTypeList: SUBTYPE_OPTIONS[target.category] || SUBTYPE_OPTIONS.note,
      formDate: target.dateKey,
      formTime: timeStr,
      formAmountMl: target.amountMl !== undefined ? String(target.amountMl) : '120',
      formDurationMin: target.durationMin !== undefined ? String(target.durationMin) : '30',
      formWeightKg: target.weightKg !== undefined ? String(target.weightKg) : '',
      formHeightCm: target.heightCm !== undefined ? String(target.heightCm) : '',
      formHeadCm: target.headCm !== undefined ? String(target.headCm) : '',
      formTempC: target.tempC !== undefined ? String(target.tempC) : '36.5',
      formCaregiver: target.caregiver || '妈妈',
      formNote: target.note || '',
      formPhotos: photos,
      formPhotoSources: photoSources,
    });
  },

  noop() {},

  onCloseSheet() {
    this.setData({ sheetOpen: false });
  },

  onSheetCategoryChange(e) {
    const cat = e.currentTarget.dataset.cat;
    this.setData({
      formCategory: cat,
      formSubType: DEFAULT_SUBTYPES[cat],
      subTypeList: SUBTYPE_OPTIONS[cat],
      formDurationMin: cat === 'sleep' ? '45' : '15',
    });
  },

  onSheetFieldTap(e) {
    const { field, val } = e.currentTarget.dataset;
    this.setData({ [field]: val });
  },

  onSheetInput(e) {
    const { field } = e.currentTarget.dataset;
    this.setData({ [field]: e.detail.value });
  },

  async onChoosePhotos() {
    const { formPhotos, baby } = this.data;
    const remain = 4 - formPhotos.length;
    if (remain <= 0) {
      wx.showToast({ title: '最多上传 4 张照片', icon: 'none' });
      return;
    }

    try {
      const res = await wx.chooseMedia({
        count: remain,
        mediaType: ['image'],
        sourceType: ['album', 'camera'],
        sizeType: ['compressed'],
      });
      const files = (res && res.tempFiles) || [];
      if (!files.length) return;

      const app = getApp();
      wx.showLoading({ title: '上传中...' });
      const uploaded = [];

      for (let i = 0; i < files.length; i += 1) {
        const tempPath = files[i].tempFilePath;
        if (app.globalData.cloudReady && baby && baby._id) {
          const extMatch = tempPath.match(/\.([a-zA-Z0-9]+)$/);
          const ext = extMatch ? extMatch[1] : 'jpg';
          const cloudPath = `baby-photos/${baby._id}/${Date.now()}-${i}.${ext}`;
          const uploadRes = await wx.cloud.uploadFile({
            cloudPath,
            filePath: tempPath,
          });
          if (uploadRes && uploadRes.fileID) {
            uploaded.push(uploadRes.fileID);
          }
        } else {
          try {
            const savedPath = wx.getFileSystemManager().saveFileSync(tempPath);
            uploaded.push(savedPath);
          } catch {
            uploaded.push(tempPath);
          }
        }
      }

      this.setData({
        formPhotos: [...this.data.formPhotos, ...uploaded].slice(0, 4),
      });
    } catch (err) {
      if (!err || !String(err.errMsg || '').includes('cancel')) {
        wx.showToast({ title: '选择照片失败', icon: 'none' });
      }
    } finally {
      wx.hideLoading();
    }
  },

  onRemovePhoto(e) {
    const { index } = e.currentTarget.dataset;
    const next = [...this.data.formPhotos];
    next.splice(index, 1);
    this.setData({ formPhotos: next });
  },

  onPreviewPhoto(e) {
    const { url, urls, form } = e.currentTarget.dataset;
    const list = Array.isArray(urls) && urls.length ? urls : [url];
    if (!url) return;
    const sources = form ? this.data.formPhotoSources : {};
    wx.previewImage({
      current: sources[url] || url,
      urls: list.map((fileId) => sources[fileId] || fileId),
    });
  },

  async onSaveSheet() {
    const {
      baby,
      editingLogId,
      formCategory,
      formSubType,
      formDate,
      formTime,
      formAmountMl,
      formDurationMin,
      formWeightKg,
      formHeightCm,
      formHeadCm,
      formTempC,
      formCaregiver,
      formNote,
      formPhotos,
    } = this.data;

    if (!baby) return;
    const occurredDate = new Date(`${formDate.replace(/-/g, '/')} ${formTime}:00`);
    const occurredAt = Number.isNaN(occurredDate.getTime())
      ? new Date().toISOString()
      : occurredDate.toISOString();

    const payload = {
      category: formCategory,
      subType: formSubType,
      occurredAt,
      dateKey: formDate,
      caregiver: (formCaregiver || '妈妈').trim(),
      note: (formNote || '').trim(),
      photos: formPhotos || [],
    };

    if (
      formCategory === 'feeding' &&
      (formSubType === 'bottle_formula' || formSubType === 'bottle_breast')
    ) {
      payload.amountMl = Number(formAmountMl) || 0;
    } else if (
      formCategory === 'sleep' ||
      (formCategory === 'feeding' &&
        (formSubType === 'breast_left' || formSubType === 'breast_right'))
    ) {
      payload.durationMin = Number(formDurationMin) || 0;
    } else if (formCategory === 'growth') {
      if (formSubType === 'measurement') {
        if (formWeightKg && Number(formWeightKg) > 0) payload.weightKg = Number(formWeightKg);
        if (formHeightCm && Number(formHeightCm) > 0) payload.heightCm = Number(formHeightCm);
        if (formHeadCm && Number(formHeadCm) > 0) payload.headCm = Number(formHeadCm);
      } else if (formSubType === 'temperature') {
        if (formTempC && Number(formTempC) >= 34) payload.tempC = Number(formTempC);
      }
    }

    wx.showLoading({ title: '保存中...' });
    try {
      await cloud.saveLog(baby._id, payload, editingLogId || undefined);
      this.setData({
        sheetOpen: false,
        selectedDateKey: formDate,
      });
      await this.loadData();
      wx.showToast({ title: '已保存', icon: 'success' });
    } catch (err) {
      wx.showToast({ title: err.message || '保存失败', icon: 'none' });
    } finally {
      wx.hideLoading();
    }
  },

  async onDeleteEditingLog() {
    const { baby, editingLogId } = this.data;
    if (!baby || !editingLogId) return;

    wx.showModal({
      title: '删除记录',
      content: '确定删除这条日常记录吗？',
      confirmColor: '#BE185D',
      success: async (res) => {
        if (!res.confirm) return;
        wx.showLoading({ title: '删除中...' });
        try {
          await cloud.deleteLog(baby._id, editingLogId);
          this.setData({ sheetOpen: false });
          await this.loadData();
        } catch (err) {
          wx.showToast({ title: err.message || '删除失败', icon: 'none' });
        } finally {
          wx.hideLoading();
        }
      },
    });
  },
});
