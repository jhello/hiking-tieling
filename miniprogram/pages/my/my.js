const api = require('../../utils/api');
const { showError } = require('../../utils/util');
const app = getApp();

Page({
  data: {
    user: null,
    unreadCount: 0,
    leaderDraft: [],
    leaderPending: [],
    leaderPublished: [],
    coInvited: [],
    coAccepted: [],
    memberPending: [],
    memberApproved: [],
    hasAny: false
  },

  onShow() {
    if (typeof this.getTabBar === 'function' && this.getTabBar()) { this.getTabBar().refresh(); }
    app.onReady(() => {
      this.setData({ user: app.globalData.user });
      if (app.globalData.user) {
        this.loadMine();
        this.loadUnread();
      } else {
        this.clearLists();
      }
      app._applyTabBar();
    });
  },

  onPullDownRefresh() {
    const p = app.globalData.user ? Promise.all([this.loadMine(), this.loadUnread()]) : Promise.resolve();
    p.finally(() => wx.stopPullDownRefresh());
  },

  clearLists() {
    this.setData({
      leaderDraft: [], leaderPending: [], leaderPublished: [],
      coInvited: [], coAccepted: [], memberPending: [], memberApproved: [], hasAny: false, unreadCount: 0
    });
  },

  refreshTabBar() { if (typeof this.getTabBar==='function' && this.getTabBar()) this.getTabBar().refresh(); },

  onLogin() {
    wx.getUserProfile({
      desc: '用于完善昵称和头像',
      success: (res) => {
        wx.showLoading({ title: '登录中' });
        api.loginUpdate(res.userInfo).then(r => {
          const user = (r && r.data) || null;
          if (user) {
            app.setLoggedInUser(user);
          } else {
            return app.refreshUser().then(u => {
              return app.setLoggedInUser(u);
            });
          }
          return app.globalData.user;
        }).then(user => {
          this.setData({ user: app.globalData.user });
          this.refreshTabBar();
          if (app.globalData.user) { this.loadMine(); this.loadUnread(); }
          wx.showToast({ title: '登录成功' });
        }).catch(err => showError(err, '登录失败'))
          .finally(() => wx.hideLoading());
      },
      fail: () => {
        wx.showToast({ title: '需要授权才能登录', icon: 'none' });
      }
    });
  },

  refreshMe() {
    wx.showLoading({ title: '刷新中' });
    app.refreshUser().then(user => {
      this.setData({ user });
      app._applyTabBar();
      this.refreshTabBar();
      if (user) { this.loadMine(); this.loadUnread(); }
      else { this.clearLists(); }
      wx.showToast({ title: '已刷新' });
    }).catch(err => showError(err)).finally(() => wx.hideLoading());
  },

  loadMine() {
    return api.listMyActivities().then(res => {
      const d = res.data || {};
      const myLed = d.myLed || [];
      const coLeaderEntries = d.coLeaderEntries || [];
      const coLeaderActivities = d.coLeaderActivities || [];
      const myRegistrations = d.myRegistrations || [];
      const registeredActivities = d.registeredActivities || [];

      const leaderDraft = myLed.filter(a => a.status === 'draft' || a.status === 'rejected');
      const leaderPending = myLed.filter(a => a.status === 'pending_review');
      const leaderPublished = myLed.filter(a => ['published', 'finished', 'cancelled'].includes(a.status));

      // map co-leader entries to activities
      const coMap = {};
      coLeaderActivities.forEach(a => { coMap[a._id] = a; });
      const coInvited = [];
      const coAccepted = [];
      coLeaderEntries.forEach(entry => {
        const act = coMap[entry.activityId];
        if (!act) return;
        const merged = { ...act, _coleaderStatus: entry.status, _coleaderEntryId: entry._id };
        if (entry.status === 'invited') coInvited.push(merged);
        else if (entry.status === 'accepted') coAccepted.push(merged);
      });

      // member registrations
      const regMap = {};
      registeredActivities.forEach(a => { regMap[a._id] = a; });
      const memberPending = [];
      const memberApproved = [];
      myRegistrations.forEach(r => {
        const act = regMap[r.activityId];
        if (!act) return;
        // hide if this user is the creator? (shouldn't happen) keep anyway
        const merged = { ...act, _regStatus: r.status, _regId: r._id };
        if (r.status === 'pending') memberPending.push(merged);
        else if (r.status === 'approved') memberApproved.push(merged);
      });

      const hasAny = [leaderDraft, leaderPending, leaderPublished, coInvited, coAccepted, memberPending, memberApproved]
        .some(arr => arr.length > 0);

      this.setData({
        leaderDraft, leaderPending, leaderPublished,
        coInvited, coAccepted, memberPending, memberApproved, hasAny
      });
    }).catch(err => {
      console.error(err);
    });
  },

  loadUnread() {
    return api.countUnread().then(res => {
      const d = res.data || {};
      this.setData({ unreadCount: (d.pending || 0) + (d.unread || 0) });
      // cap display
      if (this.data.unreadCount > 99) this.setData({ unreadCount: '99+' });
    }).catch(() => {});
  },

  goMessages() {
    if (!app.requireLogin()) return;
    wx.navigateTo({ url: '/pages/messages/messages' });
  },

  goProfile() {
    if (!app.requireLogin()) return;
    wx.navigateTo({ url: '/pages/profile/profile' });
  },

  createActivity() {
    if (!app.requireLogin()) return;
    if (!this.data.user || !this.data.user.isLeader) {
      wx.showToast({ title: '仅领队可创建', icon: 'none' });
      return;
    }
    wx.navigateTo({ url: '/pages/activity-edit/activity-edit' });
  },

  openDetail(e) {
    const id = e.currentTarget.dataset.id;
    wx.navigateTo({ url: `/pages/activity-detail/activity-detail?id=${id}` });
  }
});
