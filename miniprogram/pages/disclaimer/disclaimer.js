const api = require('../../utils/api');
const { showError } = require('../../utils/util');
const { uploadToPgStorage } = require('../../utils/storage');

Page({
  data: {
    activityId: '',
    disclaimerText: '',
    signed: false,
    hasDrawn: false
  },
  canvas: null,
  ctx: null,
  drawing: false,
  lastX: 0,
  lastY: 0,
  dpr: 1,

  onLoad(options) {
    this.setData({ activityId: options.activityId || '' });
    this.load();
  },

  onReady() {
    this.initCanvas();
  },

  load() {
    if (!this.data.activityId) return;
    api.getActivityDetail(this.data.activityId).then(res => {
      const act = (res.data && res.data.activity) || {};
      this.setData({ disclaimerText: act.disclaimerText || '' });
    }).catch(err => showError(err));
  },

  initCanvas() {
    const query = wx.createSelectorQuery();
    query.select('#signCanvas').fields({ node: true, size: true }).exec((res) => {
      if (!res || !res[0] || !res[0].node) return;
      const canvas = res[0].node;
      const ctx = canvas.getContext('2d');
      const dpr = wx.getSystemInfoSync().pixelRatio || 1;
      canvas.width = res[0].width * dpr;
      canvas.height = res[0].height * dpr;
      ctx.scale(dpr, dpr);
      ctx.lineWidth = 2.5;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#111';
      // white bg
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, res[0].width, res[0].height);
      this.canvas = canvas;
      this.ctx = ctx;
      this.dpr = dpr;
      this.canvasW = res[0].width;
      this.canvasH = res[0].height;
    });
  },

  getPos(e) {
    const t = e.touches[0];
    // For type="2d" canvas, touch x/y are relative to canvas in recent WeChat; use offset if present
    // but in WeChat miniprogram, touch has x/y relative to page; better use changedTouches with bounding rect
    // Simpler: use e.touches[0].x/y which are relative to canvas for canvas touch events
    return { x: t.x, y: t.y };
  },

  onTouchStart(e) {
    if (!this.ctx) return;
    this.drawing = true;
    const p = this.getPos(e);
    this.lastX = p.x;
    this.lastY = p.y;
    this.ctx.beginPath();
    this.ctx.moveTo(p.x, p.y);
  },
  onTouchMove(e) {
    if (!this.drawing || !this.ctx) return;
    const p = this.getPos(e);
    this.ctx.lineTo(p.x, p.y);
    this.ctx.stroke();
    this.lastX = p.x;
    this.lastY = p.y;
    if (!this.data.hasDrawn) this.setData({ hasDrawn: true });
  },
  onTouchEnd() {
    this.drawing = false;
  },

  clearSign() {
    if (!this.ctx) return;
    this.ctx.fillStyle = '#ffffff';
    this.ctx.fillRect(0, 0, this.canvasW, this.canvasH);
    this.ctx.fillStyle = '#111';
    this.setData({ hasDrawn: false, signed: false });
  },

  confirm() {
    if (!this.data.hasDrawn) {
      wx.showToast({ title: '请先手写签名', icon: 'none' });
      return;
    }
    wx.showLoading({ title: '保存签名' });
    wx.canvasToTempFilePath({
      canvas: this.canvas,
      success: (res) => {
        const tempPath = res.tempFilePath;
        const objectName = `signatures/${this.data.activityId}-${Date.now()}.png`;
        uploadToPgStorage(tempPath, objectName, { contentType: 'image/png' }).then(up => {
          const signatureUrl = up.publicUrl;
          this._saveDraft(signatureUrl);
          wx.hideLoading();
          this.goNext();
        }).catch(err => {
          console.error('signature pg upload failed, fallback to temp path', err);
          // Fallback: keep local temp path so manual test flow can continue when storage is unavailable.
          this._saveDraft(tempPath);
          wx.hideLoading();
          wx.showToast({ title: '签名已保存(本地兜底)', icon: 'none' });
          setTimeout(() => this.goNext(), 600);
        });
      },
      fail: (err) => { wx.hideLoading(); showError(err, '导出签名失败'); }
    });
  },

  _saveDraft(signatureValue) {
    const app = getApp();
    app._signupDraft = app._signupDraft || {};
    app._signupDraft[this.data.activityId] = {
      ...(app._signupDraft[this.data.activityId] || {}),
      disclaimerAccepted: true,
      disclaimerSignature: signatureValue
    };
  },

  goNext() {
    api.getActivityDetail(this.data.activityId).then(res => {
      const act = (res.data && res.data.activity) || {};
      if (act.requireInsurance) {
        wx.redirectTo({ url: `/pages/insurance/insurance?activityId=${this.data.activityId}` });
      } else {
        wx.redirectTo({ url: `/pages/signup/signup?activityId=${this.data.activityId}` });
      }
    }).catch(() => {
      wx.redirectTo({ url: `/pages/signup/signup?activityId=${this.data.activityId}` });
    });
  }
});
