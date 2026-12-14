const ACTIVITY_STATUS = {
  DRAFT: 'draft',               // 主领队待申请
  PENDING_REVIEW: 'pending_review', // 主领队申请中
  PUBLISHED: 'published',       // 已发布(报名中/进行中)
  REJECTED: 'rejected',         // 被驳回 -> 回到待申请
  CANCELLED: 'cancelled',       // 已取消
  FINISHED: 'finished'          // 已结束(手动/自动)
};

const ACTIVITY_STATUS_LABEL = {
  draft: '待申请',
  pending_review: '申请中',
  published: '已发布',
  rejected: '已驳回',
  cancelled: '已取消',
  finished: '已结束'
};

const REG_STATUS = {
  PENDING: 'pending',
  APPROVED: 'approved',
  REJECTED: 'rejected',
  QUIT: 'quit'
};

const REG_STATUS_LABEL = {
  pending: '待审核',
  approved: '已通过',
  rejected: '已拒绝',
  quit: '已退出'
};

const COLEADER_STATUS = {
  INVITED: 'invited',
  ACCEPTED: 'accepted',
  DECLINED: 'declined',
  REMOVED: 'removed',
  QUIT: 'quit'
};

const MSG_TYPE = {
  ACTIVITY_APPLY: 'activity_apply',        // 领队申请发布活动 -> 管理员
  ACTIVITY_RESULT: 'activity_result',      // 管理员审批结果 -> 领队
  COLEADER_INVITE: 'coleader_invite',      // 主领队邀请副领队 -> 副领队
  COLEADER_INVITE_RESULT: 'coleader_invite_result', // 副领队回复 -> 主领队
  SIGNUP_APPLY: 'signup_apply',            // 用户报名 -> 主领队
  SIGNUP_RESULT: 'signup_result',          // 主领队审核结果 -> 用户
  QUIT_NOTICE: 'quit_notice'               // 退出通知
};

const DEFAULT_SUPER_ADMIN_OPENID = ''; // Will be bootstrapped: first user can be set manually; see README

module.exports = {
  ACTIVITY_STATUS,
  ACTIVITY_STATUS_LABEL,
  REG_STATUS,
  REG_STATUS_LABEL,
  COLEADER_STATUS,
  MSG_TYPE,
  DEFAULT_SUPER_ADMIN_OPENID
};
