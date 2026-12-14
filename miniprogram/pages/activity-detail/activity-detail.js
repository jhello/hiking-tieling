const api = require('../../utils/api');
const { showError } = require('../../utils/util');
const app = getApp();

const STATUS_LABEL = {
  draft: '待申请', pending_review: '审核中', published: '已发布', rejected: '已驳回', cancelled: '已取消', finished: '已结束'
};

Page({
  data: {
    id: '',
    loading: true,
    activity: null,
    myRegistration: null,
    myColeader: null,
    coLeaders: [],
    registrations: [],
    canSeeRegs: false,
    isCreator: false,
    user: null,
    statusLabel: '',
    statusTagClass: 'tag-gray',
    showSignupBlock: false,
    showMyReg: false,
    statusLabelMap: { pending: '待审核', approved: '已通过', rejected: '已拒绝', quit: '已退出', removed: '已移除' }
  },

  onLoad(options) {
    this.setData({ id: options.id || '' });
  },

  onShow() {
    app.onReady(() => {
      this.setData({ user: app.globalData.user });
      if (this.data.id) this.load();
    });
  },

  onPullDownRefresh() {
    this.load().finally(() => wx.stopPullDownRefresh());
  },

  load() {
    this.setData({ loading: true });
    return api.getActivityDetail(this.data.id).then(res => {
      const d = res.data || {};
      const activity = d.activity;
      const user = app.globalData.user;
      const isCreator = !!(user && activity && activity.creatorOpenid === user._openid);
      const statusLabel = this.computeStatusLabel(activity);
      const statusTagClass = this.computeStatusTag(activity);
      // show signup block for published activities (not creator) - hide if ended/cancelled
      const hasReg = !!(d.myRegistration);
      const showSignupBlock = !!(activity && !isCreator && (hasReg || (activity.status === 'published' && activity.timePhase !== 'ended')));
      this.setData({
        activity,
        myRegistration: d.myRegistration || null,
        myColeader: d.myColeader || null,
        coLeaders: (d.coLeaders || []).filter(c => c.status === 'accepted' || c.status === 'invited'),
        registrations: d.registrations || [],
        canSeeRegs: !!d.canSeeRegs,
        isCreator,
        statusLabel,
        statusTagClass,
        showSignupBlock,
        loading: false
      });
    }).catch(err => {
      this.setData({ loading: false });
      showError(err, '加载失败');
    });
  },

  computeStatusLabel(act) {
    if (!act) return '';
    if (act.status === 'published') {
      if (act.timePhase === 'ongoing') return '进行中';
      if (act.timePhase === 'ended') return '已结束';
      return '报名中';
    }
    return STATUS_LABEL[act.status] || act.status;
  },
  computeStatusTag(act) {
    if (!act) return 'tag-gray';
    if (act.status === 'published') {
      if (act.timePhase === 'ongoing') return 'tag-green';
      if (act.timePhase === 'ended') return 'tag-gray';
      return 'tag-orange';
    }
    if (act.status === 'pending_review') return 'tag-orange';
    if (act.status === 'rejected' || act.status === 'cancelled') return 'tag-red';
    return 'tag-gray';
  },

  previewCover() {
    const url = this.data.activity && this.data.activity.coverImage;
    if (url) wx.previewImage({ urls: [url], current: url });
  },

  goLogin() { wx.switchTab({ url: '/pages/my/my' }); },

  editActivity() {
    wx.navigateTo({ url: `/pages/activity-edit/activity-edit?id=${this.data.id}` });
  },

  submitForReview() {
    wx.showModal({
      title: '提交审核', content: '确认提交给管理员审核发布吗？',
      success: (r) => {
        if (!r.confirm) return;
        wx.showLoading({ title: '提交中' });
        api.submitActivity(this.data.id).then(() => {
          wx.showToast({ title: '已提交' }); this.load();
        }).catch(err => showError(err)).finally(() => wx.hideLoading());
      }
    });
  },

  withdrawReview() {
    wx.showModal({
      title: '撤回申请', content: '确认撤回发布申请吗？',
      success: (r) => {
        if (!r.confirm) return;
        wx.showLoading({ title: '处理中' });
        api.withdrawActivity(this.data.id).then(() => {
          wx.showToast({ title: '已撤回' }); this.load();
        }).catch(err => showError(err)).finally(() => wx.hideLoading());
      }
    });
  },

  deleteActivity() {
    wx.showModal({
      title: '删除活动', content: '确认删除该活动吗？此操作不可恢复。',
      confirmColor: '#c62828',
      success: (r) => {
        if (!r.confirm) return;
        wx.showLoading({ title: '删除中' });
        api.deleteActivity(this.data.id).then(() => {
          wx.showToast({ title: '已删除' });
          setTimeout(() => wx.navigateBack(), 600);
        }).catch(err => showError(err)).finally(() => wx.hideLoading());
      }
    });
  },

  cancelActivity() {
    wx.showModal({
      title: '取消活动', content: '确认取消本次活动吗？取消后不可恢复。',
      confirmColor: '#c62828',
      success: (r) => {
        if (!r.confirm) return;
        wx.showLoading({ title: '处理中' });
        api.cancelActivity(this.data.id).then(() => {
          wx.showToast({ title: '已取消' }); this.load();
        }).catch(err => showError(err)).finally(() => wx.hideLoading());
      }
    });
  },

  finishActivity() {
    wx.showModal({
      title: '结束活动', content: '确认将活动标记为已结束吗？',
      success: (r) => {
        if (!r.confirm) return;
        wx.showLoading({ title: '处理中' });
        api.finishActivity(this.data.id).then(() => {
          wx.showToast({ title: '已结束' }); this.load();
        }).catch(err => showError(err)).finally(() => wx.hideLoading());
      }
    });
  },

  goInviteColeader() {
    // go to invite flow via a simple prompt page? easier: use a picker-like page.
    // We'll navigate to activity-edit? No. We'll use messages? No.
    // Simplest: show a modal to input? Not good. We'll navigate to a dedicated selector.
    // For simplicity, reuse admin/leaders style list in a new page is heavy.
    // Instead: prompt by searching. We'll implement inline on a simple page 'invite'.
    wx.navigateTo({ url: `/pages/activity-edit/activity-edit?id=${this.data.id}&mode=invite` });
  },

  acceptColeader() {
    wx.showLoading({ title: '处理中' });
    api.respondColeaderInvite(this.data.id, true).then(() => {
      wx.showToast({ title: '已同意' }); this.load();
    }).catch(err => showError(err)).finally(() => wx.hideLoading());
  },
  declineColeader() {
    wx.showLoading({ title: '处理中' });
    api.respondColeaderInvite(this.data.id, false).then(() => {
      wx.showToast({ title: '已拒绝' }); this.load();
    }).catch(err => showError(err)).finally(() => wx.hideLoading());
  },
  quitColeader() {
    wx.showModal({
      title: '退出副领队', content: '确认退出本次活动的副领队身份吗？',
      success: (r) => {
        if (!r.confirm) return;
        wx.showLoading({ title: '处理中' });
        api.quitColeader(this.data.id).then(() => {
          wx.showToast({ title: '已退出' }); this.load();
        }).catch(err => showError(err)).finally(() => wx.hideLoading());
      }
    });
  },

  onCancelInvite(e) {
    const openid = e.currentTarget.dataset.openid;
    wx.showLoading({ title: '处理中' });
    api.cancelColeaderInvite(this.data.id, openid).then(() => {
      wx.showToast({ title: '已取消' }); this.load();
    }).catch(err => showError(err)).finally(() => wx.hideLoading());
  },
  onRemoveColeader(e) {
    const openid = e.currentTarget.dataset.openid;
    wx.showModal({
      title: '移除副领队', content: '确认移除该副领队吗？',
      success: (r) => {
        if (!r.confirm) return;
        wx.showLoading({ title: '处理中' });
        api.removeColeader(this.data.id, openid).then(() => {
          wx.showToast({ title: '已移除' }); this.load();
        }).catch(err => showError(err)).finally(() => wx.hideLoading());
      }
    });
  },

  goSignup() {
    if (!app.requireLogin()) return;
    const a = this.data.activity;
    if (a.requireDisclaimer) {
      wx.navigateTo({ url: `/pages/disclaimer/disclaimer?activityId=${this.data.id}` });
    } else if (a.requireInsurance) {
      wx.navigateTo({ url: `/pages/insurance/insurance?activityId=${this.data.id}` });
    } else {
      wx.navigateTo({ url: `/pages/signup/signup?activityId=${this.data.id}` });
    }
  },
  goSignupEdit() {
    wx.navigateTo({ url: `/pages/signup/signup?activityId=${this.data.id}&mode=edit` });
  },
  toggleMyReg() {
    this.setData({ showMyReg: !this.data.showMyReg });
  },
  cancelSignup() {
    wx.showModal({
      title: '确认退出', content: '确认取消/退出本次活动报名吗？',
      success: (r) => {
        if (!r.confirm) return;
        wx.showLoading({ title: '处理中' });
        api.cancelMySignup(this.data.id).then(() => {
          wx.showToast({ title: '已退出' }); this.load();
        }).catch(err => showError(err)).finally(() => wx.hideLoading());
      }
    });
  },

  reviewReg(e) {
    const id = e.currentTarget.dataset.id;
    const approve = e.currentTarget.dataset.approve === true || e.currentTarget.dataset.approve === 'true';
    const doIt = (note) => {
      wx.showLoading({ title: '处理中' });
      api.reviewSignup({ activityId: this.data.id, registrationId: id, approve, note: note || '' })
        .then(() => { wx.showToast({ title: '已处理' }); this.load(); })
        .catch(err => showError(err)).finally(() => wx.hideLoading());
    };
    if (!approve) {
      wx.showModal({
        title: '拒绝原因', editable: true, placeholderText: '可选，填写拒绝原因',
        success: (r) => { if (r.confirm) doIt(r.content || ''); }
      });
    } else {
      doIt('');
    }
  },

  removeMember(e) {
    const id = e.currentTarget.dataset.id;
    wx.showModal({
      title: '移除队员', content: '确认移除该队员吗？',
      confirmColor: '#c62828',
      success: (r) => {
        if (!r.confirm) return;
        wx.showLoading({ title: '处理中' });
        api.removeMember(this.data.id, id).then(() => {
          wx.showToast({ title: '已移除' }); this.load();
        }).catch(err => showError(err)).finally(() => wx.hideLoading());
      }
    });
  }
});
