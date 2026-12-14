const api = require('../../utils/api');
const { showError } = require('../../utils/util');
const app = getApp();

Page({
  data: {
    loading: true,
    ongoing: [],
    upcoming: [],
    ended: []
  },

  onShow() {
    if (typeof this.getTabBar === 'function' && this.getTabBar()) { this.getTabBar().refresh(); }
    this.load();
  },

  onPullDownRefresh() {
    this.load().finally(() => wx.stopPullDownRefresh());
  },

  load() {
    this.setData({ loading: this.data.ongoing.length + this.data.upcoming.length + this.data.ended.length === 0 });
    return api.listPublicActivities().then(res => {
      const list = res.data || [];
      const ongoing = list.filter(a => a.timePhase === 'ongoing' && a.status === 'published');
      const upcoming = list.filter(a => a.timePhase === 'upcoming' && a.status === 'published');
      // ended: finished/cancelled or time ended
      const ended = list.filter(a => a.status === 'finished' || a.status === 'cancelled' || (a.status === 'published' && a.timePhase === 'ended'));
      this.setData({ ongoing, upcoming, ended, loading: false });
    }).catch(err => {
      this.setData({ loading: false });
      showError(err, '加载失败');
    });
  },

  openDetail(e) {
    const id = e.currentTarget.dataset.id;
    wx.navigateTo({ url: `/pages/activity-detail/activity-detail?id=${id}` });
  }
});
