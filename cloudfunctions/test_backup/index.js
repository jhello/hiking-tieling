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

async function exportCollection(name, skip = 0, limit = PAGE_SIZE) {
  const safeLimit = Math.min(Math.max(Number(limit) || PAGE_SIZE, 1), PAGE_SIZE);
  const safeSkip = Math.max(Number(skip) || 0, 0);
  const r = await db.collection(name).skip(safeSkip).limit(safeLimit).get();
  const list = r.data || [];
  const countRes = await db.collection(name).count();
  return { list, total: countRes.total, skip: safeSkip, limit: safeLimit, hasMore: safeSkip + list.length < countRes.total };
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
      // Paged export to avoid function response size limits.
      // Pass collection + skip + limit for one page, or omit collection to get counts only.
      if (event.collection) {
        if (!COLLECTIONS.includes(event.collection)) return { ok: false, msg: 'bad collection' };
        const page = await exportCollection(event.collection, event.skip, event.limit);
        return { ok: true, data: page, exportedAt: new Date().toISOString() };
      }
      const counts = {};
      for (const name of COLLECTIONS) counts[name] = (await db.collection(name).count()).total;
      return { ok: true, data: { counts, collections: COLLECTIONS }, exportedAt: new Date().toISOString() };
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
