const path = require('path');
const fs = require('fs');

function assert(condition, message) {
  if (!condition) throw new Error(message || '断言失败');
}

function fmtDate(offsetDays = 0, hour = 8, minute = 0) {
  const d = new Date(Date.now() + offsetDays * 24 * 60 * 60 * 1000);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(hour)}:${p(minute)}`;
}

function user(nickName, openid, extra = {}) {
  return Object.assign({
    nickName,
    _openid: openid,
    avatarUrl: '',
    realName: '',
    gender: '',
    age: '',
    hasChild: '',
    bloodType: '',
    allergies: '',
    isAdmin: false,
    isSuperAdmin: false,
    isLeader: false,
    createdAt: fmtDate(-10),
    updatedAt: fmtDate(-10)
  }, extra);
}

function activity(title, creatorOpenid, extra = {}) {
  return Object.assign({
    title,
    creatorOpenid,
    creatorName: creatorOpenid === '__me__' ? '当前用户' : '其他领队',
    status: 'published',
    isPublic: true,
    visibleUserIds: [],
    requireDisclaimer: false,
    requireInsurance: false,
    disclaimerText: '免责声明测试文本',
    insuranceLink: 'https://example.com/insurance',
    startTime: fmtDate(1),
    endTime: fmtDate(2),
    location: '铁岭市测试地点',
    gatherPlace: '集合点',
    gatherTime: fmtDate(1, 7),
    maxPeople: 30,
    description: '自动化测试活动描述',
    createdAt: fmtDate(-2),
    updatedAt: fmtDate(-2)
  }, extra);
}

function registration(activityTitle, userOpenid, extra = {}) {
  return Object.assign({
    activityTitle,
    userOpenid,
    status: 'pending',
    form: {
      realName: '测试报名人',
      gender: '男',
      age: '30',
      hasChild: '否',
      bloodType: 'A',
      allergies: '无'
    },
    disclaimerAccepted: false,
    disclaimerSignature: '',
    insuranceImage: '',
    createdAt: fmtDate(-1),
    updatedAt: fmtDate(-1),
    appliedAt: fmtDate(-1)
  }, extra);
}

function coleader(activityTitle, userOpenid, extra = {}) {
  return Object.assign({
    activityTitle,
    userOpenid,
    status: 'invited',
    nickName: '测试副领队',
    avatarUrl: '',
    invitedAt: fmtDate(-1),
    createdAt: fmtDate(-1),
    updatedAt: fmtDate(-1)
  }, extra);
}

function message(toOpenid, type, extra = {}) {
  return Object.assign({
    toOpenid,
    fromOpenid: 'openid_other',
    type,
    title: '测试消息',
    content: '测试消息内容',
    activityId: '',
    needAction: false,
    actionStatus: 'pending',
    read: false,
    createdAt: fmtDate(0)
  }, extra);
}

function find(list, predicate, label) {
  const item = (list || []).find(predicate);
  assert(item, `未找到${label || '记录'}`);
  return item;
}

async function poll(fn, timeout = 6000, interval = 150) {
  const start = Date.now();
  let last;
  while (Date.now() - start < timeout) {
    try {
      const value = await fn();
      if (value) return value;
    } catch (e) {
      last = e;
    }
    await new Promise((resolve) => setTimeout(resolve, interval));
  }
  if (last) throw last;
  throw new Error('等待超时');
}

async function waitForPageData(page, predicate, timeout) {
  return poll(async () => {
    const data = await page.data();
    return predicate(data) ? data : null;
  }, timeout);
}

async function findByText(page, selector, text) {
  const elements = await page.$$(selector);
  for (const el of elements) {
    try {
      const t = await el.text();
      if (t && t.includes(text)) return el;
    } catch (e) { /* skip detached nodes */ }
  }
  return null;
}

async function tapText(page, selector, text) {
  const el = await findByText(page, selector, text);
  assert(el, `未找到可点击元素: ${selector} 包含 "${text}"`);
  await el.tap();
}

module.exports = {
  assert,
  fmtDate,
  user,
  activity,
  registration,
  coleader,
  message,
  find,
  poll,
  waitForPageData,
  findByText,
  tapText,
  path,
  fs
};
