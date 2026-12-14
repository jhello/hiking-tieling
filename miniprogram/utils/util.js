const formatTime = (date) => {
  const d = new Date(date);
  const year = d.getFullYear();
  const month = pad(d.getMonth() + 1);
  const day = pad(d.getDate());
  const hour = pad(d.getHours());
  const minute = pad(d.getMinutes());
  return `${year}-${month}-${day} ${hour}:${minute}`;
};

const formatDate = (date) => {
  const d = new Date(date);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

const pad = (n) => n < 10 ? '0' + n : '' + n;

const formatDateTimeInput = (date) => {
  const d = new Date(date);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

const isPast = (dateStr) => {
  if (!dateStr) return false;
  return new Date(dateStr.replace(/-/g, '/')).getTime() < Date.now();
};

const isWithinDaysAfter = (dateStr, days) => {
  if (!dateStr) return false;
  const t = new Date(dateStr.replace(/-/g, '/')).getTime();
  return Date.now() <= t + days * 24 * 60 * 60 * 1000;
};

const activityTimeStatus = (activity) => {
  // returns 'ended' | 'ongoing' | 'upcoming'
  if (!activity) return 'upcoming';
  if (activity.status === 'finished' || activity.status === 'cancelled') return 'ended';
  const now = Date.now();
  const start = activity.startTime ? new Date(activity.startTime.replace(/-/g, '/')).getTime() : null;
  const end = activity.endTime ? new Date(activity.endTime.replace(/-/g, '/')).getTime() : start;
  if (end && now > end) return 'ended';
  if (start && now >= start && (!end || now <= end)) return 'ongoing';
  return 'upcoming';
};

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

const showError = (err, fallback) => {
  console.error(err);
  const msg = (err && (err.message || err.errMsg || (err.result && err.result.msg))) || fallback || '操作失败';
  wx.showToast({ title: String(msg).slice(0, 20), icon: 'none' });
};

module.exports = {
  formatTime,
  formatDate,
  formatDateTimeInput,
  isPast,
  isWithinDaysAfter,
  activityTimeStatus,
  sleep,
  showError
};
