const api = require('../../../utils/api');
const { showError } = require('../../../utils/util');
const app = getApp();

Page({
  data: {
    loading: true, list: [], total: 0,
    statusMap: { draft:'待申请', pending_review:'审核中', published:'已发布', rejected:'已驳回', cancelled:'已取消', finished:'已结束' },
    statusClassMap: { draft:'tag-gray', pending_review:'tag-orange', published:'tag-green', rejected:'tag-red', cancelled:'tag-gray', finished:'tag-gray' }
  },
  onShow() {
    app.onReady(() => {
      if (!app.globalData.user || !app.globalData.user.isAdmin) { wx.showToast({ title: '无权限', icon: 'none' }); setTimeout(()=>wx.navigateBack(),300); return; }
      this.load();
    });
  },
  onPullDownRefresh() { this.load().finally(() => wx.stopPullDownRefresh()); },
  load() {
    this.setData({ loading: true });
    return api.adminListAllActivities({ limit: 100 }).then(res => {
      const d = res.data || {};
      this.setData({ list: d.list || [], total: d.total || 0, loading: false });
    }).catch(err => { this.setData({ loading: false }); showError(err); });
  },
  open(e) { wx.navigateTo({ url: `/pages/activity-detail/activity-detail?id=${e.currentTarget.dataset.id}` }); }
});
