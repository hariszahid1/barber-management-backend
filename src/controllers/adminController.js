const mongoose = require('mongoose');
const User = require('../models/User');
const BarberProfile = require('../models/BarberProfile');
const Appointment = require('../models/Appointment');
const Service = require('../models/Service');
const Settings = require('../models/Settings');
const ActivityLog = require('../models/ActivityLog');
const { notify, logActivity } = require('../services/events');
const { attachShopNames } = require('./appointmentController');
const { todayString, addDays } = require('../utils/time');

const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

exports.dashboard = async (req, res, next) => {
  try {
    const today = todayString();
    const from = addDays(today, -13);
    const monthStart = `${today.slice(0, 7)}-01`;

    const [
      customers,
      barbers,
      pendingBarbers,
      inactiveUsers,
      appointments,
      todayActive,
      upcoming,
      statusAgg,
      dailyAgg,
      revenueAgg,
      topAgg,
      recentAppointments,
      recentActivity,
    ] = await Promise.all([
      User.countDocuments({ role: 'customer' }),
      User.countDocuments({ role: 'barber' }),
      BarberProfile.countDocuments({ isApproved: false }),
      User.countDocuments({ isActive: false }),
      Appointment.countDocuments(),
      Appointment.countDocuments({ date: today, status: { $in: ['pending', 'confirmed'] } }),
      Appointment.countDocuments({ date: { $gte: today }, status: { $in: ['pending', 'confirmed'] } }),
      Appointment.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
      Appointment.aggregate([
        { $match: { date: { $gte: from, $lte: today } } },
        { $group: { _id: '$date', count: { $sum: 1 } } },
      ]),
      Appointment.aggregate([
        { $match: { status: 'completed', date: { $gte: monthStart } } },
        { $lookup: { from: 'services', localField: 'service', foreignField: '_id', as: 's' } },
        {
          $group: {
            _id: null,
            total: { $sum: { $ifNull: ['$price', { $first: '$s.price' }] } },
            count: { $sum: 1 },
          },
        },
      ]),
      Appointment.aggregate([
        { $match: { status: { $in: ['confirmed', 'completed'] } } },
        { $group: { _id: '$barber', count: { $sum: 1 } } },
        { $sort: { count: -1 } },
        { $limit: 5 },
      ]),
      Appointment.find()
        .populate('customer', 'name email')
        .populate('barber', 'name email')
        .populate('service', 'name price')
        .sort({ createdAt: -1 })
        .limit(8),
      ActivityLog.find().sort({ createdAt: -1 }).limit(8),
    ]);

    const daily = [];
    const dailyMap = new Map(dailyAgg.map((d) => [d._id, d.count]));
    for (let d = from; d <= today; d = addDays(d, 1)) daily.push({ date: d, count: dailyMap.get(d) || 0 });

    const topProfiles = await BarberProfile.find({ user: { $in: topAgg.map((t) => t._id) } })
      .select('user shopName city')
      .populate('user', 'name');
    const topBarbers = topAgg.map((t) => {
      const p = topProfiles.find((x) => String(x.user?._id) === String(t._id));
      return { id: t._id, name: p?.user?.name || 'Unknown', shopName: p?.shopName || '', city: p?.city || '', bookings: t.count };
    });

    return res.json({
      stats: {
        customers,
        barbers,
        pendingBarbers,
        inactiveUsers,
        appointments,
        confirmedToday: todayActive,
        upcoming,
        revenueThisMonth: revenueAgg[0]?.total || 0,
        completedThisMonth: revenueAgg[0]?.count || 0,
      },
      statusBreakdown: Object.fromEntries(statusAgg.map((s) => [s._id, s.count])),
      daily,
      topBarbers,
      recentAppointments: await attachShopNames(recentAppointments),
      recentActivity,
    });
  } catch (error) {
    return next(error);
  }
};

exports.listUsers = async (req, res, next) => {
  try {
    const filter = {};
    if (['customer', 'barber', 'admin'].includes(req.query.role)) filter.role = req.query.role;
    if (req.query.q) {
      const rx = new RegExp(escapeRegex(req.query.q), 'i');
      filter.$or = [{ name: rx }, { email: rx }, { phone: rx }];
    }
    const users = await User.find(filter).select('-password').sort({ createdAt: -1 }).limit(500);
    const counts = await Appointment.aggregate([
      { $match: { $or: [{ customer: { $in: users.map((u) => u._id) } }, { barber: { $in: users.map((u) => u._id) } }] } },
      { $project: { ids: ['$customer', '$barber'] } },
      { $unwind: '$ids' },
      { $group: { _id: '$ids', count: { $sum: 1 } } },
    ]);
    const countMap = new Map(counts.map((c) => [String(c._id), c.count]));
    return res.json({
      users: users.map((u) => ({
        ...u.toObject(),
        status: u.accountStatus(),
        appointmentCount: countMap.get(String(u._id)) || 0,
      })),
    });
  } catch (error) {
    return next(error);
  }
};

const applyStatus = async (req, res, next, status, reason = '') => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ message: 'User not found' });
    if (String(req.params.id) === String(req.user._id)) {
      return res.status(400).json({ message: 'You cannot change the status of your own account' });
    }

    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ message: 'User not found' });

    user.status = status;
    user.isActive = status === 'active';
    user.statusReason = status === 'active' ? '' : String(reason || '').slice(0, 200);
    await user.save();

    const verb = { active: 'activated', inactive: 'deactivated', suspended: 'suspended' }[status];
    await logActivity(req.user, `user.${verb}`, `${req.user.name} ${verb} ${user.name} (${user.role})`, {
      entityType: 'User',
      entityId: user._id,
    });

    const obj = user.toObject();
    delete obj.password;
    return res.json({ user: { ...obj, status: user.accountStatus() } });
  } catch (error) {
    return next(error);
  }
};

exports.setUserStatus = (req, res, next) => {
  const { status, reason } = req.body;
  if (!['active', 'inactive', 'suspended'].includes(status)) {
    return res.status(400).json({ message: 'status must be active, inactive or suspended' });
  }
  return applyStatus(req, res, next, status, reason);
};

// Backwards compatible boolean toggle
exports.setUserActive = (req, res, next) => {
  const { isActive } = req.body;
  if (typeof isActive !== 'boolean') {
    return res.status(400).json({ message: 'isActive boolean is required' });
  }
  return applyStatus(req, res, next, isActive ? 'active' : 'inactive');
};

exports.listAppointments = async (req, res, next) => {
  try {
    const filter = {};
    const { status, from, to, barber, q } = req.query;
    if (status) filter.status = String(status);
    if (from || to) {
      filter.date = {};
      if (from) filter.date.$gte = String(from);
      if (to) filter.date.$lte = String(to);
    }
    if (barber && mongoose.isValidObjectId(barber)) filter.barber = barber;
    if (q) {
      const rx = new RegExp(escapeRegex(q), 'i');
      const users = await User.find({ $or: [{ name: rx }, { email: rx }] }).select('_id');
      const ids = users.map((u) => u._id);
      filter.$or = [{ customer: { $in: ids } }, { barber: { $in: ids } }];
    }
    const appointments = await Appointment.find(filter)
      .populate('customer', 'name email phone')
      .populate('barber', 'name email phone')
      .populate('service', 'name price durationMinutes')
      .sort({ date: -1, startTime: -1 })
      .limit(500);
    return res.json({ appointments: await attachShopNames(appointments) });
  } catch (error) {
    return next(error);
  }
};

exports.setBarberApproval = async (req, res, next) => {
  try {
    const { isApproved } = req.body;
    if (typeof isApproved !== 'boolean') {
      return res.status(400).json({ message: 'isApproved boolean is required' });
    }
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(404).json({ message: 'Barber profile not found' });
    }

    const profile = await BarberProfile.findOneAndUpdate(
      { user: req.params.id },
      { isApproved },
      { new: true }
    ).populate('user', 'name email');

    if (!profile) return res.status(404).json({ message: 'Barber profile not found' });

    await Promise.all([
      notify(profile.user._id, {
        type: isApproved ? 'barber_approved' : 'barber_unlisted',
        title: isApproved ? 'Your shop is live' : 'Your shop was unlisted',
        message: isApproved
          ? `${profile.shopName} is now visible to customers.`
          : `${profile.shopName} is hidden from customers. Contact support for details.`,
      }),
      logActivity(
        req.user,
        isApproved ? 'barber.approved' : 'barber.unlisted',
        `${req.user.name} ${isApproved ? 'approved' : 'unlisted'} ${profile.shopName}`,
        { entityType: 'BarberProfile', entityId: profile._id }
      ),
    ]);

    return res.json({ profile });
  } catch (error) {
    return next(error);
  }
};

exports.listBarberProfiles = async (req, res, next) => {
  try {
    const profiles = await BarberProfile.find()
      .populate('user', 'name email phone isActive status')
      .sort({ createdAt: -1 });

    const ids = profiles.map((p) => p.user?._id).filter(Boolean);
    const [serviceCounts, bookingCounts] = await Promise.all([
      Service.aggregate([
        { $match: { barber: { $in: ids }, isActive: true } },
        { $group: { _id: '$barber', count: { $sum: 1 } } },
      ]),
      Appointment.aggregate([
        { $match: { barber: { $in: ids } } },
        { $group: { _id: '$barber', count: { $sum: 1 } } },
      ]),
    ]);
    const sMap = new Map(serviceCounts.map((c) => [String(c._id), c.count]));
    const bMap = new Map(bookingCounts.map((c) => [String(c._id), c.count]));

    return res.json({
      profiles: profiles.map((p) => {
        const obj = p.toObject();
        delete obj.blockedSlots;
        return {
          ...obj,
          serviceCount: sMap.get(String(p.user?._id)) || 0,
          bookingCount: bMap.get(String(p.user?._id)) || 0,
        };
      }),
    });
  } catch (error) {
    return next(error);
  }
};

const SETTING_KEYS = [
  'platformName',
  'currency',
  'bookingWindowDays',
  'minBookingNoticeMinutes',
  'cancellationCutoffHours',
  'requireBarberApproval',
  'allowBarberRegistration',
  'allowCustomerRegistration',
];

exports.getSettings = async (req, res, next) => {
  try {
    return res.json({ settings: await Settings.get() });
  } catch (error) {
    return next(error);
  }
};

exports.updateSettings = async (req, res, next) => {
  try {
    const settings = await Settings.get();
    SETTING_KEYS.forEach((key) => {
      if (req.body[key] !== undefined) settings[key] = req.body[key];
    });
    await settings.save();
    await logActivity(req.user, 'settings.updated', `${req.user.name} updated platform settings`, {
      entityType: 'Settings',
      entityId: settings._id,
    });
    return res.json({ settings });
  } catch (error) {
    return next(error);
  }
};

exports.listActivity = async (req, res, next) => {
  try {
    const filter = {};
    if (req.query.action) filter.action = new RegExp(`^${escapeRegex(req.query.action)}`);
    const limit = Math.min(Number(req.query.limit) || 100, 300);
    const activity = await ActivityLog.find(filter).sort({ createdAt: -1 }).limit(limit);
    return res.json({ activity });
  } catch (error) {
    return next(error);
  }
};
