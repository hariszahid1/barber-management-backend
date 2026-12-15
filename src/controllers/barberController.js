const User = require('../models/User');
const BarberProfile = require('../models/BarberProfile');
const Service = require('../models/Service');
const Appointment = require('../models/Appointment');
const { generateSlots } = require('../utils/time');

const populateBarber = async (userId) => {
  const user = await User.findById(userId).select('-password');
  const profile = await BarberProfile.findOne({ user: userId });
  const services = await Service.find({ barber: userId, isActive: true }).sort({ price: 1 });
  return { user, profile, services };
};

exports.listBarbers = async (req, res, next) => {
  try {
    const { city, q } = req.query;
    const profiles = await BarberProfile.find({ isApproved: true }).populate(
      'user',
      'name email phone isActive'
    );

    let results = profiles.filter((p) => p.user && p.user.isActive);

    if (city) {
      results = results.filter((p) =>
        (p.city || '').toLowerCase().includes(String(city).toLowerCase())
      );
    }

    if (q) {
      const query = String(q).toLowerCase();
      results = results.filter(
        (p) =>
          p.shopName.toLowerCase().includes(query) ||
          p.user.name.toLowerCase().includes(query) ||
          (p.specialties || []).some((s) => s.toLowerCase().includes(query))
      );
    }

    const withServices = await Promise.all(
      results.map(async (profile) => {
        const services = await Service.find({ barber: profile.user._id, isActive: true }).select(
          'name price durationMinutes'
        );
        return {
          id: profile.user._id,
          name: profile.user.name,
          email: profile.user.email,
          phone: profile.user.phone,
          shopName: profile.shopName,
          bio: profile.bio,
          address: profile.address,
          city: profile.city,
          specialties: profile.specialties,
          slotDurationMinutes: profile.slotDurationMinutes,
          services,
        };
      })
    );

    return res.json({ barbers: withServices });
  } catch (error) {
    return next(error);
  }
};

exports.getBarber = async (req, res, next) => {
  try {
    const data = await populateBarber(req.params.id);
    if (!data.user || data.user.role !== 'barber' || !data.user.isActive || !data.profile) {
      return res.status(404).json({ message: 'Barber not found' });
    }

    return res.json({
      barber: {
        id: data.user._id,
        name: data.user.name,
        email: data.user.email,
        phone: data.user.phone,
        shopName: data.profile.shopName,
        bio: data.profile.bio,
        address: data.profile.address,
        city: data.profile.city,
        specialties: data.profile.specialties,
        slotDurationMinutes: data.profile.slotDurationMinutes,
        workingHours: data.profile.workingHours,
        services: data.services,
      },
    });
  } catch (error) {
    return next(error);
  }
};

exports.getMyProfile = async (req, res, next) => {
  try {
    const data = await populateBarber(req.user._id);
    if (!data.profile) {
      return res.status(404).json({ message: 'Barber profile not found' });
    }

    return res.json({
      profile: {
        ...data.profile.toObject(),
        user: {
          id: data.user._id,
          name: data.user.name,
          email: data.user.email,
          phone: data.user.phone,
        },
        services: data.services,
      },
    });
  } catch (error) {
    return next(error);
  }
};

exports.updateMyProfile = async (req, res, next) => {
  try {
    const allowed = [
      'shopName',
      'bio',
      'address',
      'city',
      'specialties',
      'slotDurationMinutes',
      'workingHours',
    ];
    const updates = {};
    allowed.forEach((key) => {
      if (req.body[key] !== undefined) updates[key] = req.body[key];
    });

    const profile = await BarberProfile.findOneAndUpdate({ user: req.user._id }, updates, {
      new: true,
      runValidators: true,
    });

    if (!profile) {
      return res.status(404).json({ message: 'Barber profile not found' });
    }

    if (req.body.name || req.body.phone) {
      if (req.body.name) req.user.name = req.body.name;
      if (req.body.phone !== undefined) req.user.phone = req.body.phone;
      await req.user.save();
    }

    return res.json({ profile });
  } catch (error) {
    return next(error);
  }
};

exports.addBlockedSlot = async (req, res, next) => {
  try {
    const { date, startTime, endTime, reason } = req.body;
    if (!date || !startTime || !endTime) {
      return res.status(400).json({ message: 'date, startTime and endTime are required' });
    }

    const profile = await BarberProfile.findOne({ user: req.user._id });
    if (!profile) return res.status(404).json({ message: 'Barber profile not found' });

    profile.blockedSlots.push({ date, startTime, endTime, reason: reason || 'Unavailable' });
    await profile.save();
    return res.status(201).json({ blockedSlots: profile.blockedSlots });
  } catch (error) {
    return next(error);
  }
};

exports.removeBlockedSlot = async (req, res, next) => {
  try {
    const profile = await BarberProfile.findOne({ user: req.user._id });
    if (!profile) return res.status(404).json({ message: 'Barber profile not found' });

    profile.blockedSlots = profile.blockedSlots.filter(
      (slot) => String(slot._id) !== String(req.params.slotId)
    );
    await profile.save();
    return res.json({ blockedSlots: profile.blockedSlots });
  } catch (error) {
    return next(error);
  }
};

exports.getAvailability = async (req, res, next) => {
  try {
    const { date, serviceId } = req.query;
    if (!date) return res.status(400).json({ message: 'date query param is required (YYYY-MM-DD)' });

    const barberId = req.params.id;
    const barber = await User.findById(barberId);
    const profile = await BarberProfile.findOne({ user: barberId });

    if (!barber || barber.role !== 'barber' || !barber.isActive || !profile || !profile.isApproved) {
      return res.status(404).json({ message: 'Barber not found' });
    }

    const day = new Date(`${date}T00:00:00`).getDay();
    const hours = profile.workingHours.find((h) => h.day === day);

    if (!hours || !hours.isOpen) {
      return res.json({ date, slots: [], message: 'Barber is closed on this day' });
    }

    let duration = profile.slotDurationMinutes;
    if (serviceId) {
      const service = await Service.findOne({ _id: serviceId, barber: barberId, isActive: true });
      if (!service) return res.status(404).json({ message: 'Service not found' });
      duration = service.durationMinutes;
    }

    const appointments = await Appointment.find({
      barber: barberId,
      date,
      status: { $in: ['pending', 'confirmed'] },
    }).select('startTime endTime');

    const blocked = profile.blockedSlots.filter((b) => b.date === date);

    const slots = generateSlots({
      openTime: hours.openTime,
      closeTime: hours.closeTime,
      durationMinutes: duration,
      booked: appointments,
      blocked,
    });

    return res.json({
      date,
      durationMinutes: duration,
      openTime: hours.openTime,
      closeTime: hours.closeTime,
      slots,
    });
  } catch (error) {
    return next(error);
  }
};
