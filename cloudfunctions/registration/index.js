const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

exports.main = async (event, context) => {
  const { OPENID } = cloud.getWXContext();
  const action = event.action;
  const users = db.collection('users');
  const activities = db.collection('activities');
  const regs = db.collection('registrations');
  const messages = db.collection('messages');

  const meRes = await users.where({ _openid: OPENID }).limit(1).get();
  const me = meRes.data[0];
  if (!me) return { ok: false, msg: '未登录' };

  async function getActivity(id) {
    const r = await activities.doc(id).get().catch(() => null);
    return r && r.data ? r.data : null;
  }

  try {
    if (action === 'submit') {
      const { activityId, form, disclaimerAccepted, disclaimerSignature, insuranceImage } = event;
      const act = await getActivity(activityId);
      if (!act) return { ok: false, msg: '活动不存在' };
      if (act.status !== 'published') return { ok: false, msg: '活动当前不可报名' };
      // time check
      if (act.endTime && new Date(String(act.endTime).replace(/-/g, '/')).getTime() < Date.now()) {
        return { ok: false, msg: '活动已结束' };
      }
      // visibility check
      if (act.isPublic === false) {
        const ids = act.visibleUserIds || [];
        const allowed = me.isAdmin || act.creatorOpenid === OPENID || ids.includes(OPENID) || ids.includes(me._id);
        if (!allowed) return { ok: false, msg: '无权报名该活动' };
      }
      // required fields
      if (act.requireDisclaimer && !disclaimerAccepted) return { ok: false, msg: '请先同意免责声明' };
      if (act.requireInsurance && !insuranceImage) return { ok: false, msg: '请上传保险购买截图' };

      const cleanForm = sanitizeForm(form || {});
      if (!cleanForm.realName) return { ok: false, msg: '请填写姓名' };

      // capacity check (count pending + approved)
      const maxPeople = Number(act.maxPeople || 0);
      if (maxPeople > 0) {
        const countRes = await regs.where({
          activityId,
          status: db.command.in(['pending', 'approved'])
        }).count();
        // check existing first to avoid blocking re-apply by same user already counted
        const existForCap = await regs.where({ activityId, userOpenid: OPENID }).orderBy('createdAt', 'desc').limit(1).get();
        const existing = (existForCap.data && existForCap.data[0]) || null;
        const alreadyCounted = existing && ['pending', 'approved'].includes(existing.status);
        if (!alreadyCounted && countRes.total >= maxPeople) {
          return { ok: false, msg: '报名人数已满' };
        }
      }

      // check existing
      const exist = await regs.where({ activityId, userOpenid: OPENID }).orderBy('createdAt', 'desc').limit(1).get();
      if (exist.data && exist.data.length > 0) {
        const ex = exist.data[0];
        if (ex.status === 'pending') return { ok: false, msg: '已报名，等待审核' };
        if (ex.status === 'approved') return { ok: false, msg: '已报名成功' };
        // re-apply after rejected/quit: update existing record (capacity already checked above)
        await regs.doc(ex._id).update({
          data: {
            status: 'pending',
            form: cleanForm,
            disclaimerAccepted: !!disclaimerAccepted,
            disclaimerSignature: disclaimerSignature || '',
            insuranceImage: insuranceImage || '',
            updatedAt: db.serverDate(),
            appliedAt: db.serverDate(),
            reviewNote: '',
            reviewedAt: null,
            reviewedBy: ''
          }
        });
        await notifyLeaderSignup(act, me);
        return { ok: true, data: { registrationId: ex._id, reapplied: true } };
      }

      const doc = {
        activityId,
        activityTitle: act.title || '',
        userOpenid: OPENID,
        userId: me._id,
        userNickName: me.nickName || '',
        userAvatar: me.avatarUrl || '',
        status: 'pending',
        form: cleanForm,
        disclaimerAccepted: !!disclaimerAccepted,
        disclaimerSignature: disclaimerSignature || '',
        insuranceImage: insuranceImage || '',
        createdAt: db.serverDate(),
        updatedAt: db.serverDate(),
        appliedAt: db.serverDate()
      };
      const addRes = await regs.add({ data: doc });
      await notifyLeaderSignup(act, me);
      // also update user's profile fields for convenience
      await users.doc(me._id).update({ data: { ...cleanForm, updatedAt: db.serverDate() } }).catch(() => {});
      return { ok: true, data: { registrationId: addRes._id } };
    }

    if (action === 'updateMyForm') {
      // allow editing while pending
      const { activityId, form } = event;
      const exist = await regs.where({ activityId, userOpenid: OPENID }).orderBy('createdAt', 'desc').limit(1).get();
      if (!exist.data || exist.data.length === 0) return { ok: false, msg: '未找到报名记录' };
      const ex = exist.data[0];
      if (ex.status !== 'pending') return { ok: false, msg: '当前状态不可修改' };
      const cleanForm = sanitizeForm(form || {});
      if (!cleanForm.realName) return { ok: false, msg: '请填写姓名' };
      await regs.doc(ex._id).update({ data: { form: cleanForm, updatedAt: db.serverDate() } });
      await users.doc(me._id).update({ data: { ...cleanForm, updatedAt: db.serverDate() } }).catch(() => {});
      return { ok: true };
    }

    if (action === 'cancelMine') {
      const { activityId } = event;
      const exist = await regs.where({ activityId, userOpenid: OPENID }).orderBy('createdAt', 'desc').limit(1).get();
      if (!exist.data || exist.data.length === 0) return { ok: false, msg: '未找到报名记录' };
      const ex = exist.data[0];
      if (!['pending', 'approved'].includes(ex.status)) return { ok: false, msg: '当前状态不可操作' };
      await regs.doc(ex._id).update({ data: { status: 'quit', updatedAt: db.serverDate(), quitAt: db.serverDate() } });
      // notify leader
      const act = await getActivity(activityId);
      if (act) {
        await messages.add({
          data: {
            toOpenid: act.creatorOpenid,
            fromOpenid: OPENID,
            fromName: me.nickName || '',
            type: 'quit_notice',
            title: '队员退出活动',
            content: `${me.nickName || me.realName || '用户'} 已退出活动「${act.title}」`,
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

    if (action === 'review') {
      // main leader reviews
      const { activityId, registrationId, approve, note } = event;
      const act = await getActivity(activityId);
      if (!act) return { ok: false, msg: '活动不存在' };
      if (act.creatorOpenid !== OPENID && !me.isAdmin) return { ok: false, msg: '无权限' };
      const regRes = await regs.doc(registrationId).get().catch(() => null);
      if (!regRes || !regRes.data) return { ok: false, msg: '报名记录不存在' };
      const reg = regRes.data;
      if (reg.activityId !== activityId) return { ok: false, msg: '记录不匹配' };
      if (reg.status !== 'pending') return { ok: false, msg: '该报名已处理' };
      const newStatus = approve ? 'approved' : 'rejected';
      await regs.doc(registrationId).update({
        data: {
          status: newStatus,
          reviewedAt: db.serverDate(),
          reviewedBy: OPENID,
          reviewNote: note || '',
          updatedAt: db.serverDate()
        }
      });
      // mark signup_apply messages as done
      const msgRes = await messages.where({ activityId, type: 'signup_apply', actionStatus: 'pending', 'meta.registrationId': registrationId }).limit(10).get();
      for (const m of (msgRes.data || [])) {
        await messages.doc(m._id).update({ data: { actionStatus: approve ? 'accepted' : 'declined', needAction: false } });
      }
      // also try without meta (fallback)
      if (!msgRes.data || msgRes.data.length === 0) {
        const msgRes2 = await messages.where({ activityId, type: 'signup_apply', actionStatus: 'pending', fromOpenid: reg.userOpenid }).limit(5).get();
        for (const m of (msgRes2.data || [])) {
          await messages.doc(m._id).update({ data: { actionStatus: approve ? 'accepted' : 'declined', needAction: false } });
        }
      }
      // notify user
      await messages.add({
        data: {
          toOpenid: reg.userOpenid,
          fromOpenid: OPENID,
          fromName: me.nickName || '',
          type: 'signup_result',
          title: approve ? '报名审核通过' : '报名未通过',
          content: approve
            ? `你报名的活动「${act.title}」已审核通过，记得准时参加。`
            : `你报名的活动「${act.title}」未通过审核。${note ? '原因：' + note : ''}`,
          activityId,
          activityTitle: act.title || '',
          needAction: false,
          read: false,
          createdAt: db.serverDate()
        }
      });
      return { ok: true };
    }

    if (action === 'removeMember') {
      // main leader removes approved member
      const { activityId, registrationId } = event;
      const act = await getActivity(activityId);
      if (!act) return { ok: false, msg: '活动不存在' };
      if (act.creatorOpenid !== OPENID && !me.isAdmin) return { ok: false, msg: '无权限' };
      const regRes = await regs.doc(registrationId).get().catch(() => null);
      if (!regRes || !regRes.data) return { ok: false, msg: '报名记录不存在' };
      const reg = regRes.data;
      if (reg.activityId !== activityId) return { ok: false, msg: '记录不匹配' };
      await regs.doc(registrationId).update({ data: { status: 'removed', updatedAt: db.serverDate(), removedAt: db.serverDate(), removedBy: OPENID } });
      await messages.add({
        data: {
          toOpenid: reg.userOpenid,
          fromOpenid: OPENID,
          type: 'quit_notice',
          title: '你已被移出活动',
          content: `你已被移出活动「${act.title}」的队员名单。`,
          activityId,
          activityTitle: act.title || '',
          needAction: false,
          read: false,
          createdAt: db.serverDate()
        }
      });
      return { ok: true };
    }

    if (action === 'listMine') {
      const r = await regs.where({ userOpenid: OPENID }).orderBy('createdAt', 'desc').limit(200).get();
      return { ok: true, data: r.data || [] };
    }

    if (action === 'listByActivity') {
      const { activityId } = event;
      const act = await getActivity(activityId);
      if (!act) return { ok: false, msg: '活动不存在' };
      // permission: main leader, admin, or accepted coleader (within 14 days)
      const isMain = act.creatorOpenid === OPENID;
      const isAdmin = !!me.isAdmin;
      let allowed = isMain || isAdmin;
      if (!allowed) {
        const co = await db.collection('coleaders').where({ activityId, userOpenid: OPENID, status: 'accepted' }).limit(1).get();
        if (co.data && co.data.length > 0) {
          const endStr = act.endTime || act.startTime;
          if (endStr) {
            const end = new Date(String(endStr).replace(/-/g, '/')).getTime();
            allowed = Date.now() <= end + 14 * 24 * 60 * 60 * 1000;
          } else {
            allowed = true;
          }
        }
      }
      if (!allowed) return { ok: false, msg: '无权限查看' };
      const r = await regs.where({ activityId }).orderBy('createdAt', 'desc').limit(500).get();
      return { ok: true, data: r.data || [] };
    }

    return { ok: false, msg: 'unknown action' };
  } catch (err) {
    console.error('registration error', action, err);
    return { ok: false, msg: err.message || '服务器错误' };
  }

  async function notifyLeaderSignup(act, me) {
    await messages.add({
      data: {
        toOpenid: act.creatorOpenid,
        fromOpenid: OPENID,
        fromName: me.nickName || me.realName || '',
        type: 'signup_apply',
        title: '新的报名申请',
        content: `${me.nickName || me.realName || '用户'} 报名了活动「${act.title}」`,
        activityId: act._id,
        activityTitle: act.title || '',
        needAction: true,
        actionStatus: 'pending',
        meta: { userOpenid: OPENID },
        read: false,
        createdAt: db.serverDate()
      }
    });
  }
};

function sanitizeForm(form) {
  const str = (v, max) => (v === undefined || v === null) ? '' : String(v).trim().slice(0, max);
  return {
    realName: str(form.realName, 30),
    gender: str(form.gender, 10),
    age: str(form.age, 10),
    hasChild: str(form.hasChild, 10),
    bloodType: str(form.bloodType, 10),
    allergies: str(form.allergies, 500)
  };
}
