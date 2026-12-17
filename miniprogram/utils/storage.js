/**
 * PG (pgstore) storage upload helper for WeChat mini program.
 * This env is PG-mode (pgdoc active). wx.cloud.uploadFile (legacy COS) is NOT compatible.
 * Uses CloudBase PG Storage HTTP API with the publishable (anon) key.
 */
const { env: cloudEnvId } = require('./cloud-env.js');

// Publishable (anon) key for this env - safe to ship in client (by design).
const PUBLISHABLE_KEY = 'eyJhbGciOiJSUzI1NiIsImtpZCI6IjU2OWE2YTljLWQ1NzUtNDgzNy04MjE4LWVlZTdkMTQ2ZTFmMSJ9.eyJpc3MiOiJodHRwczovL2ltbWVuc2UtYmF0LWQ0Z29pZWcydjgyZTk5MWEwLmFwLXNoYW5naGFpLnRjYi1hcGkudGVuY2VudGNsb3VkYXBpLmNvbSIsInN1YiI6ImFub24iLCJhdWQiOiJpbW1lbnNlLWJhdC1kNGdvaWVnMnY4MmU5OTFhMCIsImV4cCI6NDEwMTE5MDkyMCwiaWF0IjoxNzk3NTA3NzIwLCJub25jZSI6Im9zSUk5ZWJLU0JTQlpYVXBmbWVYZUEiLCJhdF9oYXNoIjoib3NJSTllYktTQlNCWlhVcGZtZVhlQSIsIm5hbWUiOiJBbm9ueW1vdXMiLCJzY29wZSI6ImFub255bW91cyIsInByb2plY3RfaWQiOiJpbW1lbnNlLWJhdC1kNGdvaWVnMnY4MmU5OTFhMCIsIm1ldGEiOnsicGxhdGZvcm0iOiJQdWJsaXNoYWJsZUtleSJ9LCJyb2xlIjoiYW5vbiIsImlzX2Fub255bW91cyI6dHJ1ZSwiYXBwX21ldGFkYXRhIjp7InByb3ZpZGVyIjoiYW5vbnltb3VzIiwicHJvdmlkZXJzIjpbImFub255bW91cyJdfSwidXNlcl9tZXRhZGF0YSI6eyJuYW1lIjoiQW5vbnltb3VzIn0sInVzZXJfdHlwZSI6IiIsImNsaWVudF90eXBlIjoiY2xpZW50X3VzZXIiLCJpc19zeXN0ZW1fYWRtaW4iOmZhbHNlfQ.NbC8-H1ctQnS_nJsxsSmxgVLqG8Pmgo0UNB_Iu9jtqQU_MnNFCNhin2oFCnGW4K4dW0vj3KZfh6H6w5LWTXpmDQt6ErdZfCDi7dybEi9WSJTzBepXr2xGUgv6WvpXuR1wkVshRCfVBf1e_OS7I-41Ocy_R9uX2ZHU0GcwWvErx_1jgBeYH_lbzmR6hU5NWrQSC9-r1nI1SPEj2pkG99fZ_eOWrY8kxn3BAk_UEOx-prdC8QSOdXLtMT3QxmNJ_9zW4Zbu_0fJNV9l1SsaReAPspxwGidKD093j--GWCx9IIQjoy9EHrb4FgjvTr9tlqN-a-PzpAWe6lV-yqMH9CkNg';
const DEFAULT_BUCKET = 'default';

function getBaseUrl() {
  return `https://${cloudEnvId}.api.tcloudbasegateway.com`;
}

function readFile(filePath) {
  return new Promise((resolve, reject) => {
    const fs = wx.getFileSystemManager();
    fs.readFile({
      filePath,
      success: (res) => resolve(res.data),
      fail: reject
    });
  });
}

function guessContentType(filePath) {
  const p = (filePath || '').toLowerCase();
  if (p.endsWith('.png')) return 'image/png';
  if (p.endsWith('.jpg') || p.endsWith('.jpeg')) return 'image/jpeg';
  if (p.endsWith('.gif')) return 'image/gif';
  if (p.endsWith('.webp')) return 'image/webp';
  return 'application/octet-stream';
}

function encodeObjectName(name) {
  // Encode each segment but keep '/' as path separator
  return String(name).split('/').map(s => encodeURIComponent(s)).join('/');
}

async function uploadToPgStorage(filePath, objectName, options = {}) {
  const bucket = options.bucket || DEFAULT_BUCKET;
  const contentType = options.contentType || guessContentType(filePath);
  const data = await readFile(filePath);
  const base = getBaseUrl();
  const url = `${base}/v1/storages/object/${encodeURIComponent(bucket)}/${encodeObjectName(objectName)}`;

  const doRequest = (method) => new Promise((resolve, reject) => {
    wx.request({
      url,
      method,
      header: {
        'Authorization': `Bearer ${PUBLISHABLE_KEY}`,
        'Content-Type': contentType,
        'x-upsert': 'true'
      },
      data,
      responseType: 'text',
      success: (res) => {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          resolve(res.data);
        } else {
          const msg = (res.data && (res.data.message || res.data.msg || res.data.error_description || res.data.code)) || `HTTP ${res.statusCode}`;
          const err = new Error(typeof msg === 'string' ? msg : JSON.stringify(msg));
          err.statusCode = res.statusCode;
          err.response = res.data;
          reject(err);
        }
      },
      fail: (err) => reject(err)
    });
  });

  // Try POST (upload). If object exists/conflict, fall back to PUT (upsert).
  let uploadRes;
  try {
    uploadRes = await doRequest('POST');
  } catch (e) {
    if (e && (e.statusCode === 409 || e.statusCode === 400)) {
      uploadRes = await doRequest('PUT');
    } else {
      throw e;
    }
  }

  // Public bucket: build a stable public object URL.
  const publicUrl = `${base}/v1/storages/object/${encodeURIComponent(bucket)}/${encodeObjectName(objectName)}`;
  return {
    bucket,
    objectName,
    publicUrl,
    uploadRes
  };
}

module.exports = {
  uploadToPgStorage,
  PG_DEFAULT_BUCKET: DEFAULT_BUCKET
};
