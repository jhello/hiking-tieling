const cloud = require('wx-server-sdk');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();
const _ = db.command;

const COLLECTIONS = ['users', 'activities', 'registrations', 'coleaders', 'messages'];
const PAGE_SIZE = 100;

function guard() {
  // Test-only backup/restore backdoor. Never deploy to a production cloud environment.
  if (process.env.ALLOW_TEST_SEED !== 'true') {
    return { ok: false, msg: 'test_backup is disabled (set ALLOW_TEST_SEED=true in test env only)' };
  }
}

async function exportCollection(name) {
  const all = [];
  let skip = 0;
  let hasMore = true;
  while (hasMore) {
    const r = await db.collection(name).skip(skip).limit(PAGE_SIZE).get();
    const list = r.data || [];
    all.push(...list);
    if (list.length < PAGE_SIZE) hasMore = false;
    else skip += PAGE_SIZE;
  }
  return all;
}

async function clearCollection(name) {
  const collection = db.collection(name);
  let removedTotal = 0;
  for (let i = 0; i < 100; i++) {
    const r = await collection.where({ _id: _.exists(true) }).limit(PAGE_SIZE).remove();
    const removed = (r && r.stats && r.stats.removed) || 0;
    removedTotal += removed;
    if (!removed) break;
  }
  return removedTotal;
}

exports.main = async (event = {}) => {
  const denied = guard();
  if (denied) return denied;

  const action = event.action || 'export';
  try {
    if (action === 'export') {
      const data = {};
      for (const name of COLLECTIONS) data[name] = await exportCollection(name);
      return { ok: true, data, exportedAt: new Date().toISOString() };
    }

    if (action === 'restore') {
      const snapshot = event.snapshot;
      if (!snapshot || typeof snapshot !== 'object') {
        return { ok: false, msg: 'snapshot required' };
      }
      const result = {};
      for (const name of COLLECTIONS) {
        const list = snapshot[name] || [];
        if (!Array.isArray(list)) continue;
        const cleared = await clearCollection(name);
        let inserted = 0;
        for (const doc of list) {
          const copy = Object.assign({}, doc);
          delete copy._id;
          await db.collection(name).add({ data: copy });
          inserted++;
        }
        result[name] = { cleared, inserted };
      }
      return { ok: true, data: result, restoredAt: new Date().toISOString() };
    }

    return { ok: false, msg: 'unknown action: ' + action };
  } catch (err) {
    console.error('test_backup error', action, err);
    return { ok: false, msg: (err && err.message) || String(err) };
  }
};
