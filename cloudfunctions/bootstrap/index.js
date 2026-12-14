const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

// IMPORTANT: Put the default super admin's openid here after first login,
// OR set environment variable SUPER_ADMIN_OPENIDS (comma-separated) in cloud function config.
// You can find your openid in the cloud function logs after first login.
const DEFAULT_SUPER_ADMIN_OPENIDS = [
  // 'oXXXX-your-openid-here'
];

exports.main = async (event, context) => {
  const wxContext = cloud.getWXContext();
  const openid = wxContext.OPENID;
  if (!openid) {
    return { ok: false, msg: 'no openid' };
  }

  const envSupers = (process.env.SUPER_ADMIN_OPENIDS || '')
    .split(',').map(s => s.trim()).filter(Boolean);
  const superOpenids = new Set([...DEFAULT_SUPER_ADMIN_OPENIDS, ...envSupers]);

  const users = db.collection('users');
  let userDoc = null;
  const existing = await users.where({ _openid: openid }).limit(1).get();
  const now = db.serverDate();

  if (existing.data && existing.data.length > 0) {
    userDoc = existing.data[0];
    // Ensure configured super admins are flagged
    if (superOpenids.has(openid) && (!userDoc.isSuperAdmin || !userDoc.isAdmin)) {
      await users.doc(userDoc._id).update({ data: { isSuperAdmin: true, isAdmin: true, updatedAt: now } });
      userDoc.isSuperAdmin = true;
      userDoc.isAdmin = true;
    }
  } else {
    // First-time user: create record.
    // If no super admin exists at all, make the first user super admin (bootstrap convenience).
    const superCountRes = await users.where({ isSuperAdmin: true }).count();
    const makeSuper = superOpenids.has(openid) || (superCountRes.total === 0);
    const newUser = {
      _openid: openid,
      nickName: '',
      avatarUrl: '',
      realName: '',
      gender: '',
      age: null,
      hasChild: '',
      bloodType: '',
      allergies: '',
      isAdmin: makeSuper,
      isSuperAdmin: makeSuper,
      isLeader: false,
      createdAt: now,
      updatedAt: now
    };
    const addRes = await users.add({ data: newUser });
    userDoc = { _id: addRes._id, ...newUser, createdAt: new Date(), updatedAt: new Date() };
  }

  // Sanitize: don't leak internal fields unnecessarily
  return {
    ok: true,
    data: {
      openid,
      user: sanitizeUser(userDoc)
    }
  };
};

function sanitizeUser(u) {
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
