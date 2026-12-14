const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();
const _ = db.command;

exports.main = async (event, context) => {
  const { OPENID } = cloud.getWXContext();
  const action = event.action;
  const users = db.collection('users');

  const meRes = await users.where({ _openid: OPENID }).limit(1).get();
  const me = meRes.data[0];
  if (!me) return { ok: false, msg: '未登录' };

  // --- Super admin actions ---
  if (action === 'listAdmins') {
    if (!me.isSuperAdmin) return { ok: false, msg: '无权限' };
    const r = await users.where({ isAdmin: true }).orderBy('createdAt', 'desc').limit(200).get();
    return { ok: true, data: r.data.map(safeUser) };
  }

  if (action === 'appointAdmin') {
    if (!me.isSuperAdmin) return { ok: false, msg: '无权限' };
    const { userId } = event;
    if (!userId) return { ok: false, msg: '缺少userId' };
    const target = await getUser(userId);
    if (!target) return { ok: false, msg: '用户不存在' };
    await users.doc(userId).update({ data: { isAdmin: true, updatedAt: db.serverDate() } });
    return { ok: true };
  }

  if (action === 'removeAdmin') {
    if (!me.isSuperAdmin) return { ok: false, msg: '无权限' };
    const { userId } = event;
    if (!userId) return { ok: false, msg: '缺少userId' };
    const target = await getUser(userId);
    if (!target) return { ok: false, msg: '用户不存在' };
    if (target.isSuperAdmin) return { ok: false, msg: '不可罢免超级管理员' };
    if (target._openid === OPENID) return { ok: false, msg: '不可罢免自己' };
    await users.doc(userId).update({ data: { isAdmin: false, updatedAt: db.serverDate() } });
    return { ok: true };
  }

  // --- Admin actions: leader management ---
  if (action === 'listLeaders') {
    if (!me.isAdmin) return { ok: false, msg: '无权限' };
    const r = await users.where({ isLeader: true }).orderBy('createdAt', 'desc').limit(200).get();
    return { ok: true, data: r.data.map(safeUser) };
  }

  if (action === 'appointLeader') {
    if (!me.isAdmin) return { ok: false, msg: '无权限' };
    const { userId } = event;
    if (!userId) return { ok: false, msg: '缺少userId' };
    const target = await getUser(userId);
    if (!target) return { ok: false, msg: '用户不存在' };
    await users.doc(userId).update({ data: { isLeader: true, updatedAt: db.serverDate() } });
    return { ok: true };
  }

  if (action === 'removeLeader') {
    if (!me.isAdmin) return { ok: false, msg: '无权限' };
    const { userId } = event;
    if (!userId) return { ok: false, msg: '缺少userId' };
    const target = await getUser(userId);
    if (!target) return { ok: false, msg: '用户不存在' };
    await users.doc(userId).update({ data: { isLeader: false, updatedAt: db.serverDate() } });
    return { ok: true };
  }

  // --- Admin: search users for appointing ---
  if (action === 'searchUsers') {
    if (!me.isAdmin) return { ok: false, msg: '无权限' };
    const { keyword = '' } = event;
    if (!keyword.trim()) return { ok: true, data: [] };
    const reg = db.RegExp({ regexp: escapeRegExp(keyword.trim()), options: 'i' });
    const r = await users.where(_.or([
      { nickName: reg },
      { realName: reg }
    ])).limit(30).get();
    return { ok: true, data: r.data.map(safeUser) };
  }

  // --- Admin: activity review ---
  if (action === 'listPendingActivities') {
    if (!me.isAdmin) return { ok: false, msg: '无权限' };
    const r = await db.collection('activities')
      .where({ status: 'pending_review' })
      .orderBy('createdAt', 'desc').limit(100).get();
    return { ok: true, data: r.data };
  }

  if (action === 'reviewActivity') {
    if (!me.isAdmin) return { ok: false, msg: '无权限' };
    const { activityId, approve, reason } = event;
    if (!activityId) return { ok: false, msg: '缺少activityId' };
    const actRes = await db.collection('activities').doc(activityId).get().catch(() => null);
    if (!actRes || !actRes.data) return { ok: false, msg: '活动不存在' };
    const act = actRes.data;
    if (act.status !== 'pending_review') return { ok: false, msg: '活动不在待审核状态' };
    const newStatus = approve ? 'published' : 'rejected';
    await db.collection('activities').doc(activityId).update({
      data: {
        status: newStatus,
        reviewedBy: OPENID,
        reviewedAt: db.serverDate(),
        rejectReason: approve ? '' : (reason || ''),
        updatedAt: db.serverDate()
      }
    });
    // notify leader
    await db.collection('messages').add({
      data: {
        toOpenid: act.creatorOpenid,
        fromOpenid: OPENID,
        type: 'activity_result',
        title: approve ? '活动发布已通过' : '活动发布被驳回',
        content: approve ? `你申请发布的活动「${act.title}」已通过审核。` : `你申请发布的活动「${act.title}」被驳回。${reason ? '原因：' + reason : ''}`,
        activityId: activityId,
        activityTitle: act.title || '',
        needAction: false,
        status: 'done',
        read: false,
        createdAt: db.serverDate()
      }
    });
    return { ok: true };
  }

  // --- Admin: list all activities ---
  if (action === 'listAllActivities') {
    if (!me.isAdmin) return { ok: false, msg: '无权限' };
    const { skip = 0, limit = 50 } = event;
    const countRes = await db.collection('activities').count();
    const r = await db.collection('activities').orderBy('createdAt', 'desc').skip(skip).limit(Math.min(limit, 100)).get();
    return { ok: true, data: { total: countRes.total, list: r.data } };
  }

  // --- Admin: list users with stats (simple) ---
  if (action === 'listUsers') {
    if (!me.isAdmin) return { ok: false, msg: '无权限' };
    const { skip = 0, limit = 50, keyword = '' } = event;
    let query = users;
    if (keyword && keyword.trim()) {
      const reg = db.RegExp({ regexp: escapeRegExp(keyword.trim()), options: 'i' });
      query = users.where(_.or([{ nickName: reg }, { realName: reg }]));
    }
    const countRes = await query.count();
    const r = await query.orderBy('createdAt', 'desc').skip(skip).limit(Math.min(limit, 100)).get();
    return { ok: true, data: { total: countRes.total, list: r.data.map(safeUser) } };
  }

  // --- Admin: view activity registrations ---
  if (action === 'listActivityRegistrations') {
    if (!me.isAdmin) return { ok: false, msg: '无权限' };
    const { activityId } = event;
    if (!activityId) return { ok: false, msg: '缺少activityId' };
    const r = await db.collection('registrations').where({ activityId }).orderBy('createdAt', 'desc').limit(500).get();
    return { ok: true, data: r.data };
  }

  return { ok: false, msg: 'unknown action' };
};

async function getUser(id) {
  const r = await db.collection('users').doc(id).get().catch(() => null);
  return r && r.data ? r.data : null;
}
function safeUser(u) {
  return {
    _id: u._id,
    _openid: u._openid,
    nickName: u.nickName || '',
    avatarUrl: u.avatarUrl || '',
    realName: u.realName || '',
    isAdmin: !!u.isAdmin,
    isSuperAdmin: !!u.isSuperAdmin,
    isLeader: !!u.isLeader,
    createdAt: u.createdAt || null
  };
}
function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
