const api = require('../../utils/api');
const { showError } = require('../../utils/util');
const app = getApp();

Page({
  data: {
    activityId: '',
    mode: 'create', // create | edit
    bloodOptions: ['A', 'B', 'AB', 'O', '不清楚', '其他'],
    bloodIndex: 0,
    form: {
      realName: '',
      gender: '',
      age: '',
      hasChild: '',
      bloodType: '',
      allergies: ''
    }
  },

  onLoad(options) {
    this.setData({ activityId: options.activityId || '', mode: options.mode || 'create' });
    if (options.mode === 'edit') {
      wx.setNavigationBarTitle({ title: '修改报名信息' });
    }
    this.prefill();
  },

  prefill() {
    const user = app.globalData.user;
    if (user) {
      const f = { ...this.data.form };
      ['realName','gender','age','hasChild','bloodType','allergies'].forEach(k => {
        if (user[k] !== undefined && user[k] !== null && user[k] !== '') f[k] = String(user[k]);
      });
      const idx = this.data.bloodOptions.indexOf(f.bloodType);
      this.setData({ form: f, bloodIndex: idx >= 0 ? idx : 0 });
    }
    // if edit mode, load existing registration
    if (this.data.mode === 'edit' && this.data.activityId) {
      api.getActivityDetail(this.data.activityId).then(res => {
        const reg = res.data && res.data.myRegistration;
        if (reg && reg.form) {
          const f = { ...this.data.form, ...reg.form };
          const idx = this.data.bloodOptions.indexOf(f.bloodType);
          this.setData({ form: f, bloodIndex: idx >= 0 ? idx : 0 });
        }
      }).catch(() => {});
    }
  },

  onInput(e) {
    const field = e.currentTarget.dataset.field;
    this.setData({ [`form.${field}`]: e.detail.value });
  },
  onRadio(e) {
    const field = e.currentTarget.dataset.field;
    this.setData({ [`form.${field}`]: e.detail.value });
  },
  onBloodChange(e) {
    const idx = Number(e.detail.value);
    this.setData({ bloodIndex: idx, 'form.bloodType': this.data.bloodOptions[idx] });
  },

  validate() {
    const f = this.data.form;
    if (!f.realName.trim()) return '请填写姓名';
    if (!f.gender) return '请选择性别';
    if (!f.age || String(f.age).trim() === '') return '请填写年龄';
    if (!f.hasChild) return '请选择是否带娃';
    if (!f.bloodType) return '请选择血型';
    return '';
  },

  submit() {
    const msg = this.validate();
    if (msg) { wx.showToast({ title: msg, icon: 'none' }); return; }

    if (this.data.mode === 'edit') {
      wx.showLoading({ title: '保存中' });
      api.updateMySignup(this.data.activityId, this.data.form).then(() => {
        wx.showToast({ title: '已保存' });
        setTimeout(() => wx.navigateBack(), 500);
      }).catch(err => showError(err)).finally(() => wx.hideLoading());
      return;
    }

    // create: attach disclaimer/insurance draft
    const draft = (((app._signupDraft || {})[this.data.activityId]) || {});
    const payload = {
      activityId: this.data.activityId,
      form: this.data.form,
      disclaimerAccepted: !!draft.disclaimerAccepted,
      disclaimerSignature: draft.disclaimerSignature || '',
      insuranceImage: draft.insuranceImage || ''
    };
    wx.showLoading({ title: '提交中' });
    api.submitSignup(payload).then(() => {
      // clear draft
      if (app._signupDraft) delete app._signupDraft[this.data.activityId];
      wx.hideLoading();
      wx.showToast({ title: '报名已提交' });
      // go back to detail
      setTimeout(() => {
        wx.redirectTo({ url: `/pages/activity-detail/activity-detail?id=${this.data.activityId}` });
      }, 600);
    }).catch(err => { wx.hideLoading(); showError(err); });
  }
});
