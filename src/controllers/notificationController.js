const Notification = require('../models/Notification');

exports.list = async (req, res, next) => {
  try {
    const [notifications, unread] = await Promise.all([
      Notification.find({ user: req.user._id }).sort({ createdAt: -1 }).limit(30),
      Notification.countDocuments({ user: req.user._id, read: false }),
    ]);
    return res.json({ notifications, unread });
  } catch (error) {
    return next(error);
  }
};

exports.markRead = async (req, res, next) => {
  try {
    await Notification.updateOne({ _id: req.params.id, user: req.user._id }, { read: true });
    return res.json({ ok: true });
  } catch (error) {
    return next(error);
  }
};

exports.markAllRead = async (req, res, next) => {
  try {
    await Notification.updateMany({ user: req.user._id, read: false }, { read: true });
    return res.json({ ok: true });
  } catch (error) {
    return next(error);
  }
};
