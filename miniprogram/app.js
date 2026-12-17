const { env: cloudEnv } = require('./utils/cloud-env');

App({
  globalData: {
    user: null,      // logged-in user (has profile)
    account: null,   // raw account record
    openid: '',
    ready: false,
    readyCallbacks: []
  },

  onLaunch() {
    if (!wx.cloud) {
      console.error('请使用 2.2.3 或以上的基础库以使用云能力');
      return;
    }
    wx.cloud.init({
      env: cloudEnv,
      traceUser: true
    });
    // Hide admin tabs by default until user role is known.
    this._applyTabBar();
    this.bootstrap();
  },

  bootstrap() {
    // Never auto-login. User becomes logged in only after explicit login action in this session.
    const finish = () => {
      this.globalData.ready = true;
      this._applyTabBar();
      this.globalData.readyCallbacks.forEach(cb => { try { cb(this.globalData.user); } catch (e) {} });
      this.globalData.readyCallbacks = [];
    };

    this.globalData.user = null;
    this.globalData.account = null;
    this.globalData.openid = '';

    wx.cloud.callFunction({ name: 'bootstrap' })
      .then(res => {
        const data = (res.result && res.result.data) || {};
        this.globalData.account = data.user || null;
        this.globalData.openid = data.openid || '';
        this.globalData.user = null; // always require explicit login
        finish();
      })
      .catch(err => {
        console.error('bootstrap failed', err);
        this.globalData.account = null;
        this.globalData.user = null;
        finish();
      });
  },

  onReady(fn) {
    if (this.globalData.ready) {
      fn(this.globalData.user);
    } else {
      this.globalData.readyCallbacks.push(fn);
    }
  },

  refreshUser() {
    return wx.cloud.callFunction({ name: 'user', data: { action: 'getMe' } })
      .then(res => {
        const account = (res.result && res.result.data) || null;
        this.globalData.account = account;
        // Only refresh if already logged in this session.
        if (this.globalData.user) {
          this.globalData.user = account;
        }
        this._applyTabBar();
        return this.globalData.user;
      });
  },

  setLoggedInUser(user) {
    this.globalData.account = user || null;
    this.globalData.user = user || null;
    this._applyTabBar();
    return this.globalData.user;
  },

  logoutLocal() {
    this.globalData.user = null;
    this._applyTabBar();
  },

  _applyTabBar() {
    // Custom tab-bar reads app.globalData.user on each page show.
    // This method remains as a compatibility hook and refresh trigger.
    try {
      const pages = getCurrentPages();
      const page = pages[pages.length - 1];
      if (page && typeof page.getTabBar === 'function') {
        const tabBar = page.getTabBar();
        if (tabBar && typeof tabBar.refresh === 'function') tabBar.refresh();
      }
    } catch (e) {
      // ignore
    }
  },

  requireLogin() {
    const user = this.globalData.user;
    if (!user) {
      wx.showModal({
        title: '需要登录',
        content: '请先登录后再操作',
        confirmText: '去登录',
        success: (r) => {
          if (r.confirm) {
            wx.switchTab({ url: '/pages/my/my' });
          }
        }
      });
      return false;
    }
    return user;
  }
});
