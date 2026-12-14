const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();
const _ = db.command;

exports.main = async (event, context) => {
  const { OPENID } = cloud.getWXContext();
  const action = event.action;
  const users = db.collection('users');
  const activities = db.collection('activities');
  const messages = db.collection('messages');

  const meRes = await users.where({ _openid: OPENID }).limit(1).get();
  const me = meRes.data[0] || null;

  async function requireLogin() {
    if (!me) throw new Error('未登录');
    return me;
  }
  async function requireLeader() {
    await requireLogin();
    if (!me.isLeader) throw new Error('仅领队团队成员可操作');
    return me;
  }
  async function getActivity(id) {
    const r = await activities.doc(id).get().catch(() => null);
    return r && r.data ? r.data : null;
  }

  try {
    // -------- Public/listing --------
    if (action === 'listPublic') {
      // Published activities visible to current user
      // We fetch published + finished (recent) and filter visibility server-side
      const now = new Date();
      const r = await activities.where(_.or([
        { status: 'published' },
        { status: 'finished' },
        { status: 'cancelled' }
      ])).orderBy('startTime', 'desc').limit(200).get();
      const list = (r.data || []).filter(a => canViewActivity(a, me));
      // auto-classify by time
      const decorated = list.map(a => decorateActivity(a, me));
      return { ok: true, data: decorated };
    }

    if (action === 'getDetail') {
      const { activityId } = event;
      const act = await getActivity(activityId);
      if (!act) return { ok: false, msg: '活动不存在' };
      if (!canViewActivity(act, me) && !(me && me.isAdmin) && !(me && act.creatorOpenid === OPENID)) {
        // also allow invited coleaders and registrants to view
        const allowed = await canAccessPrivate(act, me, OPENID);
        if (!allowed) return { ok: false, msg: '无权查看该活动' };
      }
      // attach my registration and my coleader status
      let myRegistration = null;
      let myColeader = null;
      let coLeaders = [];
      let registrations = [];
      if (OPENID) {
        const regRes = await db.collection('registrations')
          .where({ activityId, userOpenid: OPENID }).orderBy('createdAt', 'desc').limit(1).get();
        myRegistration = regRes.data[0] || null;
        const coRes = await db.collection('coleaders')
          .where({ activityId, userOpenid: OPENID }).limit(1).get();
        myColeader = coRes.data[0] || null;
      }
      // co-leader list (public-ish within detail)
      const coAll = await db.collection('coleaders').where({ activityId }).limit(50).get();
      coLeaders = coAll.data || [];

      // main leader can see registrations list; admin can see; co-leader can see limited during window
      const isMain = me && act.creatorOpenid === OPENID;
      const isAdmin = !!(me && me.isAdmin);
      const isAcceptedColeader = coLeaders.some(c => c.userOpenid === OPENID && c.status === 'accepted');
      const canSeeRegs = isAdmin || isMain || (isAcceptedColeader && canLeaderSeeData(act));
      if (canSeeRegs) {
        const regAll = await db.collection('registrations').where({ activityId }).orderBy('createdAt', 'desc').limit(500).get();
        registrations = regAll.data || [];
      }

      return {
        ok: true,
        data: {
          activity: decorateActivity(act, me),
          myRegistration,
          myColeader,
          coLeaders,
          registrations,
          canSeeRegs
        }
      };
    }

    // -------- Leader: create/update --------
    if (action === 'create') {
      await requireLeader();
      const data = sanitizeActivityInput(event.data || {}, OPENID, me);
      data.status = 'draft';
      data.createdAt = db.serverDate();
      data.updatedAt = db.serverDate();
      data.creatorOpenid = OPENID;
      data.creatorName = me.nickName || me.realName || '';
      data.creatorAvatar = me.avatarUrl || '';
      const addRes = await activities.add({ data });
      return { ok: true, data: { _id: addRes._id } };
    }

    if (action === 'update') {
      await requireLeader();
      const { activityId, data: patchIn } = event;
      const act = await getActivity(activityId);
      if (!act) return { ok: false, msg: '活动不存在' };
      if (act.creatorOpenid !== OPENID) return { ok: false, msg: '只有主领队可编辑' };
      if (!['draft', 'rejected'].includes(act.status)) return { ok: false, msg: '当前状态不可编辑' };
      const patch = sanitizeActivityInput(patchIn || {}, OPENID, me, true);
      patch.updatedAt = db.serverDate();
      // if it was rejected and edited, keep as draft
      if (act.status === 'rejected') patch.status = 'draft';
      await activities.doc(activityId).update({ data: patch });
      return { ok: true };
    }

    if (action === 'delete') {
      await requireLeader();
      const { activityId } = event;
      const act = await getActivity(activityId);
      if (!act) return { ok: false, msg: '活动不存在' };
      if (act.creatorOpenid !== OPENID) return { ok: false, msg: '只有主领队可删除' };
      if (!['draft', 'rejected'].includes(act.status)) return { ok: false, msg: '当前状态不可删除，请使用取消活动' };
      await activities.doc(activityId).remove();
      return { ok: true };
    }

    if (action === 'submitForReview') {
      await requireLeader();
      const { activityId } = event;
      const act = await getActivity(activityId);
      if (!act) return { ok: false, msg: '活动不存在' };
      if (act.creatorOpenid !== OPENID) return { ok: false, msg: '只有主领队可提交' };
      if (!['draft', 'rejected'].includes(act.status)) return { ok: false, msg: '当前状态不可提交' };
      // basic validation
      if (!act.title || !act.startTime || !act.location) return { ok: false, msg: '请先完善活动名称/时间/地点' };
      await activities.doc(activityId).update({
        data: { status: 'pending_review', submittedAt: db.serverDate(), updatedAt: db.serverDate(), rejectReason: '' }
      });
      // notify admins
      const admins = await users.where({ isAdmin: true }).limit(50).get();
      const batch = (admins.data || []).filter(a => a._openid !== OPENID).map(a => ({
        toOpenid: a._openid,
        fromOpenid: OPENID,
        type: 'activity_apply',
        title: '新的活动发布申请',
        content: `${me.nickName || '领队'} 申请发布活动「${act.title}」`,
        activityId,
        activityTitle: act.title || '',
        needAction: true,
        actionStatus: 'pending',
        read: false,
        createdAt: db.serverDate()
      }));
      for (const m of batch) { await messages.add({ data: m }); }
      return { ok: true };
    }

    if (action === 'withdrawReview') {
      await requireLeader();
      const { activityId } = event;
      const act = await getActivity(activityId);
      if (!act) return { ok: false, msg: '活动不存在' };
      if (act.creatorOpenid !== OPENID) return { ok: false, msg: '只有主领队可操作' };
      if (act.status !== 'pending_review') return { ok: false, msg: '当前状态不可撤回' };
      await activities.doc(activityId).update({ data: { status: 'draft', updatedAt: db.serverDate() } });
      // mark pending admin messages for this activity as cancelled
      const pendingMsgs = await messages.where({ activityId, type: 'activity_apply', actionStatus: 'pending' }).limit(50).get();
      for (const m of (pendingMsgs.data || [])) {
        await messages.doc(m._id).update({ data: { actionStatus: 'cancelled', needAction: false, read: false } });
      }
      return { ok: true };
    }

    if (action === 'cancelActivity') {
      await requireLeader();
      const { activityId } = event;
      const act = await getActivity(activityId);
      if (!act) return { ok: false, msg: '活动不存在' };
      if (act.creatorOpenid !== OPENID) return { ok: false, msg: '只有主领队可取消' };
      if (!['published'].includes(act.status)) return { ok: false, msg: '当前状态不可取消' };
      await activities.doc(activityId).update({ data: { status: 'cancelled', updatedAt: db.serverDate(), cancelledAt: db.serverDate() } });
      return { ok: true };
    }

    if (action === 'finishActivity') {
      await requireLeader();
      const { activityId } = event;
      const act = await getActivity(activityId);
      if (!act) return { ok: false, msg: '活动不存在' };
      if (act.creatorOpenid !== OPENID && !(me && me.isAdmin)) return { ok: false, msg: '无权限' };
      if (act.status !== 'published') return { ok: false, msg: '当前状态不可结束' };
      await activities.doc(activityId).update({ data: { status: 'finished', updatedAt: db.serverDate(), finishedAt: db.serverDate() } });
      return { ok: true };
    }

    // -------- My activities --------
    if (action === 'listMine') {
      await requireLogin();
      // As main leader
      const mine = await activities.where({ creatorOpenid: OPENID }).orderBy('updatedAt', 'desc').limit(200).get();
      // As co-leader
      const coRes = await db.collection('coleaders').where({ userOpenid: OPENID }).limit(200).get();
      const coList = coRes.data || [];
      const coActivityIds = [...new Set(coList.map(c => c.activityId))];
      let coActivities = [];
      if (coActivityIds.length > 0) {
        // batch in chunks of 20
        for (let i = 0; i < coActivityIds.length; i += 20) {
          const chunk = coActivityIds.slice(i, i + 20);
          const r = await activities.where({ _id: _.in(chunk) }).get();
          coActivities = coActivities.concat(r.data || []);
        }
      }
      // As member registrations
      const regRes = await db.collection('registrations').where({ userOpenid: OPENID }).orderBy('createdAt', 'desc').limit(200).get();
      const regs = regRes.data || [];
      const regIds = [...new Set(regs.map(r => r.activityId))];
      let regActivities = [];
      for (let i = 0; i < regIds.length; i += 20) {
        const chunk = regIds.slice(i, i + 20);
        const r = await activities.where({ _id: _.in(chunk) }).get();
        regActivities = regActivities.concat(r.data || []);
      }

      return {
        ok: true,
        data: {
          myLed: (mine.data || []).map(a => decorateActivity(a, me)),
          coLeaderEntries: coList,
          coLeaderActivities: coActivities.map(a => decorateActivity(a, me)),
          myRegistrations: regs,
          registeredActivities: regActivities.map(a => decorateActivity(a, me)),
        }
      };
    }

    // -------- Co-leader management --------
    if (action === 'inviteColeader') {
      await requireLeader();
      const { activityId, targetOpenid, targetUserId, targetName } = event;
      const act = await getActivity(activityId);
      if (!act) return { ok: false, msg: '活动不存在' };
      if (act.creatorOpenid !== OPENID) return { ok: false, msg: '只有主领队可邀请' };
      if (act.status !== 'published') return { ok: false, msg: '活动未发布' };
      if (targetOpenid === OPENID) return { ok: false, msg: '不能邀请自己' };
      // check target is leader
      let target = null;
      if (targetUserId) {
        const tr = await users.doc(targetUserId).get().catch(() => null);
        target = tr && tr.data;
      } else if (targetOpenid) {
        const tr = await users.where({ _openid: targetOpenid }).limit(1).get();
        target = tr.data[0];
      }
      if (!target || !target.isLeader) return { ok: false, msg: '对方不是领队团队成员' };

      // existing invite?
      const exist = await db.collection('coleaders').where({ activityId, userOpenid: target._openid }).limit(1).get();
      if (exist.data && exist.data.length > 0) {
        const ex = exist.data[0];
        if (ex.status === 'accepted') return { ok: false, msg: '对方已是副领队' };
        if (ex.status === 'invited') return { ok: false, msg: '已邀请，等待对方回复' };
        // re-invite: update
        await db.collection('coleaders').doc(ex._id).update({
          data: { status: 'invited', updatedAt: db.serverDate(), invitedAt: db.serverDate(), inviteBy: OPENID }
        });
      } else {
        await db.collection('coleaders').add({
          data: {
            activityId,
            activityTitle: act.title || '',
            userOpenid: target._openid,
            userId: target._id,
            nickName: target.nickName || '',
            avatarUrl: target.avatarUrl || '',
            status: 'invited',
            inviteBy: OPENID,
            invitedAt: db.serverDate(),
            createdAt: db.serverDate(),
            updatedAt: db.serverDate()
          }
        });
      }
      await messages.add({
        data: {
          toOpenid: target._openid,
          fromOpenid: OPENID,
          fromName: me.nickName || '',
          type: 'coleader_invite',
          title: '副领队邀请',
          content: `${me.nickName || '主领队'} 邀请你担任活动「${act.title}」的副领队`,
          activityId,
          activityTitle: act.title || '',
          needAction: true,
          actionStatus: 'pending',
          read: false,
          createdAt: db.serverDate()
        }
      });
      return { ok: true };
    }

    if (action === 'respondColeaderInvite') {
      await requireLogin();
      const { activityId, accept } = event;
      const coRes = await db.collection('coleaders').where({ activityId, userOpenid: OPENID }).limit(1).get();
      if (!coRes.data || coRes.data.length === 0) return { ok: false, msg: '未找到邀请' };
      const co = coRes.data[0];
      if (co.status !== 'invited') return { ok: false, msg: '邀请已处理' };
      const newStatus = accept ? 'accepted' : 'declined';
      await db.collection('coleaders').doc(co._id).update({ data: { status: newStatus, updatedAt: db.serverDate(), respondedAt: db.serverDate() } });
      // update message
      const msgRes = await messages.where({ activityId, toOpenid: OPENID, type: 'coleader_invite', actionStatus: 'pending' }).limit(5).get();
      for (const m of (msgRes.data || [])) {
        await messages.doc(m._id).update({ data: { actionStatus: accept ? 'accepted' : 'declined', needAction: false } });
      }
      // notify main leader
      const act = await getActivity(activityId);
      if (act) {
        await messages.add({
          data: {
            toOpenid: act.creatorOpenid,
            fromOpenid: OPENID,
            fromName: me.nickName || '',
            type: 'coleader_invite_result',
            title: accept ? '副领队邀请已接受' : '副领队邀请被拒绝',
            content: `${me.nickName || '用户'} ${accept ? '已同意' : '拒绝了'} 担任活动「${act.title}」的副领队`,
            activityId,
            activityTitle: act.title || '',
            needAction: false,
            read: false,
            createdAt: db.serverDate()
          }
        });
      }
      return { ok: true };
    }

    if (action === 'cancelColeaderInvite') {
      await requireLeader();
      const { activityId, targetOpenid } = event;
      const act = await getActivity(activityId);
      if (!act) return { ok: false, msg: '活动不存在' };
      if (act.creatorOpenid !== OPENID) return { ok: false, msg: '只有主领队可操作' };
      const coRes = await db.collection('coleaders').where({ activityId, userOpenid: targetOpenid }).limit(1).get();
      if (!coRes.data || coRes.data.length === 0) return { ok: false, msg: '未找到邀请' };
      const co = coRes.data[0];
      if (co.status !== 'invited') return { ok: false, msg: '只能取消未同意的邀请' };
      await db.collection('coleaders').doc(co._id).remove();
      // mark message
      const msgRes = await messages.where({ activityId, toOpenid: targetOpenid, type: 'coleader_invite', actionStatus: 'pending' }).limit(5).get();
      for (const m of (msgRes.data || [])) {
        await messages.doc(m._id).update({ data: { actionStatus: 'cancelled', needAction: false } });
      }
      return { ok: true };
    }

    if (action === 'removeColeader') {
      await requireLeader();
      const { activityId, targetOpenid } = event;
      const act = await getActivity(activityId);
      if (!act) return { ok: false, msg: '活动不存在' };
      if (act.creatorOpenid !== OPENID) return { ok: false, msg: '只有主领队可操作' };
      const coRes = await db.collection('coleaders').where({ activityId, userOpenid: targetOpenid }).limit(1).get();
      if (!coRes.data || coRes.data.length === 0) return { ok: false, msg: '未找到副领队' };
      const co = coRes.data[0];
      if (co.status !== 'accepted') return { ok: false, msg: '该成员不是已接受的副领队' };
      await db.collection('coleaders').doc(co._id).update({ data: { status: 'removed', updatedAt: db.serverDate() } });
      // notify
      await messages.add({
        data: {
          toOpenid: targetOpenid,
          fromOpenid: OPENID,
          type: 'quit_notice',
          title: '副领队身份被移除',
          content: `你在活动「${act.title}」的副领队身份已被主领队移除`,
          activityId,
          activityTitle: act.title || '',
          needAction: false,
          read: false,
          createdAt: db.serverDate()
        }
      });
      return { ok: true };
    }

    if (action === 'quitColeader') {
      await requireLogin();
      const { activityId } = event;
      const coRes = await db.collection('coleaders').where({ activityId, userOpenid: OPENID, status: 'accepted' }).limit(1).get();
      if (!coRes.data || coRes.data.length === 0) return { ok: false, msg: '你不是该活动的副领队' };
      await db.collection('coleaders').doc(coRes.data[0]._id).update({ data: { status: 'quit', updatedAt: db.serverDate() } });
      const act = await getActivity(activityId);
      if (act) {
        await messages.add({
          data: {
            toOpenid: act.creatorOpenid,
            fromOpenid: OPENID,
            fromName: me.nickName || '',
            type: 'quit_notice',
            title: '副领队退出',
            content: `${me.nickName || '用户'} 已退出活动「${act.title}」的副领队身份`,
            activityId,
            activityTitle: act.title || '',
            needAction: false,
            read: false,
            createdAt: db.serverDate()
          }
        });
      }
      return { ok: true };
    }

    // -------- Admin: list all activities (also used by admin page) --------
    if (action === 'listForAdmin') {
      if (!me || !me.isAdmin) return { ok: false, msg: '无权限' };
      const { status, skip = 0, limit = 50 } = event;
      let q = activities;
      if (status) q = activities.where({ status });
      const countRes = await q.count();
      const r = await q.orderBy('createdAt', 'desc').skip(skip).limit(Math.min(limit, 100)).get();
      return { ok: true, data: { total: countRes.total, list: r.data } };
    }

    return { ok: false, msg: 'unknown action: ' + action };
  } catch (err) {
    console.error('activity error', action, err);
    return { ok: false, msg: err.message || '服务器错误' };
  }
};

// ---------- helpers ----------

function sanitizeActivityInput(input, openid, me, isPatch) {
  const out = {};
  const str = (v, max) => (v === undefined || v === null) ? undefined : String(v).trim().slice(0, max);
  const bool = (v) => (v === undefined) ? undefined : !!v;

  if (input.title !== undefined) out.title = str(input.title, 60);
  if (input.startTime !== undefined) out.startTime = str(input.startTime, 30);
  if (input.endTime !== undefined) out.endTime = str(input.endTime, 30);
  if (input.location !== undefined) out.location = str(input.location, 100);
  if (input.description !== undefined) out.description = str(input.description, 2000);
  if (input.coverImage !== undefined) out.coverImage = str(input.coverImage, 500); // cloud fileID

  if (input.isPublic !== undefined) out.isPublic = bool(input.isPublic);
  if (input.visibleUserIds !== undefined) out.visibleUserIds = Array.isArray(input.visibleUserIds) ? input.visibleUserIds.slice(0, 500) : [];

  if (input.requireDisclaimer !== undefined) out.requireDisclaimer = bool(input.requireDisclaimer);
  if (input.disclaimerText !== undefined) out.disclaimerText = str(input.disclaimerText, 5000);

  if (input.requireInsurance !== undefined) out.requireInsurance = bool(input.requireInsurance);
  if (input.insuranceLink !== undefined) out.insuranceLink = str(input.insuranceLink, 500);

  if (input.maxPeople !== undefined) out.maxPeople = Number(input.maxPeople) || 0;
  if (input.gatherPlace !== undefined) out.gatherPlace = str(input.gatherPlace, 100);
  if (input.gatherTime !== undefined) out.gatherTime = str(input.gatherTime, 30);
  if (input.notes !== undefined) out.notes = str(input.notes, 1000);

  // Defaults for create only (handled by caller context not here) - but keep safe
  if (!isPatch) {
    if (out.isPublic === undefined) out.isPublic = true;
    if (out.requireDisclaimer === undefined) out.requireDisclaimer = true;
    if (out.requireInsurance === undefined) out.requireInsurance = true;
    if (out.visibleUserIds === undefined) out.visibleUserIds = [];
  }

  // Remove undefined keys
  Object.keys(out).forEach(k => out[k] === undefined && delete out[k]);
  return out;
}

function canViewActivity(act, me) {
  if (!act) return false;
  if (['draft', 'pending_review', 'rejected'].includes(act.status)) {
    // only creator and admins
    if (!me) return false;
    return act.creatorOpenid === me._openid || !!me.isAdmin;
  }
  // published/finished/cancelled - respect visibility
  if (act.isPublic === false) {
    if (!me) return false;
    if (me.isAdmin) return true;
    if (act.creatorOpenid === me._openid) return true;
    const ids = act.visibleUserIds || [];
    return ids.includes(me._openid) || ids.includes(me._id);
  }
  return true;
}

async function canAccessPrivate(act, me, openid) {
  if (!me || !openid) return false;
  if (act.creatorOpenid === openid) return true;
  if (me.isAdmin) return true;
  // invited co-leader or registrant can see
  const co = await db.collection('coleaders').where({ activityId: act._id, userOpenid: openid }).limit(1).get();
  if (co.data && co.data.length) return true;
  const reg = await db.collection('registrations').where({ activityId: act._id, userOpenid: openid }).limit(1).get();
  if (reg.data && reg.data.length) return true;
  return false;
}

function canLeaderSeeData(act) {
  // Co-leader can view data during activity and within 14 days after end
  if (!act) return false;
  const endStr = act.endTime || act.startTime;
  if (!endStr) return true; // if no end time, allow while published
  const end = new Date(endStr.replace(/-/g, '/')).getTime();
  if (isNaN(end)) return true;
  const limit = end + 14 * 24 * 60 * 60 * 1000;
  return Date.now() <= limit;
}

function decorateActivity(act, me) {
  const a = { ...act };
  const now = Date.now();
  const start = a.startTime ? new Date(String(a.startTime).replace(/-/g, '/')).getTime() : null;
  const end = a.endTime ? new Date(String(a.endTime).replace(/-/g, '/')).getTime() : start;
  let timePhase = 'upcoming';
  if (a.status === 'finished' || a.status === 'cancelled') timePhase = 'ended';
  else if (end && now > end) timePhase = 'ended';
  else if (start && now >= start && (!end || now <= end)) timePhase = 'ongoing';
  else timePhase = 'upcoming';
  a.timePhase = timePhase;
  a.isCreator = !!(me && a.creatorOpenid === me._openid);
  return a;
}
