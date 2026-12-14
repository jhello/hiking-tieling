const call = (name, data = {}) => {
  return wx.cloud.callFunction({ name, data }).then(res => {
    const r = res.result || {};
    if (r.ok === false) {
      const err = new Error(r.msg || '操作失败');
      err.result = r;
      throw err;
    }
    return r;
  });
};

const api = {
  // user
  getMe: () => call('user', { action: 'getMe' }),
  loginUpdate: (profile) => call('user', { action: 'loginUpdate', profile }),
  updateProfile: (data) => call('user', { action: 'updateProfile', ...data }),
  listUsers: (params) => call('user', { action: 'listAll', ...params }),
  listLeadersPublic: () => call('user', { action: 'listLeaders' }),

  // activity
  listPublicActivities: () => call('activity', { action: 'listPublic' }),
  getActivityDetail: (activityId) => call('activity', { action: 'getDetail', activityId }),
  createActivity: (data) => call('activity', { action: 'create', data }),
  updateActivity: (activityId, data) => call('activity', { action: 'update', activityId, data }),
  deleteActivity: (activityId) => call('activity', { action: 'delete', activityId }),
  submitActivity: (activityId) => call('activity', { action: 'submitForReview', activityId }),
  withdrawActivity: (activityId) => call('activity', { action: 'withdrawReview', activityId }),
  cancelActivity: (activityId) => call('activity', { action: 'cancelActivity', activityId }),
  finishActivity: (activityId) => call('activity', { action: 'finishActivity', activityId }),
  listMyActivities: () => call('activity', { action: 'listMine' }),
  inviteColeader: (payload) => call('activity', { action: 'inviteColeader', ...payload }),
  respondColeaderInvite: (activityId, accept) => call('activity', { action: 'respondColeaderInvite', activityId, accept }),
  cancelColeaderInvite: (activityId, targetOpenid) => call('activity', { action: 'cancelColeaderInvite', activityId, targetOpenid }),
  removeColeader: (activityId, targetOpenid) => call('activity', { action: 'removeColeader', activityId, targetOpenid }),
  quitColeader: (activityId) => call('activity', { action: 'quitColeader', activityId }),

  // registration
  submitSignup: (payload) => call('registration', { action: 'submit', ...payload }),
  updateMySignup: (activityId, form) => call('registration', { action: 'updateMyForm', activityId, form }),
  cancelMySignup: (activityId) => call('registration', { action: 'cancelMine', activityId }),
  reviewSignup: (payload) => call('registration', { action: 'review', ...payload }),
  removeMember: (activityId, registrationId) => call('registration', { action: 'removeMember', activityId, registrationId }),
  listRegsByActivity: (activityId) => call('registration', { action: 'listByActivity', activityId }),
  listMyRegs: () => call('registration', { action: 'listMine' }),

  // admin
  adminListAdmins: () => call('admin', { action: 'listAdmins' }),
  adminAppointAdmin: (userId) => call('admin', { action: 'appointAdmin', userId }),
  adminRemoveAdmin: (userId) => call('admin', { action: 'removeAdmin', userId }),
  adminListLeaders: () => call('admin', { action: 'listLeaders' }),
  adminAppointLeader: (userId) => call('admin', { action: 'appointLeader', userId }),
  adminRemoveLeader: (userId) => call('admin', { action: 'removeLeader', userId }),
  adminSearchUsers: (keyword) => call('admin', { action: 'searchUsers', keyword }),
  adminListPendingActivities: () => call('admin', { action: 'listPendingActivities' }),
  adminReviewActivity: (activityId, approve, reason) => call('admin', { action: 'reviewActivity', activityId, approve, reason }),
  adminListAllActivities: (params) => call('admin', { action: 'listAllActivities', ...params }),
  adminListUsers: (params) => call('admin', { action: 'listUsers', ...params }),
  adminListActivityRegs: (activityId) => call('admin', { action: 'listActivityRegistrations', activityId }),

  // messages
  listMessages: (params) => call('message', { action: 'listMine', ...params }),
  countUnread: () => call('message', { action: 'countUnread' }),
  markRead: (messageId) => call('message', { action: 'markRead', messageId }),
  markAllRead: () => call('message', { action: 'markAllRead' }),
};

module.exports = api;
