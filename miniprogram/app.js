App({
  globalData: {
    // 开通微信云开发后，请将下方单引号内替换为您的云开发环境 ID（例如 'cloud1-xxxxxx'）
    // 留空时默认使用手机本地存储，所有记录功能均可直接体验
    cloudEnvId: 'cloud1-d9ge9q27scb53780c',
    cloudReady: false,
    openid: '',
    babies: [],
    activeBabyId: '',
    logs: [],
    darkMode: false,
  },
  
  onLaunch() {
    const darkMode = !!wx.getStorageSync('sprout_dark_mode');
    this.globalData.darkMode = darkMode;
    this.globalData.activeBabyId = wx.getStorageSync('sprout_active_baby_id') || '';

    const envId = (this.globalData.cloudEnvId || '').trim();
    if (envId && wx.cloud) {
      wx.cloud.init({
        env: envId,
        traceUser: true,
      });
      this.globalData.cloudReady = true;
    } else {
      this.globalData.cloudReady = false;
    }
  },
});
