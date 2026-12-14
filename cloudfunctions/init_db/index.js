const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

const COLLECTIONS = [
  'users',
  'activities',
  'registrations',
  'coleaders',
  'messages'
];

exports.main = async (event, context) => {
  const results = [];

  for (const name of COLLECTIONS) {
    try {
      await db.createCollection(name);
      results.push({ name, ok: true, msg: 'created' });
    } catch (err) {
      const msg = (err && (err.message || err.errMsg || String(err))) || 'error';
      // Already exists is fine for idempotent init.
      if (/already exists|exists/i.test(msg)) {
        results.push({ name, ok: true, msg: 'already exists' });
      } else {
        results.push({ name, ok: false, msg });
      }
    }
  }

  const ok = results.every(r => r.ok);
  return { ok, results };
};
