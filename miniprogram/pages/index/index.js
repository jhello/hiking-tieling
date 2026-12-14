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
    const silent = !!this._loadedOnce;
    this.load({ silent });
    this._loadedOnce = true;
  },

  onPullDownRefresh() {
    this.load({ silent: false }).finally(() => wx.stopPullDownRefresh());
  },

  load(options = {}) {
    const hasData = this.data.ongoing.length + this.data.upcoming.length + this.data.ended.length > 0;
    const silent = options.silent !== undefined ? options.silent : hasData;
    if (!hasData) this.setData({ loading: true });
    return api.listPublicActivities().then(res => {
      const list = res.data || [];
      const ongoing = list.filter(a => a.timePhase === 'ongoing' && a.status === 'published');
      const upcoming = list.filter(a => a.timePhase === 'upcoming' && a.status === 'published');
      // ended: finished/cancelled or time ended
      const ended = list.filter(a => a.status === 'finished' || a.status === 'cancelled' || (a.status === 'published' && a.timePhase === 'ended'));
      this.setData({ ongoing, upcoming, ended, loading: false });
    }).catch(err => {
      this.setData({ loading: false });
      if (!silent) showError(err, '加载失败');
      else console.error('加载活动失败', err);
    });
  },

  openDetail(e) {
    const id = e.currentTarget.dataset.id;
    wx.navigateTo({ url: `/pages/activity-detail/activity-detail?id=${id}` });
  }
});
