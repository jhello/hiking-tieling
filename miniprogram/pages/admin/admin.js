const api = require('../../utils/api');
const { showError } = require('../../utils/util');
const app = getApp();

Page({
  data: { loading: true, pending: [] },
  onShow() {
    if (typeof this.getTabBar === 'function' && this.getTabBar()) { this.getTabBar().refresh(); }
    app.onReady(() => {
      const user = app.globalData.user;
      if (!user || !user.isAdmin) {
        this.setData({ pending: [], loading: false });
        wx.showToast({ title: '仅管理员可访问', icon: 'none' });
        setTimeout(() => wx.switchTab({ url: '/pages/my/my' }), 300);
        return;
      }
      this.load();
    });
  },
  onPullDownRefresh() { this.load().finally(() => wx.stopPullDownRefresh()); },
  load() {
    this.setData({ loading: true });
    return api.adminListPendingActivities().then(res => {
      this.setData({ pending: res.data || [], loading: false });
    }).catch(err => { this.setData({ loading: false }); showError(err); });
  },
  goLeaders() { wx.navigateTo({ url: '/pages/admin/leaders/leaders' }); },
  goUsers() { wx.navigateTo({ url: '/pages/admin/users/users' }); },
  goActivities() { wx.navigateTo({ url: '/pages/admin/activities/activities' }); },
  openActivity(e) { wx.navigateTo({ url: `/pages/activity-detail/activity-detail?id=${e.currentTarget.dataset.id}` }); },
  approve(e) {
    const id = e.currentTarget.dataset.id;
    wx.showLoading({ title: '处理中' });
    api.adminReviewActivity(id, true, '').then(() => { wx.showToast({ title: '已通过' }); this.load(); })
      .catch(err => showError(err)).finally(() => wx.hideLoading());
  },
  reject(e) {
    const id = e.currentTarget.dataset.id;
    wx.showModal({ title: '驳回原因', editable: true, placeholderText: '可选', success: (r) => {
      if (!r.confirm) return;
      wx.showLoading({ title: '处理中' });
      api.adminReviewActivity(id, false, r.content || '').then(() => { wx.showToast({ title: '已驳回' }); this.load(); })
        .catch(err => showError(err)).finally(() => wx.hideLoading());
    }});
  }
});
