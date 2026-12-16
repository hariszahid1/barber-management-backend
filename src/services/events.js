const Notification = require('../models/Notification');
const ActivityLog = require('../models/ActivityLog');

// Side effects must never fail the main request, so errors are logged only.
const notify = async (userIds, { type, title, message = '', appointment = null }) => {
  try {
    const ids = [...new Set((Array.isArray(userIds) ? userIds : [userIds]).filter(Boolean).map(String))];
    if (!ids.length) return;
    await Notification.insertMany(
      ids.map((user) => ({ user, type, title, message, appointment }))
    );
  } catch (error) {
    console.error('notify failed', error.message);
  }
};

const logActivity = async (actor, action, message, { entityType = null, entityId = null } = {}) => {
  try {
    await ActivityLog.create({
      actor: actor?._id || null,
      actorName: actor?.name || 'System',
      actorRole: actor?.role || 'system',
      action,
      message,
      entityType,
      entityId,
    });
  } catch (error) {
    console.error('activity log failed', error.message);
  }
};

module.exports = { notify, logActivity };
