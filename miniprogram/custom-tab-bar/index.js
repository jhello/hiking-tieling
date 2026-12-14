const app = getApp();

const ALL_TABS = [
  { pagePath: '/pages/index/index', text: '全部活动', iconPath: '/images/tab-all.png', selectedIconPath: '/images/tab-all-active.png' },
  { pagePath: '/pages/my/my', text: '我的活动', iconPath: '/images/tab-my.png', selectedIconPath: '/images/tab-my-active.png' },
  { pagePath: '/pages/admin/admin', text: '管理', iconPath: '/images/tab-admin.png', selectedIconPath: '/images/tab-admin-active.png', role: 'admin' },
  { pagePath: '/pages/super-admin/super-admin', text: '超级管理', iconPath: '/images/tab-super.png', selectedIconPath: '/images/tab-super-active.png', role: 'super' }
];

Component({
  data: {
    selected: 0,
    visibleList: ALL_TABS.slice(0, 2)
  },
  lifetimes: {
    attached() { this.refresh(); }
  },
  pageLifetimes: {
    show() { this.refresh(); }
  },
  methods: {
    refresh() {
      const user = app.globalData ? app.globalData.user : null;
      const isAdmin = !!(user && user.isAdmin);
      const isSuper = !!(user && user.isSuperAdmin);
      const visibleList = ALL_TABS.filter(t => {
        if (t.role === 'admin') return isAdmin;
        if (t.role === 'super') return isSuper;
        return true;
      });
      const pages = getCurrentPages();
      const current = pages[pages.length - 1];
      const route = current ? '/' + current.route : '';
      let selected = visibleList.findIndex(t => t.pagePath === route);
      if (selected < 0) selected = 0;
      this.setData({ visibleList, selected });
    },
    switchTab(e) {
      const path = e.currentTarget.dataset.path;
      if (!path) return;
      wx.switchTab({ url: path });
    }
  }
});
