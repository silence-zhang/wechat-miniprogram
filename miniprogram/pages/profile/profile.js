const cloud = require('../../utils/cloud');
const utils = require('../../utils/babyUtils');

Page({
  data: {
    darkMode: false,
    cloudReady: false,
    babies: [],
    activeBaby: null,
    ageText: '',
    joinCodeInput: '',

    // Add / Edit Baby modal
    modalOpen: false,
    editingBabyId: '',
    formName: '',
    formBirthDate: utils.formatDateKey(new Date()),
    formGender: 'unspecified',
    formTargetFeedMl: '720',
    formTargetSleepHours: '14',
    formCaregiver: '妈妈',
  },

  async onShow() {
    const app = getApp();
    const dark = !!app.globalData.darkMode;
    this.setData({
      darkMode: dark,
      cloudReady: !!app.globalData.cloudReady,
    });
    this._syncNavColors(dark);
    await this.loadData();
  },

  _syncNavColors(dark) {
    wx.setNavigationBarColor({
      frontColor: dark ? '#ffffff' : '#000000',
      backgroundColor: dark ? '#0F1419' : '#F6F8FA',
    });
  },

  async loadData() {
    const babies = await cloud.listBabies();
    const activeBaby = cloud.getActiveBaby(babies);
    this.setData({
      babies,
      activeBaby,
      ageText: activeBaby ? utils.formatBabyAge(activeBaby.birthDate) : '',
    });
  },

  onToggleDarkMode(e) {
    const dark = !!e.detail.value;
    const app = getApp();
    app.globalData.darkMode = dark;
    wx.setStorageSync('sprout_dark_mode', dark);
    this.setData({ darkMode: dark });
    this._syncNavColors(dark);
  },

  async onSelectBaby(e) {
    const { id } = e.currentTarget.dataset;
    const app = getApp();
    app.globalData.activeBabyId = id;
    wx.setStorageSync('sprout_active_baby_id', id);
    await cloud.listLogs(id);
    await this.loadData();
  },

  onCopyInviteCode() {
    const { activeBaby } = this.data;
    if (!activeBaby || !activeBaby.inviteCode) return;
    wx.setClipboardData({
      data: activeBaby.inviteCode,
      success: () => {
        wx.showToast({ title: '邀请码已复制', icon: 'success' });
      },
    });
  },

  onInput(e) {
    const { field } = e.currentTarget.dataset;
    this.setData({ [field]: e.detail.value });
  },

  async onJoinByCode() {
    const code = (this.data.joinCodeInput || '').trim().toUpperCase();
    if (!code) {
      wx.showToast({ title: '请输入 6 位邀请码', icon: 'none' });
      return;
    }
    wx.showLoading({ title: '加入中...' });
    try {
      const joined = await cloud.joinBabyByCode(code);
      await cloud.listLogs(joined._id);
      this.setData({ joinCodeInput: '' });
      await this.loadData();
      wx.showToast({ title: '已加入家庭同步', icon: 'success' });
    } catch (err) {
      wx.showToast({ title: err.message || '加入失败', icon: 'none' });
    } finally {
      wx.hideLoading();
    }
  },

  onOpenAddBaby() {
    this.setData({
      modalOpen: true,
      editingBabyId: '',
      formName: '',
      formBirthDate: utils.formatDateKey(new Date()),
      formGender: 'unspecified',
      formTargetFeedMl: '720',
      formTargetSleepHours: '14',
      formCaregiver: '妈妈',
    });
  },

  onOpenEditBaby() {
    const b = this.data.activeBaby;
    if (!b) return;
    this.setData({
      modalOpen: true,
      editingBabyId: b._id,
      formName: b.name,
      formBirthDate: b.birthDate,
      formGender: b.gender || 'unspecified',
      formTargetFeedMl: String(b.targetFeedMl || 720),
      formTargetSleepHours: String(b.targetSleepHours || 14),
      formCaregiver: b.caregiverName || '妈妈',
    });
  },

  noop() {},

  onCloseModal() {
    this.setData({ modalOpen: false });
  },

  onGenderTap(e) {
    this.setData({ formGender: e.currentTarget.dataset.gender });
  },

  async onSaveBaby() {
    const {
      editingBabyId,
      formName,
      formBirthDate,
      formGender,
      formTargetFeedMl,
      formTargetSleepHours,
      formCaregiver,
    } = this.data;

    if (!formName.trim()) {
      wx.showToast({ title: '请输入宝宝小名', icon: 'none' });
      return;
    }

    const payload = {
      name: formName.trim(),
      birthDate: formBirthDate,
      gender: formGender,
      targetFeedMl: Number(formTargetFeedMl) || 720,
      targetSleepHours: Number(formTargetSleepHours) || 14,
      caregiverName: formCaregiver.trim() || '妈妈',
    };

    wx.showLoading({ title: '保存中...' });
    try {
      if (editingBabyId) {
        await cloud.updateBaby(editingBabyId, payload);
      } else {
        const created = await cloud.createBaby(payload);
        await cloud.listLogs(created._id);
      }
      this.setData({ modalOpen: false });
      await this.loadData();
      wx.showToast({ title: '已保存', icon: 'success' });
    } catch (err) {
      wx.showToast({ title: err.message || '保存失败', icon: 'none' });
    } finally {
      wx.hideLoading();
    }
  },
});
