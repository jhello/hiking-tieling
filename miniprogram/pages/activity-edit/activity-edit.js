const api = require('../../utils/api');
const { showError } = require('../../utils/util');
const app = getApp();

function pad(n) { return n < 10 ? '0' + n : '' + n; }
function buildDateTimeRange() {
  const years = [];
  const months = [];
  const days = [];
  const hours = [];
  const minutes = [];
  const nowY = new Date().getFullYear();
  for (let y = nowY - 1; y <= nowY + 3; y++) years.push(y + '年');
  for (let m = 1; m <= 12; m++) months.push(pad(m) + '月');
  for (let d = 1; d <= 31; d++) days.push(pad(d) + '日');
  for (let h = 0; h < 24; h++) hours.push(pad(h) + '时');
  for (let mi = 0; mi < 60; mi += 5) minutes.push(pad(mi) + '分');
  return [years, months, days, hours, minutes];
}
function parseToIndex(str) {
  const now = new Date();
  let y = now.getFullYear(), m = now.getMonth() + 1, d = now.getDate(), h = 8, mi = 0;
  if (str) {
    const m1 = String(str).match(/(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
    if (m1) { y=+m1[1]; m=+m1[2]; d=+m1[3]; h=+m1[4]; mi=+m1[5]; }
  }
  const nowY = new Date().getFullYear();
  const yi = Math.min(Math.max(y - (nowY - 1), 0), 4);
  const miIdx = Math.min(Math.max(Math.round(mi / 5), 0), 11);
  return [yi, m - 1, d - 1, h, miIdx];
}
function indexToStr(range, idx) {
  const y = range[0][idx[0]].replace('年','');
  const m = range[1][idx[1]].replace('月','');
  const d = range[2][idx[2]].replace('日','');
  const h = range[3][idx[3]].replace('时','');
  const mi = range[4][idx[4]].replace('分','');
  return `${y}-${m}-${d} ${h}:${mi}`;
}

Page({
  data: {
    id: '',
    isEdit: false,
    mode: 'edit', // 'edit' | 'invite'
    canSubmit: false,
    form: {
      title: '',
      startTime: '',
      endTime: '',
      location: '',
      gatherPlace: '',
      maxPeople: '',
      description: '',
      coverImage: '',
      isPublic: true,
      visibleUserIds: [],
      requireDisclaimer: true,
      disclaimerText: '本人自愿参加本次户外活动，充分了解并认可活动具有一定风险。活动过程中将遵守领队安排，注意自身及他人安全；如因个人原因发生意外、伤害或财产损失，责任自负。本人承诺如实填写个人健康信息，不隐瞒病史。',
      requireInsurance: true,
      insuranceLink: ''
    },
    visibleUserIdsText: '',
    descCount: 0,
    dateTimeRange: buildDateTimeRange(),
    startPickerIndex: [1, 0, 0, 8, 0],
    endPickerIndex: [1, 0, 0, 17, 0],
    leaders: [],
    leadersLoading: false
  },

  onLoad(options) {
    const id = options.id || '';
    const mode = options.mode || 'edit';
    this.setData({ id, isEdit: !!id, mode });
    if (mode === 'invite') {
      wx.setNavigationBarTitle({ title: '邀请副领队' });
      this.loadLeaders();
      return;
    }
    if (id) {
      this.loadActivity();
    }
  },

  loadLeaders() {
    this.setData({ leadersLoading: true });
    api.listLeadersPublic().then(res => {
      const me = app.globalData.user;
      const list = (res.data || []).filter(u => !me || u._openid !== me._openid);
      this.setData({ leaders: list, leadersLoading: false });
    }).catch(err => {
      this.setData({ leadersLoading: false });
      showError(err);
    });
  },

  inviteOne(e) {
    const { openid, userid, name } = e.currentTarget.dataset;
    wx.showLoading({ title: '邀请中' });
    api.inviteColeader({ activityId: this.data.id, targetOpenid: openid, targetUserId: userid, targetName: name })
      .then(() => {
        wx.showToast({ title: '已发送邀请' });
      }).catch(err => showError(err)).finally(() => wx.hideLoading());
  },

  loadActivity() {
    wx.showLoading({ title: '加载中' });
    api.getActivityDetail(this.data.id).then(res => {
      const a = (res.data && res.data.activity) || {};
      const form = { ...this.data.form };
      Object.keys(form).forEach(k => { if (a[k] !== undefined && a[k] !== null) form[k] = a[k]; });
      if (a.visibleUserIds) form.visibleUserIds = a.visibleUserIds;
      this.setData({
        form,
        visibleUserIdsText: (a.visibleUserIds || []).join(','),
        descCount: (form.description || '').length,
        startPickerIndex: parseToIndex(form.startTime),
        endPickerIndex: parseToIndex(form.endTime),
        canSubmit: ['draft', 'rejected'].includes(a.status)
      });
    }).catch(err => showError(err)).finally(() => wx.hideLoading());
  },

  onInput(e) {
    const field = e.currentTarget.dataset.field;
    const value = e.detail.value;
    if (field === 'visibleUserIdsText') {
      this.setData({ visibleUserIdsText: value });
      return;
    }
    this.setData({ [`form.${field}`]: value });
    if (field === 'description') this.setData({ descCount: (value || '').length });
  },

  onSwitch(e) {
    const field = e.currentTarget.dataset.field;
    this.setData({ [`form.${field}`]: e.detail.value });
  },

  onDateTimeColumnChange() {
    // no-op; could adjust days per month but not necessary
  },
  onStartChange(e) {
    const idx = e.detail.value;
    this.setData({ startPickerIndex: idx, 'form.startTime': indexToStr(this.data.dateTimeRange, idx) });
  },
  onEndChange(e) {
    const idx = e.detail.value;
    this.setData({ endPickerIndex: idx, 'form.endTime': indexToStr(this.data.dateTimeRange, idx) });
  },

  chooseImage() {
    wx.chooseImage({ count: 1, sizeType: ['compressed'], sourceType: ['album', 'camera'], success: (res) => {
      const path = res.tempFilePaths[0];
      wx.showLoading({ title: '上传中' });
      const cloudPath = `activity-covers/${Date.now()}-${Math.floor(Math.random()*10000)}${path.match(/\.[^.]+$/) ? path.match(/\.[^.]+$/)[0] : '.jpg'}`;
      wx.cloud.uploadFile({ cloudPath, filePath: path }).then(up => {
        this.setData({ 'form.coverImage': up.fileID });
      }).catch(err => showError(err, '上传失败')).finally(() => wx.hideLoading());
    }});
  },
  removeImage() { this.setData({ 'form.coverImage': '' }); },
  previewCover() { if (this.data.form.coverImage) wx.previewImage({ urls: [this.data.form.coverImage] }); },

  collectForm() {
    const f = { ...this.data.form };
    if (!f.title) { wx.showToast({ title: '请填写活动名称', icon: 'none' }); return null; }
    if (!f.startTime) { wx.showToast({ title: '请选择开始时间', icon: 'none' }); return null; }
    if (!f.location) { wx.showToast({ title: '请填写地点', icon: 'none' }); return null; }
    if (f.requireDisclaimer && !f.disclaimerText) { wx.showToast({ title: '请填写免责声明', icon: 'none' }); return null; }
    if (f.requireInsurance && !f.insuranceLink) { wx.showToast({ title: '请填写保险链接', icon: 'none' }); return null; }
    if (!f.isPublic) {
      f.visibleUserIds = this.data.visibleUserIdsText.split(/[,，\s]+/).map(s => s.trim()).filter(Boolean);
    } else {
      f.visibleUserIds = [];
    }
    f.maxPeople = Number(f.maxPeople) || 0;
    return f;
  },

  save() {
    const data = this.collectForm();
    if (!data) return;
    wx.showLoading({ title: '保存中' });
    const p = this.data.isEdit
      ? api.updateActivity(this.data.id, data)
      : api.createActivity(data);
    p.then(res => {
      const id = this.data.id || (res.data && res.data._id);
      wx.showToast({ title: '已保存' });
      if (!this.data.isEdit && id) {
        // switch to edit mode
        this.setData({ id, isEdit: true, canSubmit: true });
        setTimeout(() => wx.redirectTo({ url: `/pages/activity-detail/activity-detail?id=${id}` }), 500);
      } else {
        setTimeout(() => wx.navigateBack(), 500);
      }
    }).catch(err => showError(err)).finally(() => wx.hideLoading());
  },

  saveAndSubmit() {
    const data = this.collectForm();
    if (!data) return;
    wx.showLoading({ title: '提交中' });
    const saveP = this.data.isEdit
      ? api.updateActivity(this.data.id, data).then(() => this.data.id)
      : api.createActivity(data).then(res => res.data && res.data._id);
    saveP.then(id => {
      if (!id) throw new Error('保存失败');
      return api.submitActivity(id).then(() => id);
    }).then(id => {
      wx.showToast({ title: '已提交审核' });
      setTimeout(() => wx.redirectTo({ url: `/pages/activity-detail/activity-detail?id=${id}` }), 600);
    }).catch(err => showError(err)).finally(() => wx.hideLoading());
  }
});
