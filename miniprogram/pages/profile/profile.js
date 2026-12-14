const api = require('../../utils/api');
const { showError } = require('../../utils/util');
const app = getApp();

Page({
  data: {
    bloodOptions: ['A','B','AB','O','不清楚','其他'],
    bloodIndex: 0,
    form: { nickName:'', realName:'', gender:'', age:'', hasChild:'', bloodType:'', allergies:'' }
  },
  onShow() {
    const u = app.globalData.user || {};
    const f = { ...this.data.form };
    Object.keys(f).forEach(k => { if (u[k] !== undefined && u[k] !== null) f[k] = String(u[k]); });
    const idx = this.data.bloodOptions.indexOf(f.bloodType);
    this.setData({ form: f, bloodIndex: idx >= 0 ? idx : 0 });
  },
  onInput(e) { this.setData({ [`form.${e.currentTarget.dataset.field}`]: e.detail.value }); },
  onRadio(e) { this.setData({ [`form.${e.currentTarget.dataset.field}`]: e.detail.value }); },
  onBloodChange(e) { const idx = Number(e.detail.value); this.setData({ bloodIndex: idx, 'form.bloodType': this.data.bloodOptions[idx] }); },
  save() {
    wx.showLoading({ title: '保存中' });
    api.updateProfile(this.data.form).then(() => app.refreshUser()).then(() => {
      wx.showToast({ title: '已保存' }); setTimeout(() => wx.navigateBack(), 400);
    }).catch(err => showError(err)).finally(() => wx.hideLoading());
  }
});
