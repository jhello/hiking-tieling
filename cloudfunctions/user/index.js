const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

exports.main = async (event, context) => {
  const { OPENID } = cloud.getWXContext();
  const action = event.action;
  const users = db.collection('users');

  const meRes = await users.where({ _openid: OPENID }).limit(1).get();
  let me = meRes.data[0] || null;

  if (action === 'getMe') {
    return { ok: true, data: me ? sanitize(me) : null };
  }

  if (action === 'loginUpdate') {
    // Called after wx.getUserProfile to store nickName/avatarUrl
    const { nickName, avatarUrl } = event.profile || {};
    const now = db.serverDate();
    if (!me) {
      // should not happen because bootstrap creates; handle anyway
      const doc = {
        _openid: OPENID,
        nickName: nickName || '',
        avatarUrl: avatarUrl || '',
        realName: '', gender: '', age: null, hasChild: '', bloodType: '', allergies: '',
        isAdmin: false, isSuperAdmin: false, isLeader: false,
        createdAt: now, updatedAt: now
      };
      const addRes = await users.add({ data: doc });
      me = { _id: addRes._id, ...doc };
    } else {
      const patch = { updatedAt: now };
      if (nickName !== undefined) patch.nickName = nickName;
      if (avatarUrl !== undefined) patch.avatarUrl = avatarUrl;
      await users.doc(me._id).update({ data: patch });
      me = { ...me, ...patch };
    }
    const fresh = await users.doc(me._id).get();
    return { ok: true, data: sanitize(fresh.data) };
  }

  if (action === 'updateProfile') {
    if (!me) return { ok: false, msg: '未登录' };
    const allowed = ['realName', 'gender', 'age', 'hasChild', 'bloodType', 'allergies', 'nickName', 'avatarUrl'];
    const patch = { updatedAt: db.serverDate() };
    for (const k of allowed) {
      if (event[k] !== undefined) patch[k] = event[k];
    }
    await users.doc(me._id).update({ data: patch });
    const fresh = await users.doc(me._id).get();
    return { ok: true, data: sanitize(fresh.data) };
  }

  if (action === 'getById') {
    // Admin only
    if (!me || !me.isAdmin) return { ok: false, msg: '无权限' };
    const { userId } = event;
    if (!userId) return { ok: false, msg: '缺少userId' };
    const r = await users.doc(userId).get().catch(() => null);
    return { ok: true, data: r && r.data ? sanitize(r.data) : null };
  }

  if (action === 'listAll') {
    // Admin only
    if (!me || !me.isAdmin) return { ok: false, msg: '无权限' };
    const { skip = 0, limit = 50, keyword = '' } = event;
    let query = users;
    if (keyword) {
      // simple prefix/contains search by nickName or realName
      const _ = db.command;
      query = users.where(_.or([
        { nickName: db.RegExp({ regexp: escapeRegExp(keyword), options: 'i' }) },
        { realName: db.RegExp({ regexp: escapeRegExp(keyword), options: 'i' }) }
      ]));
    }
    const countRes = await query.count();
    const listRes = await query.orderBy('createdAt', 'desc').skip(skip).limit(Math.min(limit, 100)).get();
    return { ok: true, data: { total: countRes.total, list: listRes.data.map(sanitize) } };
  }

  if (action === 'listLeaders') {
    // Admin or anyone (for inviting) - return leaders
    const listRes = await users.where({ isLeader: true }).orderBy('createdAt', 'desc').limit(200).get();
    return { ok: true, data: listRes.data.map(sanitizePublic) };
  }

  return { ok: false, msg: 'unknown action' };
};

function sanitize(u) {
  if (!u) return null;
  return {
    _id: u._id,
    _openid: u._openid,
    nickName: u.nickName || '',
    avatarUrl: u.avatarUrl || '',
    realName: u.realName || '',
    gender: u.gender || '',
    age: u.age || '',
    hasChild: u.hasChild || '',
    bloodType: u.bloodType || '',
    allergies: u.allergies || '',
    isAdmin: !!u.isAdmin,
    isSuperAdmin: !!u.isSuperAdmin,
    isLeader: !!u.isLeader,
    createdAt: u.createdAt || null
  };
}
function sanitizePublic(u) {
  if (!u) return null;
  return {
    _id: u._id,
    _openid: u._openid,
    nickName: u.nickName || '',
    avatarUrl: u.avatarUrl || '',
    isLeader: !!u.isLeader
  };
}
function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
