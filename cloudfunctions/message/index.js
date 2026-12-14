const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

exports.main = async (event, context) => {
  const { OPENID } = cloud.getWXContext();
  const action = event.action;
  const messages = db.collection('messages');
  const users = db.collection('users');

  const meRes = await users.where({ _openid: OPENID }).limit(1).get();
  const me = meRes.data[0];
  if (!me) return { ok: false, msg: '未登录' };

  try {
    if (action === 'listMine') {
      const { skip = 0, limit = 50 } = event;
      const countRes = await messages.where({ toOpenid: OPENID }).count();
      const r = await messages.where({ toOpenid: OPENID })
        .orderBy('createdAt', 'desc')
        .skip(skip).limit(Math.min(limit, 100)).get();
      return { ok: true, data: { total: countRes.total, list: r.data || [] } };
    }

    if (action === 'countUnread') {
      const r = await messages.where({ toOpenid: OPENID, read: false }).count();
      // also count pending actions
      const p = await messages.where({ toOpenid: OPENID, needAction: true, actionStatus: 'pending' }).count();
      return { ok: true, data: { unread: r.total, pending: p.total } };
    }

    if (action === 'markRead') {
      const { messageId } = event;
      if (messageId) {
        const m = await messages.doc(messageId).get().catch(() => null);
        if (m && m.data && m.data.toOpenid === OPENID) {
          await messages.doc(messageId).update({ data: { read: true } });
        }
      }
      return { ok: true };
    }

    if (action === 'markAllRead') {
      // batch mark - limited
      const r = await messages.where({ toOpenid: OPENID, read: false }).limit(100).get();
      for (const m of (r.data || [])) {
        await messages.doc(m._id).update({ data: { read: true } });
      }
      return { ok: true };
    }

    return { ok: false, msg: 'unknown action' };
  } catch (err) {
    console.error('message error', action, err);
    return { ok: false, msg: err.message || '服务器错误' };
  }
};
