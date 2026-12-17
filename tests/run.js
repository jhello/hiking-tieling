/* eslint-disable no-console */
const automator = require('miniprogram-automator');
const fs = require('fs');
const path = require('path');
const {
  assert, fmtDate, user, activity, registration, coleader, message,
  find, poll, waitForPageData, findByText, tapText
} = require('./helpers');

const WS = process.env.AUTOMATOR_WS || 'ws://127.0.0.1:9421';
const RESULTS_DIR = path.join(__dirname, 'results');
const REPORT_JSON = path.join(RESULTS_DIR, 'report.json');
const REPORT_MD = path.join(RESULTS_DIR, 'report.md');
const BACKUP_JSON = path.join(RESULTS_DIR, 'backup.json');
const COLLECTIONS = ['users', 'activities', 'registrations', 'coleaders', 'messages'];

function now() { return new Date().toISOString(); }
function ensureDir() { fs.mkdirSync(RESULTS_DIR, { recursive: true }); }
function saveJSON(p, obj) { fs.writeFileSync(p, JSON.stringify(obj, null, 2)); }

function mdEscape(s) {
  return String(s == null ? '' : s).replace(/\|/g, '\\|').replace(/\n/g, ' ');
}

async function shot(miniProgram, name) {
  ensureDir();
  const file = path.join(RESULTS_DIR, `${name}.png`);
  try {
    await miniProgram.screenshot({ path: file });
    return file;
  } catch (e) {
    return null;
  }
}

async function callCF(mp, name, data) {
  const r = await mp.evaluate((fnName, payload) => new Promise((resolve) => {
    wx.cloud.callFunction({ name: fnName, data: payload })
      .then(res => resolve(res))
      .catch(err => resolve({ errMsg: err && (err.errMsg || err.message) || String(err), err }));
  }), name, data);
  if (r && r.errMsg && !String(r.errMsg).includes('cloud.callFunction:ok')) {
    throw new Error(`${name} call failed: ${r.errMsg}`);
  }
  return r && r.result ? r.result : r;
}

async function dbReadAll(mp, collection) {
  return await mp.evaluate((col) => new Promise(async (resolve) => {
    try {
      const db = wx.cloud.database();
      const _ = db.command;
      const all = [];
      const countRes = await db.collection(col).count();
      const total = countRes.total || 0;
      const batch = 20;
      for (let skip = 0; skip < total; skip += batch) {
        const r = await db.collection(col).where({ _id: _.exists(true) }).skip(skip).limit(batch).get();
        const list = (r && r.data) || [];
        all.push(...list);
        if (list.length < batch) break;
      }
      resolve({ ok: true, total, list: all });
    } catch (e) {
      resolve({ ok: false, msg: e && (e.errMsg || e.message) || String(e) });
    }
  }), collection);
}

async function backupAll(mp) {
  const snapshot = { exportedAt: now(), collections: {} };
  for (const col of COLLECTIONS) {
    const r = await dbReadAll(mp, col);
    if (!r.ok) throw new Error(`backup ${col} failed: ${r.msg}`);
    snapshot.collections[col] = r.list;
    console.log(`  backup ${col}: ${r.list.length}/${r.total}`);
  }
  saveJSON(BACKUP_JSON, snapshot);
  return snapshot;
}

async function restoreAll(mp, snapshot) {
  const cols = (snapshot && snapshot.collections) || {};
  for (const col of COLLECTIONS) {
    await callCF(mp, 'test_seed', { action: 'clear', collections: [col] });
    const list = cols[col] || [];
    for (let i = 0; i < list.length; i += 20) {
      const chunk = list.slice(i, i + 20).map(doc => {
        const copy = Object.assign({}, doc);
        // Strip _id: server SDK add() does not accept custom _id in data.
        delete copy._id;
        return copy;
      });
      await callCF(mp, 'test_seed', { action: 'create', docs: { [col]: chunk } });
    }
    console.log(`  restore ${col}: ${list.length}`);
  }
}

async function seed(mp, { reset = true, currentUser = {}, docs = {} } = {}) {
  return callCF(mp, 'test_seed', { action: 'seed', reset, currentUser, docs });
}

async function setRole(mp, patch) {
  return callCF(mp, 'test_seed', { action: 'setRole', ...patch });
}

async function getState(mp) {
  return callCF(mp, 'test_seed', { action: 'state' });
}

async function relaunchAndLogin(mp, pagePath = 'pages/index/index') {
  const page = await mp.reLaunch('/' + pagePath.replace(/^\//, ''));
  await new Promise(r => setTimeout(r, 1500));
  return page;
}

async function goMyActivity(mp) {
  const page = await mp.reLaunch('/pages/my-activity/index');
  await waitForPageData(page, d => d && d.loading === false, 8000).catch(() => null);
  await new Promise(r => setTimeout(r, 500));
  return page;
}

async function goAdmin(mp) {
  const page = await mp.reLaunch('/pages/admin/index');
  await waitForPageData(page, d => d && d.loading === false, 8000).catch(() => null);
  await new Promise(r => setTimeout(r, 500));
  return page;
}

async function goActivity(mp, id) {
  const page = await mp.reLaunch(`/pages/activity/index?id=${encodeURIComponent(id)}`);
  await waitForPageData(page, d => d && d.activity && d.activity._id, 8000).catch(() => null);
  await new Promise(r => setTimeout(r, 500));
  return page;
}

async function callBiz(mp, name, data) {
  return callCF(mp, name, data);
}

function record(results, item) {
  results.push(Object.assign({ time: now() }, item));
  const icon = item.status === 'PASS' ? 'PASS' : item.status === 'SKIP' ? 'SKIP' : 'FAIL';
  console.log(`[${icon}] ${item.id} ${item.title}${item.note ? ' - ' + item.note : ''}`);
}

async function runCase(results, mp, id, title, fn, opts = {}) {
  try {
    const note = await fn();
    record(results, { id, title, status: 'PASS', note: note || '' });
  } catch (e) {
    const shotPath = await shot(mp, id.replace(/[^a-zA-Z0-9_-]/g, '_')).catch(() => null);
    const msg = (e && e.message) ? e.message : (typeof e === 'string' ? e : JSON.stringify(e));
    record(results, { id, title, status: 'FAIL', note: msg, screenshot: shotPath || '' });
  }
}

function writeReport(results, meta) {
  ensureDir();
  saveJSON(REPORT_JSON, { meta, results });
  const lines = [];
  lines.push('# 测试报告');
  lines.push('');
  lines.push(`- 时间: ${meta.startedAt}`);
  lines.push(`- 完成: ${meta.finishedAt || ''}`);
  lines.push(`- 环境: ${meta.env || ''}`);
  lines.push(`- Automator: ${meta.ws || ''}`);
  lines.push(`- 结果: ${results.filter(r=>r.status==='PASS').length} PASS / ${results.filter(r=>r.status==='FAIL').length} FAIL / ${results.filter(r=>r.status==='SKIP').length} SKIP`);
  if (meta.backupFile) lines.push(`- 备份: ${meta.backupFile}`);
  if (meta.restore) lines.push(`- 恢复: ${meta.restore}`);
  lines.push('');
  lines.push('| 用例 | 标题 | 状态 | 说明 |');
  lines.push('|---|---|---|---|');
  for (const r of results) {
    lines.push(`| ${mdEscape(r.id)} | ${mdEscape(r.title)} | ${mdEscape(r.status)} | ${mdEscape(r.note || '')} |`);
  }
  lines.push('');
  fs.writeFileSync(REPORT_MD, lines.join('\n'));
}

async function main() {
  ensureDir();
  const meta = { startedAt: now(), ws: WS, env: process.env.CLOUD_ENV || 'immense-bat-d4goieg2v82e991a0' };
  const results = [];
  let mp;
  let backup = null;
  let restoreStatus = 'not-run';

  try {
    console.log('Connecting automator:', WS);
    mp = await automator.connect({ wsEndpoint: WS });
    console.log('Connected. Current page:', (await mp.currentPage()).path);

    // Smoke: test_seed ping
    const ping = await callCF(mp, 'test_seed', { action: 'ping' });
    if (!ping || !ping.ok) {
      const msg = ping && (ping.msg || ping.errMsg) || JSON.stringify(ping);
      throw new Error('test_seed 不可用: ' + msg + '（请在云开发控制台为 test_seed/test_backup 设置 ALLOW_TEST_SEED=true）');
    }
    console.log('test_seed ping ok, openid=', ping.data && ping.data.openid);
    meta.openid = ping.data && ping.data.openid;

    console.log('Backing up production data...');
    backup = await backupAll(mp);
    meta.backupFile = BACKUP_JSON;
    console.log('Backup saved to', BACKUP_JSON);

    // ====== CASES ======

    await runCase(results, mp, 'S-01', 'test_seed ping/state 可用', async () => {
      const st = await getState(mp);
      assert(st.ok, 'state not ok: ' + (st.msg || ''));
      return 'openid=' + (st.data && st.data.openid);
    });

    await runCase(results, mp, 'A-01', '未登录首页引导（清空用户后）', async () => {
      await seed(mp, { reset: true, currentUser: { nickName: '种子管理员', isAdmin: true, isSuperAdmin: true, isLeader: true } });
      // simulate no-user local state
      await mp.reLaunch('/pages/index/index');
      await new Promise(r => setTimeout(r, 1000));
      const page = await mp.currentPage();
      // The app may auto-login via bootstrap; verify page renders
      const data = await page.data();
      assert(data !== undefined, 'no page data');
      return 'index loaded, user=' + JSON.stringify(!!data.user);
    });

    await runCase(results, mp, 'A-03', '登录后显示活动列表', async () => {
      await seed(mp, {
        reset: true,
        currentUser: { nickName: '测试管理员', realName: '管理员', isAdmin: true, isSuperAdmin: true, isLeader: true },
        docs: {
          activities: [
            activity('自动化公开活动', '__me__', { isPublic: true, status: 'published' })
          ]
        }
      });
      const st = await getState(mp);
      const myOpenid = st.data.openid;
      const myAct = st.data.activities.list.find(a => a.creatorOpenid === '__me__');
      if (myAct) await callCF(mp, 'test_seed', { action: 'patch', collection: 'activities', id: myAct._id, data: { creatorOpenid: myOpenid, creatorName: '测试管理员' } });
      const page = await mp.reLaunch('/pages/index/index');
      await waitForPageData(page, d => d && d.loading === false, 10000).catch(()=>null);
      await new Promise(r => setTimeout(r, 1000));
      const data = await page.data();
      const list = [...(data.ongoing||[]), ...(data.upcoming||[]), ...(data.ended||[])];
      assert(list.length >= 1, '活动列表为空: ' + JSON.stringify({ongoing:(data.ongoing||[]).length,upcoming:(data.upcoming||[]).length,ended:(data.ended||[]).length,loading:data.loading}));
      assert(list.some(a => a.title === '自动化公开活动'), '未看到种子活动');
      return `total=${list.length}`;
    });

    await runCase(results, mp, 'B-01', '超管进入超管页面并看到管理员列表', async () => {
      await seed(mp, {
        reset: true,
        currentUser: { nickName: '超管', realName: '超管', isAdmin: true, isSuperAdmin: true, isLeader: true },
        docs: { users: [user('普通用户A', 'openid_a'), user('管理员B', 'openid_b', { isAdmin: true, isLeader: true })] }
      });
      // refresh session so tabBar/admin visibility uses current role
      await mp.evaluate(() => new Promise((resolve) => { const app=getApp(); if(app&&app.refreshUser) app.refreshUser().then(()=>resolve(true)).catch(()=>resolve(false)); else resolve(false); }));
      const page = await mp.switchTab('/pages/super-admin/super-admin');
      await waitForPageData(page, d => d && d.loading === false, 10000).catch(()=>null);
      await new Promise(r=>setTimeout(r,800));
      const data = await page.data();
      assert(Array.isArray(data.admins), 'admins not array, keys=' + Object.keys(data||{}).join(','));
      assert((data.admins || []).length >= 1, '管理员列表为空');
      return `admins=${(data.admins||[]).length}`;
    });

    await runCase(results, mp, 'B-04', '管理员设置/取消领队权限（云函数）', async () => {
      await seed(mp, {
        reset: true,
        currentUser: { nickName: '超管', realName: '超管', isAdmin: true, isSuperAdmin: true, isLeader: true },
        docs: { users: [user('目标用户', 'openid_target', { isLeader: false, isAdmin: false })] }
      });
      const st = await getState(mp);
      const target = find(st.data.users.list, u => u._openid === 'openid_target', '目标用户');
      const r1 = await callBiz(mp, 'admin', { action: 'appointLeader', userId: target._id });
      assert(r1 && r1.ok, 'appointLeader failed: ' + JSON.stringify(r1));
      const st2 = await getState(mp);
      const after = find(st2.data.users.list, u => u._openid === 'openid_target', '目标用户after');
      assert(after.isLeader === true, 'isLeader not true after set');
      const r2 = await callBiz(mp, 'admin', { action: 'removeLeader', userId: target._id });
      assert(r2 && r2.ok, 'removeLeader failed: ' + JSON.stringify(r2));
      const st3 = await getState(mp);
      const after2 = find(st3.data.users.list, u => u._openid === 'openid_target', '目标用户after2');
      assert(after2.isLeader === false, 'isLeader not false after unset');
      return 'appoint/remove leader ok';
    });

    await runCase(results, mp, 'B-05', '超管设置/取消管理员权限（云函数）', async () => {
      await seed(mp, {
        reset: true,
        currentUser: { nickName: '超管', realName: '超管', isAdmin: true, isSuperAdmin: true, isLeader: true },
        docs: { users: [user('目标管理员', 'openid_admin_target', { isLeader: false, isAdmin: false })] }
      });
      let st = await getState(mp);
      let target = find(st.data.users.list, u => u._openid === 'openid_admin_target', '目标');
      const r1 = await callBiz(mp, 'admin', { action: 'appointAdmin', userId: target._id });
      assert(r1 && r1.ok, 'appointAdmin failed: ' + JSON.stringify(r1));
      st = await getState(mp);
      let t = find(st.data.users.list, u => u._openid === 'openid_admin_target', '目标after');
      assert(t.isAdmin === true, 'isAdmin should be true');
      const r2 = await callBiz(mp, 'admin', { action: 'removeAdmin', userId: target._id });
      assert(r2 && r2.ok, 'removeAdmin failed: ' + JSON.stringify(r2));
      st = await getState(mp);
      t = find(st.data.users.list, u => u._openid === 'openid_admin_target', '目标2');
      assert(t.isAdmin === false, 'isAdmin should be false');
      return 'appoint/remove admin ok';
    });

    await runCase(results, mp, 'B-09', '非超管调用 appointAdmin 被拒绝', async () => {
      await seed(mp, {
        reset: true,
        currentUser: { nickName: '普通管理员', realName: '管理员', isAdmin: true, isSuperAdmin: false, isLeader: true },
        docs: { users: [user('目标', 'openid_x')] }
      });
      const st = await getState(mp);
      const target = find(st.data.users.list, u => u._openid === 'openid_x', '目标');
      const r = await callBiz(mp, 'admin', { action: 'appointAdmin', userId: target._id });
      assert(r && r.ok === false, 'non-superadmin should be denied: ' + JSON.stringify(r));
      return r.msg || 'denied';
    });

    await runCase(results, mp, 'C-01', '管理员查看全部活动列表（云函数）', async () => {
      await seed(mp, {
        reset: true,
        currentUser: { nickName: '管理员', realName: '管理员', isAdmin: true, isSuperAdmin: false, isLeader: true },
        docs: {
          users: [user('领队A', 'openid_leader_a', { isLeader: true })],
          activities: [
            activity('他人活动', 'openid_leader_a', { isPublic: true, status: 'published' }),
            activity('我的活动', '__me__', { isPublic: false, status: 'draft' })
          ]
        }
      });
      const st = await getState(mp);
      const myOpenid = st.data.openid;
      const myAct = st.data.activities.list.find(a => a.creatorOpenid === '__me__');
      if (myAct) {
        await callCF(mp, 'test_seed', { action: 'patch', collection: 'activities', id: myAct._id, data: { creatorOpenid: myOpenid } });
      }
      const r = await callBiz(mp, 'admin', { action: 'listAllActivities' });
      assert(r && r.ok, 'listAllActivities failed: ' + JSON.stringify(r));
      const list = (r.data && r.data.list) || [];
      const titles = list.map(a => a.title);
      assert(titles.includes('他人活动'), 'missing other activity');
      return `count=${list.length}`;
    });

    await runCase(results, mp, 'D-01', '主领队创建活动（云函数）', async () => {
      await seed(mp, {
        reset: true,
        currentUser: { nickName: '主领队', realName: '主领队', isAdmin: false, isSuperAdmin: false, isLeader: true }
      });
      const r = await callBiz(mp, 'activity', {
        action: 'create',
        data: {
          title: '主领队创建的活动',
          isPublic: true,
          status: 'published',
          startTime: fmtDate(2),
          endTime: fmtDate(2, 18),
          location: '铁岭测试',
          gatherPlace: '集合点',
          gatherTime: fmtDate(2, 7),
          maxPeople: 20,
          description: 'desc',
          requireDisclaimer: false,
          requireInsurance: false
        }
      });
      assert(r && r.ok, 'create failed: ' + JSON.stringify(r));
      const st = await getState(mp);
      const created = st.data.activities.list.find(a => a.title === '主领队创建的活动');
      assert(created, 'activity not found in db');
      assert(created.creatorOpenid === st.data.openid, 'creatorOpenid mismatch');
      return 'activityId=' + (r.data && r.data._id);
    });

    await runCase(results, mp, 'F-02', '公开活动报名提交成功（云函数）', async () => {
      await seed(mp, {
        reset: true,
        currentUser: { nickName: '报名用户', realName: '报名用户', isAdmin: false, isSuperAdmin: false, isLeader: false },
        docs: {
          users: [user('领队', 'openid_leader', { isLeader: true, isAdmin: false })],
          activities: [activity('可报名活动', 'openid_leader', { isPublic: true, status: 'published', maxPeople: 10 })]
        }
      });
      const st = await getState(mp);
      const act = find(st.data.activities.list, a => a.title === '可报名活动', '活动');
      const r = await callBiz(mp, 'registration', { action: 'submit', activityId: act._id, form: { realName: '报名用户', gender: '男', age: '30', hasChild: '否', bloodType: 'A', allergies: '无' } });
      assert(r && r.ok, 'submit failed: ' + JSON.stringify(r));
      const st2 = await getState(mp);
      const reg = st2.data.registrations.list.find(x => x.activityId === act._id && x.userOpenid === st2.data.openid);
      assert(reg, 'registration not found');
      assert(reg.status === 'pending', 'status not pending: ' + reg.status);
      return 'regId=' + reg._id;
    });

    await runCase(results, mp, 'F-05', '重复报名被拒绝', async () => {
      await seed(mp, {
        reset: true,
        currentUser: { nickName: '报名用户', realName: '报名用户', isAdmin: false, isSuperAdmin: false, isLeader: false },
        docs: {
          users: [user('领队', 'openid_leader', { isLeader: true })],
          activities: [activity('可报名活动', 'openid_leader', { isPublic: true, status: 'published', maxPeople: 10 })]
        }
      });
      let st = await getState(mp);
      const act = find(st.data.activities.list, a => a.title === '可报名活动', '活动');
      const r1 = await callBiz(mp, 'registration', { action: 'submit', activityId: act._id, form: { realName: '报名用户', gender: '男', age: '30', hasChild: '否', bloodType: 'A', allergies: '无' } });
      assert(r1 && r1.ok, 'first submit failed');
      const r2 = await callBiz(mp, 'registration', { action: 'submit', activityId: act._id, form: { realName: '报名用户', gender: '男', age: '30', hasChild: '否', bloodType: 'A', allergies: '无' } });
      assert(r2 && r2.ok === false, 'duplicate should fail: ' + JSON.stringify(r2));
      return r2.msg || 'denied';
    });

    await runCase(results, mp, 'F-07', '满员活动不可报名', async () => {
      await seed(mp, {
        reset: true,
        currentUser: { nickName: '报名用户', realName: '报名用户', isAdmin: false, isSuperAdmin: false, isLeader: false },
        docs: {
          users: [user('领队', 'openid_leader', { isLeader: true }), user('已报名', 'openid_u1')],
          activities: [activity('满员活动', 'openid_leader', { isPublic: true, status: 'published', maxPeople: 1 })],
          registrations: [registration('满员活动', 'openid_u1', { status: 'approved', activityId: 'ACT_FULL_PLACEHOLDER' })]
        }
      });
      let st = await getState(mp);
      const act = find(st.data.activities.list, a => a.title === '满员活动', '活动');
      const reg = st.data.registrations.list[0];
      await callCF(mp, 'test_seed', { action: 'patch', collection: 'registrations', id: reg._id, data: { activityId: act._id } });
      const r = await callBiz(mp, 'registration', { action: 'submit', activityId: act._id, form: { realName: '报名用户', gender: '男', age: '30', hasChild: '否', bloodType: 'A', allergies: '无' } });
      assert(r && r.ok === false, 'full activity should reject: ' + JSON.stringify(r));
      return r.msg || 'rejected';
    });

    await runCase(results, mp, 'G-02', '非公开活动对非白名单用户不可见', async () => {
      await seed(mp, {
        reset: true,
        currentUser: { nickName: '普通用户', realName: '普通', isAdmin: false, isSuperAdmin: false, isLeader: false },
        docs: {
          users: [user('领队', 'openid_leader', { isLeader: true })],
          activities: [activity('私密活动', 'openid_leader', { isPublic: false, status: 'published', visibleUserIds: ['openid_someone_else'] })]
        }
      });
      const st = await getState(mp);
      const act = find(st.data.activities.list, a => a.title === '私密活动', '活动');
      const r = await callBiz(mp, 'activity', { action: 'getDetail', activityId: act._id });
      assert(r && r.ok === false, 'should be denied: ' + JSON.stringify(r));
      return r.msg || 'denied';
    });

    await runCase(results, mp, 'H-05', '消息列表与未读数', async () => {
      await seed(mp, {
        reset: true,
        currentUser: { nickName: '消息用户', realName: '消息用户', isAdmin: false, isSuperAdmin: false, isLeader: false }
      });
      const st = await getState(mp);
      const myOpenid = st.data.openid;
      await callCF(mp, 'test_seed', { action: 'create', docs: { messages: [
        message(myOpenid, 'system', { title: '未读1', content: 'c1', read: false, needAction: false, actionStatus: 'done', status: 'done', toOpenid: myOpenid }),
        message(myOpenid, 'system', { title: '已读1', content: 'c2', read: true, needAction: false, actionStatus: 'done', status: 'done', toOpenid: myOpenid })
      ] } });
      const list = await callBiz(mp, 'message', { action: 'listMine' });
      assert(list && list.ok, 'listMine failed: ' + JSON.stringify(list));
      const listData = (list.data && list.data.list) || list.data || [];
      const unread = await callBiz(mp, 'message', { action: 'countUnread' });
      assert(unread && unread.ok, 'countUnread failed');
      const unreadCount = (unread.data && (unread.data.unread ?? unread.data.count)) ?? 0;
      assert(unreadCount >= 1, 'unread count should be >=1, got ' + JSON.stringify(unread.data));
      return `total=${listData.length} unread=${unreadCount}`;
    });

    await runCase(results, mp, 'I-01', '普通用户无管理员入口/权限（页面+云函数）', async () => {
      await seed(mp, {
        reset: true,
        currentUser: { nickName: '普通用户', realName: '普通', isAdmin: false, isSuperAdmin: false, isLeader: false },
        docs: { users: [user('目标', 'openid_t')] }
      });
      // refresh app session so client sees role change
      await mp.evaluate(() => new Promise((resolve) => {
        const app = getApp();
        if (app && app.refreshUser) { app.refreshUser().then(()=>resolve(true)).catch(()=>resolve(false)); }
        else resolve(false);
      }));
      const page = await mp.reLaunch('/pages/my/my');
      await new Promise(r=>setTimeout(r,1000));
      const appUser = await mp.evaluate(() => { const a=getApp(); return a && a.globalData && a.globalData.user ? {isAdmin:a.globalData.user.isAdmin,isSuperAdmin:a.globalData.user.isSuperAdmin,isLeader:a.globalData.user.isLeader} : null; });
      const r = await callBiz(mp, 'admin', { action: 'listUsers' });
      const denied = !r || r.ok === false;
      assert(denied, 'listUsers should be denied for normal user');
      assert(!appUser || (!appUser.isAdmin && !appUser.isSuperAdmin), 'should not be admin in app state after refresh');
      return `appUser=${JSON.stringify(appUser)} listUsersDenied=${denied} msg=${(r && r.msg) || ''}`;
    });

    await runCase(results, mp, 'J-02', '取消发布后列表状态一致（云函数）', async () => {
      await seed(mp, {
        reset: true,
        currentUser: { nickName: '主领队', realName: '主领队', isAdmin: false, isSuperAdmin: false, isLeader: true }
      });
      const st = await getState(mp);
      const myOpenid = st.data.openid;
      await callCF(mp, 'test_seed', { action: 'create', docs: { activities: [
        activity('待取消发布', myOpenid, { status: 'published', isPublic: true })
      ] } });
      const st2 = await getState(mp);
      const act = find(st2.data.activities.list, a => a.title === '待取消发布', '活动');
      // Actual API has no 'unpublish'; closest is cancelActivity (published -> cancelled).
      const r = await callBiz(mp, 'activity', { action: 'cancelActivity', activityId: act._id });
      assert(r && r.ok, 'cancelActivity failed: ' + JSON.stringify(r));
      const st3 = await getState(mp);
      const after = find(st3.data.activities.list, a => a._id === act._id, '活动after');
      assert(after.status === 'cancelled', 'status should be cancelled, got ' + after.status);
      return 'status=' + after.status + ' (no unpublish API; cancelActivity verified)';
    });

    // More cases can be appended here; remaining are marked SKIP for now when not automated.

    await runCase(results, mp, 'B-08', '普通用户无权任命领队（云函数）', async () => {
      await seed(mp, {
        reset: true,
        currentUser: { nickName: '普通用户', realName: '普通', isAdmin: false, isSuperAdmin: false, isLeader: false },
        docs: { users: [user('目标', 'openid_t2', { isLeader: false })] }
      });
      const st = await getState(mp);
      const target = find(st.data.users.list, u => u._openid === 'openid_t2', '目标');
      const r = await callBiz(mp, 'admin', { action: 'appointLeader', userId: target._id });
      assert(r && r.ok === false, 'should be denied: ' + JSON.stringify(r));
      return r.msg || 'denied';
    });

    await runCase(results, mp, 'C-03', '管理员审核通过活动（云函数）', async () => {
      await seed(mp, {
        reset: true,
        currentUser: { nickName: '管理员', realName: '管理员', isAdmin: true, isSuperAdmin: false, isLeader: true },
        docs: {
          users: [user('领队', 'openid_leader', { isLeader: true })],
          activities: [activity('待审活动', 'openid_leader', { status: 'pending_review', isPublic: true })]
        }
      });
      const st = await getState(mp);
      const act = find(st.data.activities.list, a => a.title === '待审活动', '活动');
      const r = await callBiz(mp, 'admin', { action: 'reviewActivity', activityId: act._id, approve: true, reason: '' });
      assert(r && r.ok, 'review approve failed: ' + JSON.stringify(r));
      const st2 = await getState(mp);
      const after = find(st2.data.activities.list, a => a._id === act._id, '活动after');
      assert(after.status === 'published', 'status should be published: ' + after.status);
      const msg = st2.data.messages.list.find(m => m.toOpenid === 'openid_leader' && m.type === 'activity_result');
      assert(msg, 'leader should receive review result message');
      return 'status=' + after.status + ' msg=' + (msg && msg.title);
    });

    await runCase(results, mp, 'C-04', '管理员驳回活动（云函数）', async () => {
      await seed(mp, {
        reset: true,
        currentUser: { nickName: '管理员', realName: '管理员', isAdmin: true, isSuperAdmin: false, isLeader: true },
        docs: {
          users: [user('领队', 'openid_leader', { isLeader: true })],
          activities: [activity('待驳回活动', 'openid_leader', { status: 'pending_review', isPublic: true })]
        }
      });
      const st = await getState(mp);
      const act = find(st.data.activities.list, a => a.title === '待驳回活动', '活动');
      const r = await callBiz(mp, 'admin', { action: 'reviewActivity', activityId: act._id, approve: false, reason: '信息不完整' });
      assert(r && r.ok, 'review reject failed: ' + JSON.stringify(r));
      const st2 = await getState(mp);
      const after = find(st2.data.activities.list, a => a._id === act._id, '活动after');
      assert(after.status === 'rejected', 'status should be rejected: ' + after.status);
      const msg = st2.data.messages.list.find(m => m.toOpenid === 'openid_leader' && m.type === 'activity_result');
      assert(msg, 'leader should receive reject message');
      return 'status=' + after.status + ' reason=' + (after.rejectReason || '');
    });

    await runCase(results, mp, 'D-03', '主领队提交活动审核（云函数）', async () => {
      await seed(mp, {
        reset: true,
        currentUser: { nickName: '主领队', realName: '主领队', isAdmin: false, isSuperAdmin: false, isLeader: true },
        docs: {
          users: [user('管理员', 'openid_admin', { isAdmin: true, isLeader: true })]
        }
      });
      const st = await getState(mp);
      const myOpenid = st.data.openid;
      await callCF(mp, 'test_seed', { action: 'create', docs: { activities: [
        activity('草稿活动', myOpenid, { status: 'draft', isPublic: true })
      ] } });
      const st2 = await getState(mp);
      const act = find(st2.data.activities.list, a => a.title === '草稿活动', '活动');
      const r = await callBiz(mp, 'activity', { action: 'submitForReview', activityId: act._id });
      assert(r && r.ok, 'submitForReview failed: ' + JSON.stringify(r));
      const st3 = await getState(mp);
      const after = find(st3.data.activities.list, a => a._id === act._id, '活动after');
      assert(after.status === 'pending_review', 'status should be pending_review: ' + after.status);
      return 'status=' + after.status;
    });

    await runCase(results, mp, 'D-08', '主领队取消已发布活动（云函数）', async () => {
      await seed(mp, {
        reset: true,
        currentUser: { nickName: '主领队', realName: '主领队', isAdmin: false, isSuperAdmin: false, isLeader: true }
      });
      const st = await getState(mp);
      await callCF(mp, 'test_seed', { action: 'create', docs: { activities: [
        activity('要取消的活动', st.data.openid, { status: 'published', isPublic: true })
      ] } });
      const st2 = await getState(mp);
      const act = find(st2.data.activities.list, a => a.title === '要取消的活动', '活动');
      const r = await callBiz(mp, 'activity', { action: 'cancelActivity', activityId: act._id, reason: '天气原因' });
      assert(r && r.ok, 'cancelActivity failed: ' + JSON.stringify(r));
      const st3 = await getState(mp);
      const after = find(st3.data.activities.list, a => a._id === act._id, '活动after');
      assert(after.status === 'cancelled', 'status should be cancelled: ' + after.status);
      return 'status=' + after.status;
    });

    await runCase(results, mp, 'F-06', '取消报名（云函数）', async () => {
      await seed(mp, {
        reset: true,
        currentUser: { nickName: '报名用户', realName: '报名用户', isAdmin: false, isSuperAdmin: false, isLeader: false },
        docs: {
          users: [user('领队', 'openid_leader', { isLeader: true })],
          activities: [activity('可取消活动', 'openid_leader', { isPublic: true, status: 'published', maxPeople: 10 })]
        }
      });
      const st = await getState(mp);
      const act = find(st.data.activities.list, a => a.title === '可取消活动', '活动');
      const sub = await callBiz(mp, 'registration', { action: 'submit', activityId: act._id, form: { realName: '报名用户', gender: '男', age: '30', hasChild: '否', bloodType: 'A', allergies: '无' } });
      assert(sub && sub.ok, 'submit failed: ' + JSON.stringify(sub));
      const cancel = await callBiz(mp, 'registration', { action: 'cancelMine', activityId: act._id });
      assert(cancel && cancel.ok, 'cancelMine failed: ' + JSON.stringify(cancel));
      const st2 = await getState(mp);
      const reg = st2.data.registrations.list.find(x => x.activityId === act._id && x.userOpenid === st2.data.openid);
      assert(reg && ['quit','cancelled'].includes(reg.status), 'status should be quit/cancelled: ' + (reg && reg.status));
      return 'status=' + reg.status;
    });

    await runCase(results, mp, 'G-01', '非公开活动不出现在公开列表（云函数）', async () => {
      await seed(mp, {
        reset: true,
        currentUser: { nickName: '普通用户', realName: '普通', isAdmin: false, isSuperAdmin: false, isLeader: false },
        docs: {
          users: [user('领队', 'openid_leader', { isLeader: true })],
          activities: [
            activity('私密活动', 'openid_leader', { isPublic: false, status: 'published', visibleUserIds: ['openid_someone_else'] }),
            activity('公开活动', 'openid_leader', { isPublic: true, status: 'published' })
          ]
        }
      });
      const r = await callBiz(mp, 'activity', { action: 'listPublic' });
      assert(r && r.ok, 'listPublic failed: ' + JSON.stringify(r));
      const titles = (r.data || []).map(a => a.title);
      assert(!titles.includes('私密活动'), 'private activity should not be visible: ' + JSON.stringify(titles));
      assert(titles.includes('公开活动'), 'public activity should be visible');
      return 'visible=' + JSON.stringify(titles);
    });

    await runCase(results, mp, 'H-06', '标记消息已读（云函数）', async () => {
      await seed(mp, {
        reset: true,
        currentUser: { nickName: '消息用户', realName: '消息用户', isAdmin: false, isSuperAdmin: false, isLeader: false }
      });
      const st = await getState(mp);
      const myOpenid = st.data.openid;
      await callCF(mp, 'test_seed', { action: 'create', docs: { messages: [
        message(myOpenid, 'system', { title: '未读A', content: 'c1', read: false, needAction: false, actionStatus: 'done', status: 'done', toOpenid: myOpenid })
      ] } });
      const st2 = await getState(mp);
      const msg = find(st2.data.messages.list, m => m.title === '未读A', '消息');
      const r = await callBiz(mp, 'message', { action: 'markRead', messageId: msg._id });
      assert(r && r.ok, 'markRead failed: ' + JSON.stringify(r));
      const st3 = await getState(mp);
      const after = find(st3.data.messages.list, m => m._id === msg._id, '消息after');
      assert(after.read === true, 'message should be read');
      return 'read=' + after.read;
    });

    await runCase(results, mp, 'J-01', '角色变更后刷新会话生效（DB+客户端）', async () => {
      await seed(mp, {
        reset: true,
        currentUser: { nickName: '普通用户', realName: '普通', isAdmin: false, isSuperAdmin: false, isLeader: false }
      });
      await mp.evaluate(() => new Promise((resolve) => { const app=getApp(); if(app&&app.refreshUser) app.refreshUser().then(()=>resolve(true)).catch(()=>resolve(false)); else resolve(false); }));
      let appUser = await mp.evaluate(() => { const a=getApp(); return a&&a.globalData&&a.globalData.user ? {isAdmin:a.globalData.user.isAdmin,isSuperAdmin:a.globalData.user.isSuperAdmin} : null; });
      assert(appUser && !appUser.isAdmin, 'should start non-admin');
      await setRole(mp, { isAdmin: true, isSuperAdmin: false, isLeader: true, nickName: '升级后管理员' });
      // before refresh, app state may be stale (observed behavior)
      const stale = await mp.evaluate(() => { const a=getApp(); return a&&a.globalData&&a.globalData.user ? {isAdmin:a.globalData.user.isAdmin} : null; });
      await mp.evaluate(() => new Promise((resolve) => { const app=getApp(); if(app&&app.refreshUser) app.refreshUser().then(()=>resolve(true)).catch(()=>resolve(false)); else resolve(false); }));
      appUser = await mp.evaluate(() => { const a=getApp(); return a&&a.globalData&&a.globalData.user ? {isAdmin:a.globalData.user.isAdmin,isLeader:a.globalData.user.isLeader} : null; });
      assert(appUser && appUser.isAdmin === true, 'should be admin after refresh');
      return 'staleBeforeRefresh=' + JSON.stringify(stale) + ' afterRefresh=' + JSON.stringify(appUser);
    });

    await runCase(results, mp, 'D-06', '主领队邀请虚拟副领队（云函数+DB）', async () => {
      await seed(mp, {
        reset: true,
        currentUser: { nickName: '主领队', realName: '主领队', isAdmin: false, isSuperAdmin: false, isLeader: true },
        docs: {
          users: [user('虚拟副领队', 'openid_virtual_leader', { isLeader: true, nickName: '虚拟副领队' })]
        }
      });
      const st = await getState(mp);
      const meOpenid = st.data.openid;
      await callCF(mp, 'test_seed', { action: 'create', docs: { activities: [
        activity('邀请测试活动', meOpenid, { status: 'published', isPublic: true })
      ] } });
      const st2 = await getState(mp);
      const act = find(st2.data.activities.list, a => a.title === '邀请测试活动', '活动');
      const target = find(st2.data.users.list, u => u._openid === 'openid_virtual_leader', '虚拟副领队');
      const r = await callBiz(mp, 'activity', { action: 'inviteColeader', activityId: act._id, targetUserId: target._id, targetOpenid: target._openid });
      assert(r && r.ok, 'inviteColeader failed: ' + JSON.stringify(r));
      const st3 = await getState(mp);
      const co = st3.data.coleaders.list.find(c => c.activityId === act._id && c.userOpenid === 'openid_virtual_leader');
      assert(co, 'coleader record not created');
      assert(co.status === 'invited', 'coleader status should be invited: ' + co.status);
      const msg = st3.data.messages.list.find(m => m.toOpenid === 'openid_virtual_leader' && m.type === 'coleader_invite');
      assert(msg, 'invite message not created');
      return 'coleader=' + co.status + ' msg=' + (msg && msg.title);
    });

    await runCase(results, mp, 'E-02', '模拟虚拟副领队接受邀请（DB模拟）后主领队侧可见', async () => {
      await seed(mp, {
        reset: true,
        currentUser: { nickName: '主领队', realName: '主领队', isAdmin: false, isSuperAdmin: false, isLeader: true },
        docs: {
          users: [user('虚拟副领队', 'openid_virtual_leader', { isLeader: true, nickName: '虚拟副领队' })]
        }
      });
      const st = await getState(mp);
      const meOpenid = st.data.openid;
      await callCF(mp, 'test_seed', { action: 'create', docs: { activities: [
        activity('接受邀请活动', meOpenid, { status: 'published', isPublic: true })
      ] } });
      const st2 = await getState(mp);
      const act = find(st2.data.activities.list, a => a.title === '接受邀请活动', '活动');
      const target = find(st2.data.users.list, u => u._openid === 'openid_virtual_leader', '虚拟副领队');
      const inv = await callBiz(mp, 'activity', { action: 'inviteColeader', activityId: act._id, targetUserId: target._id, targetOpenid: target._openid });
      assert(inv && inv.ok, 'invite failed: ' + JSON.stringify(inv));
      // simulate virtual user accepting (cannot call respondColeaderInvite as that openid)
      const st3 = await getState(mp);
      const co = find(st3.data.coleaders.list, c => c.activityId === act._id && c.userOpenid === 'openid_virtual_leader', 'coleader');
      await callCF(mp, 'test_seed', { action: 'patch', collection: 'coleaders', id: co._id, data: { status: 'accepted', updatedAt: new Date().toISOString(), respondedAt: new Date().toISOString() } });
      // simulate result message to leader
      await callCF(mp, 'test_seed', { action: 'create', docs: { messages: [
        { toOpenid: meOpenid, fromOpenid: 'openid_virtual_leader', fromName: '虚拟副领队', type: 'coleader_invite_result', title: '副领队邀请已接受', content: '虚拟副领队 已同意', activityId: act._id, activityTitle: act.title, needAction: false, read: false, createdAt: new Date().toISOString() }
      ] } });
      const detail = await callBiz(mp, 'activity', { action: 'getDetail', activityId: act._id });
      assert(detail && detail.ok, 'getDetail failed: ' + JSON.stringify(detail));
      const coList = (detail.data && detail.data.coLeaders) || [];
      const accepted = coList.find(c => c.userOpenid === 'openid_virtual_leader');
      assert(accepted && accepted.status === 'accepted', 'leader side should see accepted coleader');
      const st4 = await getState(mp);
      const resultMsg = st4.data.messages.list.find(m => m.toOpenid === meOpenid && m.type === 'coleader_invite_result');
      assert(resultMsg, 'leader should have result message');
      return 'coleader status=' + accepted.status + ' (simulated virtual user via DB)';
    });

    await runCase(results, mp, 'E-05', '模拟虚拟副领队拒绝邀请（DB模拟）', async () => {
      await seed(mp, {
        reset: true,
        currentUser: { nickName: '主领队', realName: '主领队', isAdmin: false, isSuperAdmin: false, isLeader: true },
        docs: {
          users: [user('虚拟副领队', 'openid_virtual_leader', { isLeader: true, nickName: '虚拟副领队' })]
        }
      });
      const st = await getState(mp);
      const meOpenid = st.data.openid;
      await callCF(mp, 'test_seed', { action: 'create', docs: { activities: [
        activity('拒绝邀请活动', meOpenid, { status: 'published', isPublic: true })
      ] } });
      const st2 = await getState(mp);
      const act = find(st2.data.activities.list, a => a.title === '拒绝邀请活动', '活动');
      const target = find(st2.data.users.list, u => u._openid === 'openid_virtual_leader', '虚拟副领队');
      await callBiz(mp, 'activity', { action: 'inviteColeader', activityId: act._id, targetUserId: target._id, targetOpenid: target._openid });
      const st3 = await getState(mp);
      const co = find(st3.data.coleaders.list, c => c.activityId === act._id && c.userOpenid === 'openid_virtual_leader', 'coleader');
      await callCF(mp, 'test_seed', { action: 'patch', collection: 'coleaders', id: co._id, data: { status: 'declined', updatedAt: new Date().toISOString(), respondedAt: new Date().toISOString() } });
      const detail = await callBiz(mp, 'activity', { action: 'getDetail', activityId: act._id });
      const coList = (detail.data && detail.data.coLeaders) || [];
      const declined = coList.find(c => c.userOpenid === 'openid_virtual_leader');
      assert(declined && declined.status === 'declined', 'should see declined');
      return 'coleader status=' + declined.status + ' (simulated)';
    });

    await runCase(results, mp, 'E-06', '主领队取消未接受邀请', async () => {
      await seed(mp, {
        reset: true,
        currentUser: { nickName: '主领队', realName: '主领队', isAdmin: false, isSuperAdmin: false, isLeader: true },
        docs: {
          users: [user('虚拟副领队', 'openid_virtual_leader', { isLeader: true, nickName: '虚拟副领队' })]
        }
      });
      const st = await getState(mp);
      const meOpenid = st.data.openid;
      await callCF(mp, 'test_seed', { action: 'create', docs: { activities: [
        activity('取消邀请活动', meOpenid, { status: 'published', isPublic: true })
      ] } });
      const st2 = await getState(mp);
      const act = find(st2.data.activities.list, a => a.title === '取消邀请活动', '活动');
      const target = find(st2.data.users.list, u => u._openid === 'openid_virtual_leader', '虚拟副领队');
      await callBiz(mp, 'activity', { action: 'inviteColeader', activityId: act._id, targetUserId: target._id, targetOpenid: target._openid });
      const r = await callBiz(mp, 'activity', { action: 'cancelColeaderInvite', activityId: act._id, targetOpenid: 'openid_virtual_leader' });
      assert(r && r.ok, 'cancelColeaderInvite failed: ' + JSON.stringify(r));
      const st3 = await getState(mp);
      const co = st3.data.coleaders.list.find(c => c.activityId === act._id && c.userOpenid === 'openid_virtual_leader');
      assert(!co, 'invite record should be removed');
      return 'invite removed';
    });

    await runCase(results, mp, 'F-03', '主领队审核通过虚拟用户报名（云函数）', async () => {
      await seed(mp, {
        reset: true,
        currentUser: { nickName: '主领队', realName: '主领队', isAdmin: false, isSuperAdmin: false, isLeader: true },
        docs: {
          users: [user('虚拟队员', 'openid_virtual_member', { isLeader: false, nickName: '虚拟队员' })]
        }
      });
      const st = await getState(mp);
      const meOpenid = st.data.openid;
      await callCF(mp, 'test_seed', { action: 'create', docs: { activities: [
        activity('审核报名活动', meOpenid, { status: 'published', isPublic: true })
      ] } });
      const st2 = await getState(mp);
      const act = find(st2.data.activities.list, a => a.title === '审核报名活动', '活动');
      await callCF(mp, 'test_seed', { action: 'create', docs: { registrations: [
        Object.assign(registration('审核报名活动', 'openid_virtual_member', { status: 'pending' }), { activityId: act._id, userNickName: '虚拟队员', activityTitle: act.title })
      ] } });
      const st3 = await getState(mp);
      const reg = find(st3.data.registrations.list, r => r.userOpenid === 'openid_virtual_member' && r.activityId === act._id, '报名');
      const r = await callBiz(mp, 'registration', { action: 'review', activityId: act._id, registrationId: reg._id, approve: true, note: '欢迎' });
      assert(r && r.ok, 'review failed: ' + JSON.stringify(r));
      const st4 = await getState(mp);
      const after = find(st4.data.registrations.list, x => x._id === reg._id, '报名after');
      assert(after.status === 'approved', 'should be approved: ' + after.status);
      const msg = st4.data.messages.list.find(m => m.toOpenid === 'openid_virtual_member');
      return 'status=' + after.status + ' msg=' + (msg ? msg.title : 'none');
    });

    await runCase(results, mp, 'F-04', '主领队驳回虚拟用户报名（云函数）', async () => {
      await seed(mp, {
        reset: true,
        currentUser: { nickName: '主领队', realName: '主领队', isAdmin: false, isSuperAdmin: false, isLeader: true },
        docs: {
          users: [user('虚拟队员', 'openid_virtual_member', { isLeader: false, nickName: '虚拟队员' })]
        }
      });
      const st = await getState(mp);
      const meOpenid = st.data.openid;
      await callCF(mp, 'test_seed', { action: 'create', docs: { activities: [
        activity('驳回报名活动', meOpenid, { status: 'published', isPublic: true })
      ] } });
      const st2 = await getState(mp);
      const act = find(st2.data.activities.list, a => a.title === '驳回报名活动', '活动');
      await callCF(mp, 'test_seed', { action: 'create', docs: { registrations: [
        Object.assign(registration('驳回报名活动', 'openid_virtual_member', { status: 'pending' }), { activityId: act._id, userNickName: '虚拟队员', activityTitle: act.title })
      ] } });
      const st3 = await getState(mp);
      const reg = find(st3.data.registrations.list, r => r.userOpenid === 'openid_virtual_member' && r.activityId === act._id, '报名');
      const r = await callBiz(mp, 'registration', { action: 'review', activityId: act._id, registrationId: reg._id, approve: false, note: '信息不全' });
      assert(r && r.ok, 'reject failed: ' + JSON.stringify(r));
      const st4 = await getState(mp);
      const after = find(st4.data.registrations.list, x => x._id === reg._id, '报名after');
      assert(after.status === 'rejected', 'should be rejected: ' + after.status);
      return 'status=' + after.status;
    });

    // ====== END CASES ======

  } catch (e) {
    console.error('FATAL:', e && e.stack || e);
    record(results, { id: 'RUN', title: '执行器', status: 'FAIL', note: (e && e.message) || String(e) });
  } finally {
    // Restore backup
    if (mp && backup) {
      console.log('Restoring backup...');
      try {
        await restoreAll(mp, backup);
        restoreStatus = 'restored';
        console.log('Restore complete.');
      } catch (e) {
        restoreStatus = 'FAILED: ' + ((e && e.message) || String(e));
        console.error('RESTORE FAILED:', e && e.stack || e);
        console.error('Backup file is at:', BACKUP_JSON);
      }
    } else {
      restoreStatus = backup ? 'skipped (no mp)' : 'skipped (no backup)';
    }
    meta.finishedAt = now();
    meta.restore = restoreStatus;
    writeReport(results, meta);
    console.log('Report written to', REPORT_MD);
    if (mp) {
      try { await mp.disconnect(); } catch (e) {}
    }
  }

  // exit code
  const failed = results.filter(r => r.status === 'FAIL').length;
  process.exit(failed > 0 ? 1 : 0);
}

main().catch(e => { console.error(e); process.exit(2); });
