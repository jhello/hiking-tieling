App({
  globalData: {
    user: null,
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
      // env: 'your-env-id', // 请在此填入你的云开发环境ID
      traceUser: true
    });
    // Hide admin tabs by default until user role is known.
    this._applyTabBar();
    this.bootstrap();
  },

  bootstrap() {
    wx.cloud.callFunction({ name: 'bootstrap' })
      .then(res => {
        const data = (res.result && res.result.data) || {};
        this.globalData.user = data.user || null;
        this.globalData.openid = data.openid || '';
        this.globalData.ready = true;
        this._applyTabBar();
        this.globalData.readyCallbacks.forEach(cb => { try { cb(this.globalData.user); } catch (e) {} });
        this.globalData.readyCallbacks = [];
      })
      .catch(err => {
        console.error('bootstrap failed', err);
        this.globalData.user = null;
        this.globalData.ready = true;
        this._applyTabBar();
        this.globalData.readyCallbacks.forEach(cb => { try { cb(null); } catch (e) {} });
        this.globalData.readyCallbacks = [];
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
        const user = (res.result && res.result.data) || null;
        this.globalData.user = user;
        this._applyTabBar();
        return user;
      });
  },

  _applyTabBar() {
    const user = this.globalData.user;
    const isAdmin = !!(user && user.isAdmin);
    const isSuper = !!(user && user.isSuperAdmin);
    // tab indices: 0 全部活动, 1 我的活动, 2 管理, 3 超级管理
    const apply = () => {
      try {
        // Admin tab: only admins
        if (isAdmin) wx.showTabBarItem({ index: 2 });
        else wx.hideTabBarItem({ index: 2 });
        // Super admin tab: only super admins (regular admins must NOT see it)
        if (isSuper) wx.showTabBarItem({ index: 3 });
        else wx.hideTabBarItem({ index: 3 });
      } catch (e) {
        // tabBar may not be ready on first launch
      }
    };
    // Apply now and retry to cover tabBar mount timing.
    apply();
    setTimeout(apply, 200);
    setTimeout(apply, 800);
    setTimeout(apply, 2000);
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
