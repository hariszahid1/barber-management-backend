const User = require('../models/User');
const BarberProfile = require('../models/BarberProfile');
const Appointment = require('../models/Appointment');
const Service = require('../models/Service');

exports.dashboard = async (req, res, next) => {
  try {
    const [customers, barbers, appointments, confirmedToday] = await Promise.all([
      User.countDocuments({ role: 'customer' }),
      User.countDocuments({ role: 'barber' }),
      Appointment.countDocuments(),
      Appointment.countDocuments({
        date: new Date().toISOString().slice(0, 10),
        status: { $in: ['pending', 'confirmed'] },
      }),
    ]);

    const recentAppointments = await Appointment.find()
      .populate('customer', 'name email')
      .populate('barber', 'name email')
      .populate('service', 'name price')
      .sort({ createdAt: -1 })
      .limit(10);

    return res.json({
      stats: { customers, barbers, appointments, confirmedToday },
      recentAppointments,
    });
  } catch (error) {
    return next(error);
  }
};

exports.listUsers = async (req, res, next) => {
  try {
    const filter = {};
    if (req.query.role) filter.role = req.query.role;
    const users = await User.find(filter).select('-password').sort({ createdAt: -1 });
    return res.json({ users });
  } catch (error) {
    return next(error);
  }
};

exports.setUserActive = async (req, res, next) => {
  try {
    const { isActive } = req.body;
    if (typeof isActive !== 'boolean') {
      return res.status(400).json({ message: 'isActive boolean is required' });
    }

    if (String(req.params.id) === String(req.user._id)) {
      return res.status(400).json({ message: 'You cannot deactivate your own admin account' });
    }

    const user = await User.findByIdAndUpdate(
      req.params.id,
      { isActive },
      { new: true }
    ).select('-password');

    if (!user) return res.status(404).json({ message: 'User not found' });
    return res.json({ user });
  } catch (error) {
    return next(error);
  }
};

exports.listAppointments = async (req, res, next) => {
  try {
    const filter = {};
    if (req.query.status) filter.status = req.query.status;
    const appointments = await Appointment.find(filter)
      .populate('customer', 'name email phone')
      .populate('barber', 'name email phone')
      .populate('service', 'name price durationMinutes')
      .sort({ date: -1, startTime: -1 });
    return res.json({ appointments });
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

    const profile = await BarberProfile.findOneAndUpdate(
      { user: req.params.id },
      { isApproved },
      { new: true }
    ).populate('user', 'name email');

    if (!profile) return res.status(404).json({ message: 'Barber profile not found' });
    return res.json({ profile });
  } catch (error) {
    return next(error);
  }
};

exports.listBarberProfiles = async (req, res, next) => {
  try {
    const profiles = await BarberProfile.find()
      .populate('user', 'name email phone isActive')
      .sort({ createdAt: -1 });

    const withCounts = await Promise.all(
      profiles.map(async (profile) => {
        const serviceCount = await Service.countDocuments({ barber: profile.user?._id });
        return { ...profile.toObject(), serviceCount };
      })
    );

    return res.json({ profiles: withCounts });
  } catch (error) {
    return next(error);
  }
};
