const api = require('../../../utils/api');
const { showError } = require('../../../utils/util');
const app = getApp();

Page({
  data: { loading: true, list: [], total: 0, keyword: '' },
  onShow() {
    app.onReady(() => {
      if (!app.globalData.user || !app.globalData.user.isAdmin) { wx.showToast({ title: '无权限', icon: 'none' }); setTimeout(()=>wx.navigateBack(),300); return; }
      this.load();
    });
  },
  onPullDownRefresh() { this.load().finally(() => wx.stopPullDownRefresh()); },
  onKeyword(e) { this.setData({ keyword: e.detail.value }); },
  search() { this.load(); },
  load() {
    this.setData({ loading: true });
    return api.adminListUsers({ keyword: this.data.keyword.trim(), limit: 100 }).then(res => {
      const d = res.data || {};
      this.setData({ list: d.list || [], total: d.total || 0, loading: false });
    }).catch(err => { this.setData({ loading: false }); showError(err); });
  }
});
