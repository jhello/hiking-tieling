const api = require('../../utils/api');
const { showError } = require('../../utils/util');
const { uploadToPgStorage } = require('../../utils/storage');
const app = getApp();

Page({
  data: {
    activityId: '',
    insuranceLink: '',
    insuranceImage: ''
  },
  onLoad(options) {
    this.setData({ activityId: options.activityId || '' });
    // restore draft
    const draft = (((app._signupDraft || {})[this.data.activityId]) || {});
    if (draft.insuranceImage) this.setData({ insuranceImage: draft.insuranceImage });
    this.load();
  },
  load() {
    if (!this.data.activityId) return;
    api.getActivityDetail(this.data.activityId).then(res => {
      const act = (res.data && res.data.activity) || {};
      this.setData({ insuranceLink: act.insuranceLink || '' });
    }).catch(err => showError(err));
  },
  copyLink() {
    if (!this.data.insuranceLink) return;
    wx.setClipboardData({ data: this.data.insuranceLink });
  },
  chooseImage() {
    wx.chooseImage({ count: 1, sizeType: ['compressed'], sourceType: ['album', 'camera'], success: (res) => {
      const path = res.tempFilePaths[0];
      wx.showLoading({ title: '上传中' });
      const extMatch = (path || '').toLowerCase().match(/\.(jpg|jpeg|png|gif|webp)$/);
      const ext = extMatch ? extMatch[1] : 'jpg';
      const objectName = `insurance/${this.data.activityId}-${Date.now()}.${ext}`;
      uploadToPgStorage(path, objectName).then(up => {
        this.setData({ insuranceImage: up.publicUrl });
      }).catch(err => {
        console.error('insurance pg upload failed, fallback to local path', err);
        this.setData({ insuranceImage: path });
        wx.showToast({ title: '已使用本地图片兜底', icon: 'none' });
      }).finally(() => wx.hideLoading());
    }});
  },
  removeImage() { this.setData({ insuranceImage: '' }); },
  preview() { if (this.data.insuranceImage) wx.previewImage({ urls: [this.data.insuranceImage] }); },
  confirm() {
    if (!this.data.insuranceImage) {
      wx.showToast({ title: '请上传保险截图', icon: 'none' });
      return;
    }
    app._signupDraft = app._signupDraft || {};
    app._signupDraft[this.data.activityId] = {
      ...(app._signupDraft[this.data.activityId] || {}),
      insuranceImage: this.data.insuranceImage
    };
    wx.redirectTo({ url: `/pages/signup/signup?activityId=${this.data.activityId}` });
  }
});
