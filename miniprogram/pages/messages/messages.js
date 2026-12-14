const api = require('../../utils/api');
const { showError, formatTime } = require('../../utils/util');
const app = getApp();

Page({
  data: { loading: true, list: [], total: 0 },

  onShow() {
    app.onReady(() => {
      if (!app.globalData.user) { wx.showToast({ title: '请先登录', icon: 'none' }); return; }
      this.load();
    });
  },
  onPullDownRefresh() { this.load().finally(() => wx.stopPullDownRefresh()); },

  load() {
    this.setData({ loading: true });
    return api.listMessages({ limit: 100 }).then(res => {
      const d = res.data || {};
      const list = (d.list || []).map(m => ({
        ...m,
        timeText: m.createdAt ? this.fmt(m.createdAt) : ''
      }));
      this.setData({ list, total: d.total || list.length, loading: false });
      // mark visible as read best-effort (don't block)
      list.filter(m => !m.read).slice(0, 20).forEach(m => api.markRead(m._id).catch(() => {}));
    }).catch(err => { this.setData({ loading: false }); showError(err); });
  },

  fmt(t) {
    try {
      // cloud date may be object
      const d = t instanceof Date ? t : new Date(t.$date || t);
      if (isNaN(d.getTime())) return '';
      const mm = d.getMonth() + 1; const dd = d.getDate();
      const hh = String(d.getHours()).padStart(2,'0'); const mi = String(d.getMinutes()).padStart(2,'0');
      return `${mm}-${dd} ${hh}:${mi}`;
    } catch(e) { return ''; }
  },

  markAllRead() {
    api.markAllRead().then(() => { wx.showToast({ title: '已标记' }); this.load(); }).catch(showError);
  },

  openActivity(e) {
    const id = e.currentTarget.dataset.activity;
    if (id) wx.navigateTo({ url: `/pages/activity-detail/activity-detail?id=${id}` });
  },

  approveActivity(e) {
    const activityId = e.currentTarget.dataset.activity;
    wx.showLoading({ title: '处理中' });
    api.adminReviewActivity(activityId, true, '').then(() => {
      wx.showToast({ title: '已通过' }); this.load();
    }).catch(err => showError(err)).finally(() => wx.hideLoading());
  },
  rejectActivity(e) {
    const activityId = e.currentTarget.dataset.activity;
    wx.showModal({
      title: '驳回原因', editable: true, placeholderText: '可选',
      success: (r) => {
        if (!r.confirm) return;
        wx.showLoading({ title: '处理中' });
        api.adminReviewActivity(activityId, false, r.content || '').then(() => {
          wx.showToast({ title: '已驳回' }); this.load();
        }).catch(err => showError(err)).finally(() => wx.hideLoading());
      }
    });
  },

  acceptColeader(e) {
    const activityId = e.currentTarget.dataset.activity;
    wx.showLoading({ title: '处理中' });
    api.respondColeaderInvite(activityId, true).then(() => { wx.showToast({ title: '已同意' }); this.load(); })
      .catch(err => showError(err)).finally(() => wx.hideLoading());
  },
  declineColeader(e) {
    const activityId = e.currentTarget.dataset.activity;
    wx.showLoading({ title: '处理中' });
    api.respondColeaderInvite(activityId, false).then(() => { wx.showToast({ title: '已拒绝' }); this.load(); })
      .catch(err => showError(err)).finally(() => wx.hideLoading());
  }
});
