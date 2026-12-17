// Default cloud environment. Override it for local testing by creating
// miniprogram/utils/cloud-env.local.js (gitignored) with `{ env: 'your-test-env-id' }`.
const DEFAULT_ENV = 'immense-bat-d4goieg2v82e991a0';

let env = DEFAULT_ENV;
try {
  const local = require('./cloud-env.local.js');
  if (local && typeof local.env === 'string' && local.env.trim()) {
    env = local.env.trim();
  }
} catch (e) {
  // Local override is optional.
}

module.exports = { env };
