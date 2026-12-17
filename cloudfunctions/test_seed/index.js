const cloud = require('wx-server-sdk');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();
const _ = db.command;

const COLLECTIONS = ['users', 'activities', 'registrations', 'coleaders', 'messages'];
const MAX_DELETE_ROUNDS = 30;
const MAX_STATE_DOCS = 500;

function defaultUser(openid) {
  return {
    _openid: openid,
    nickName: '测试用户',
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
    createdAt: new Date(),
    updatedAt: new Date()
  };
}

function guard() {
  // This cloud function is a test-only backdoor. It must never be deployed to production.
  if (process.env.ALLOW_TEST_SEED !== 'true') {
    return { ok: false, msg: 'test_seed is disabled (set ALLOW_TEST_SEED=true in test env only)' };
  }
}

async function clearCollection(name) {
  if (!COLLECTIONS.includes(name)) throw new Error('不允许清理集合: ' + name);
  const collection = db.collection(name);
  let removedTotal = 0;
  for (let i = 0; i < MAX_DELETE_ROUNDS; i++) {
    const r = await collection.where({ _id: _.exists(true) }).limit(100).remove();
    const removed = (r && r.stats && r.stats.removed) || 0;
    removedTotal += removed;
    if (!removed) break;
  }
  return removedTotal;
}

async function upsertMe(openid, patch) {
  const users = db.collection('users');
  const found = await users.where({ _openid: openid }).limit(1).get();
  const base = defaultUser(openid);
  const data = Object.assign({}, base, patch, {
    _openid: openid,
    updatedAt: new Date()
  });
  delete data._id;
  if (found.data && found.data.length) {
    await users.doc(found.data[0]._id).update({ data });
    return { _id: found.data[0]._id, created: false };
  }
  const _id = data._id || undefined;
  const addRes = await users.add({ data: _id ? Object.assign({ _id }, data) : data });
  return { _id: addRes._id, created: true };
}

async function insertDocs(docs) {
  const result = {};
  for (const name of COLLECTIONS) {
    const list = (docs && docs[name]) || [];
    if (!Array.isArray(list) || list.length === 0) continue;
    const inserted = [];
    for (const doc of list) {
      const res = await db.collection(name).add({ data: doc });
      inserted.push({ givenId: doc._id || null, _id: res._id });
    }
    result[name] = inserted;
  }
  return result;
}

async function dumpCollection(name) {
  const r = await db.collection(name).limit(MAX_STATE_DOCS).get();
  return { total: (await db.collection(name).count()).total, list: r.data || [] };
}

exports.main = async (event = {}) => {
  const denied = guard();
  if (denied) return denied;

  const wxContext = cloud.getWXContext();
  const openid = wxContext.OPENID;
  if (!openid) return { ok: false, msg: 'no openid' };

  const action = event.action || 'ping';

  try {
    if (action === 'ping') {
      return { ok: true, data: { openid, time: new Date().toISOString() } };
    }

    if (action === 'clear') {
      const names = event.collections || COLLECTIONS;
      if (!Array.isArray(names)) return { ok: false, msg: 'collections must be an array' };
      const result = {};
      for (const name of names) result[name] = await clearCollection(name);
      return { ok: true, data: result };
    }

    if (action === 'ensureMe') {
      const r = await upsertMe(openid, event.patch || {});
      return { ok: true, data: Object.assign({ openid }, r) };
    }

    if (action === 'setRole') {
      const patch = {};
      for (const key of ['nickName', 'avatarUrl', 'realName', 'isAdmin', 'isSuperAdmin', 'isLeader']) {
        if (event[key] !== undefined) patch[key] = event[key];
      }
      const r = await upsertMe(openid, patch);
      return { ok: true, data: Object.assign({ openid }, r) };
    }

    if (action === 'seed') {
      if (event.reset !== false) {
        for (const name of COLLECTIONS) await clearCollection(name);
      }
      await upsertMe(openid, event.currentUser || {});
      const inserted = await insertDocs(event.docs || {});
      return { ok: true, data: { openid, inserted } };
    }

    if (action === 'create') {
      return { ok: true, data: await insertDocs(event.docs || {}) };
    }

    if (action === 'patch') {
      const { collection, id, data } = event;
      if (!COLLECTIONS.includes(collection) || !id || !data) {
        return { ok: false, msg: 'collection/id/data required' };
      }
      await db.collection(collection).doc(id).update({ data });
      return { ok: true };
    }

    if (action === 'remove') {
      const { collection, id } = event;
      if (!COLLECTIONS.includes(collection) || !id) return { ok: false, msg: 'collection/id required' };
      await db.collection(collection).doc(id).remove();
      return { ok: true };
    }

    if (action === 'state') {
      const data = {};
      for (const name of COLLECTIONS) data[name] = await dumpCollection(name);
      const me = data.users.list.find(u => u._openid === openid) || null;
      return { ok: true, data: Object.assign({ openid, me }, data) };
    }

    return { ok: false, msg: 'unknown action: ' + action };
  } catch (err) {
    console.error('test_seed error', action, err);
    return { ok: false, msg: (err && err.message) || String(err) };
  }
};
