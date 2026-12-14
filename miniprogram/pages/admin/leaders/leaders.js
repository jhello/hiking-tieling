const api = require('../../../utils/api');
const { showError } = require('../../../utils/util');
const app = getApp();

Page({
  data: { loading: true, leaders: [], keyword: '', searchResults: [] },
  onShow() {
    app.onReady(() => {
      if (!app.globalData.user || !app.globalData.user.isAdmin) { wx.showToast({ title: '无权限', icon: 'none' }); setTimeout(()=>wx.navigateBack(),300); return; }
      this.load();
    });
  },
  load() {
    this.setData({ loading: true });
    return api.adminListLeaders().then(res => {
      this.setData({ leaders: res.data || [], loading: false });
    }).catch(err => { this.setData({ loading: false }); showError(err); });
  },
  onKeyword(e) { this.setData({ keyword: e.detail.value }); },
  search() {
    const kw = this.data.keyword.trim();
    if (!kw) { this.setData({ searchResults: [] }); return; }
    wx.showLoading({ title: '搜索中' });
    api.adminSearchUsers(kw).then(res => {
      this.setData({ searchResults: res.data || [] });
    }).catch(err => showError(err)).finally(() => wx.hideLoading());
  },
  appoint(e) {
    const userId = e.currentTarget.dataset.id;
    wx.showLoading({ title: '处理中' });
    api.adminAppointLeader(userId).then(() => { wx.showToast({ title: '已任命' }); this.load(); this.search(); })
      .catch(err => showError(err)).finally(() => wx.hideLoading());
  },
  remove(e) {
    const userId = e.currentTarget.dataset.id;
    wx.showModal({ title: '确认罢免', content: '确认罢免该领队团队成员吗？', success: (r) => {
      if (!r.confirm) return;
      wx.showLoading({ title: '处理中' });
      api.adminRemoveLeader(userId).then(() => { wx.showToast({ title: '已罢免' }); this.load(); this.search(); })
        .catch(err => showError(err)).finally(() => wx.hideLoading());
    }});
  }
});
