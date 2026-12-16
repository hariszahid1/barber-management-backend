const mongoose = require('mongoose');
const User = require('../models/User');
const BarberProfile = require('../models/BarberProfile');
const Service = require('../models/Service');
const Appointment = require('../models/Appointment');
const Settings = require('../models/Settings');
const { logActivity } = require('../services/events');
const parseBool = require('../utils/parseBool');
const {
  ACTIVE,
  withDayLocks,
  earliestBookable,
  lastBookableDate,
} = require('../services/scheduling');
const {
  generateSlots,
  isValidDate,
  isValidTime,
  toMinutes,
  dayOfWeek,
  addDays,
  rangesOverlap,
  todayString,
} = require('../utils/time');

const publicBarber = (user, profile, services) => ({
  id: user._id,
  name: user.name,
  phone: user.phone,
  shopName: profile.shopName,
  bio: profile.bio,
  address: profile.address,
  city: profile.city,
  specialties: profile.specialties,
  slotDurationMinutes: profile.slotDurationMinutes,
  autoConfirm: profile.autoConfirm,
  workingHours: profile.workingHours,
  services,
  priceFrom: services.length ? Math.min(...services.map((s) => s.price)) : null,
  memberSince: profile.createdAt,
});

exports.listBarbers = async (req, res, next) => {
  try {
    const { city, q } = req.query;
    const profiles = await BarberProfile.find({ isApproved: true }).populate(
      'user',
      'name phone isActive role'
    );

    const listable = profiles.filter((p) => p.user && p.user.isActive && p.user.role === 'barber');
    let results = listable;

    if (city) {
      const c = String(city).toLowerCase();
      results = results.filter((p) => (p.city || '').toLowerCase().includes(c));
    }

    const services = await Service.find({
      barber: { $in: results.map((p) => p.user._id) },
      isActive: true,
    })
      .select('barber name description price durationMinutes')
      .sort({ price: 1 });
    const byBarber = new Map();
    services.forEach((s) => {
      const key = String(s.barber);
      if (!byBarber.has(key)) byBarber.set(key, []);
      byBarber.get(key).push(s);
    });

    if (q) {
      const query = String(q).toLowerCase();
      results = results.filter(
        (p) =>
          p.shopName.toLowerCase().includes(query) ||
          p.user.name.toLowerCase().includes(query) ||
          (p.city || '').toLowerCase().includes(query) ||
          (p.specialties || []).some((s) => s.toLowerCase().includes(query)) ||
          (byBarber.get(String(p.user._id)) || []).some((s) => s.name.toLowerCase().includes(query))
      );
    }

    const cities = [...new Set(listable.map((p) => p.city).filter(Boolean))].sort();

    return res.json({
      barbers: results.map((p) => publicBarber(p.user, p, byBarber.get(String(p.user._id)) || [])),
      cities,
    });
  } catch (error) {
    return next(error);
  }
};

exports.getBarber = async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(404).json({ message: 'Barber not found' });
    }
    const [user, profile, services, settings] = await Promise.all([
      User.findById(req.params.id),
      BarberProfile.findOne({ user: req.params.id }),
      Service.find({ barber: req.params.id, isActive: true }).sort({ price: 1 }),
      Settings.get(),
    ]);
    if (!user || user.role !== 'barber' || !user.isActive || !profile || !profile.isApproved) {
      return res.status(404).json({ message: 'Barber not found' });
    }

    const completedCount = await Appointment.countDocuments({
      barber: user._id,
      status: 'completed',
    });

    return res.json({
      barber: { ...publicBarber(user, profile, services), completedCount },
      booking: {
        lastBookableDate: lastBookableDate(settings),
        cancellationCutoffHours: settings.cancellationCutoffHours,
      },
    });
  } catch (error) {
    return next(error);
  }
};

exports.getMyProfile = async (req, res, next) => {
  try {
    const [profile, services] = await Promise.all([
      BarberProfile.findOne({ user: req.user._id }),
      Service.find({ barber: req.user._id }).sort({ createdAt: -1 }),
    ]);
    if (!profile) return res.status(404).json({ message: 'Barber profile not found' });

    const today = todayString();
    const obj = profile.toObject();
    obj.blockedSlots = obj.blockedSlots
      .filter((b) => b.date >= today)
      .sort((a, b) => (a.date + a.startTime).localeCompare(b.date + b.startTime));

    return res.json({
      profile: {
        ...obj,
        user: {
          id: req.user._id,
          name: req.user.name,
          email: req.user.email,
          phone: req.user.phone,
        },
        services,
      },
    });
  } catch (error) {
    return next(error);
  }
};

const validateWorkingHours = (hours) => {
  if (!Array.isArray(hours)) return 'workingHours must be an array';
  const days = new Set();
  for (const h of hours) {
    if (!Number.isInteger(h.day) || h.day < 0 || h.day > 6) return 'Invalid day in working hours';
    if (days.has(h.day)) return 'Each day can appear only once';
    days.add(h.day);
    if (h.isOpen) {
      if (!isValidTime(h.openTime) || !isValidTime(h.closeTime)) return 'Invalid working hours time';
      if (toMinutes(h.openTime) >= toMinutes(h.closeTime)) {
        return 'Closing time must be after opening time';
      }
    }
  }
  return null;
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
      'autoConfirm',
    ];
    const updates = {};
    allowed.forEach((key) => {
      if (req.body[key] !== undefined) updates[key] = req.body[key];
    });

    if (updates.shopName !== undefined && !String(updates.shopName).trim()) {
      return res.status(400).json({ message: 'Shop name is required' });
    }
    if (updates.specialties !== undefined) {
      if (!Array.isArray(updates.specialties)) {
        return res.status(400).json({ message: 'specialties must be a list' });
      }
      updates.specialties = [
        ...new Set(updates.specialties.map((s) => String(s).trim()).filter(Boolean)),
      ].slice(0, 12);
    }
    if (updates.workingHours !== undefined) {
      const err = validateWorkingHours(updates.workingHours);
      if (err) return res.status(400).json({ message: err });
    }
    if (updates.autoConfirm !== undefined) {
      updates.autoConfirm = parseBool(updates.autoConfirm);
      if (updates.autoConfirm === undefined) {
        return res.status(400).json({ message: 'autoConfirm must be true or false' });
      }
    }
    // Validate the name before anything is saved
    if (req.body.name !== undefined && !String(req.body.name).trim()) {
      return res.status(400).json({ message: 'Name is required' });
    }

    const profile = await BarberProfile.findOneAndUpdate({ user: req.user._id }, updates, {
      new: true,
      runValidators: true,
    });
    if (!profile) return res.status(404).json({ message: 'Barber profile not found' });

    if (req.body.name !== undefined || req.body.phone !== undefined) {
      if (req.body.name !== undefined) req.user.name = String(req.body.name).trim();
      if (req.body.phone !== undefined) req.user.phone = String(req.body.phone).trim();
      await req.user.save();
    }

    await logActivity(req.user, 'barber.profile_updated', `${req.user.name} updated ${profile.shopName}`, {
      entityType: 'BarberProfile',
      entityId: profile._id,
    });

    return res.json({ profile });
  } catch (error) {
    return next(error);
  }
};

exports.addBlockedSlot = async (req, res, next) => {
  try {
    const { date, endDate, reason } = req.body;
    let { startTime, endTime } = req.body;
    const allDay = req.body.allDay === undefined ? false : parseBool(req.body.allDay);
    if (allDay === undefined) return res.status(400).json({ message: 'allDay must be true or false' });
    if (allDay) {
      startTime = '00:00';
      endTime = '24:00';
    }

    if (!isValidDate(date) || (endDate && !isValidDate(endDate))) {
      return res.status(400).json({ message: 'Valid date is required (YYYY-MM-DD)' });
    }
    if (!isValidTime(startTime) || !isValidTime(endTime) || toMinutes(startTime) >= toMinutes(endTime)) {
      return res.status(400).json({ message: 'End time must be after start time' });
    }
    if (date < todayString()) {
      return res.status(400).json({ message: 'You cannot block time in the past' });
    }

    const last = endDate || date;
    if (last < date) return res.status(400).json({ message: 'End date must be on or after start date' });

    const dates = [];
    for (let d = date; d <= last; d = addDays(d, 1)) {
      dates.push(d);
      if (dates.length > 60) {
        return res.status(400).json({ message: 'You can block at most 60 days at once' });
      }
    }

    const label = String(reason || '').trim().slice(0, 80) || (allDay ? 'Day off' : 'Unavailable');

    // Hold the affected days so no booking validated against the old time-off
    // can commit into the newly blocked range after it is saved.
    const result = await withDayLocks(req.user._id, dates, async () => {
      const current = await BarberProfile.findOne({ user: req.user._id });
      if (!current) return null;
      dates.forEach((d) => current.blockedSlots.push({ date: d, startTime, endTime, reason: label }));
      await current.save();

      const existing = await Appointment.find({
        barber: req.user._id,
        date: { $in: dates },
        status: { $in: ACTIVE },
      }).select('date startTime endTime');
      return {
        profile: current,
        conflicts: existing.filter((a) => rangesOverlap(startTime, endTime, a.startTime, a.endTime)).length,
      };
    });
    if (!result) return res.status(404).json({ message: 'Barber profile not found' });
    const { profile, conflicts } = result;

    await logActivity(req.user, 'barber.time_blocked', `${req.user.name} blocked ${dates.length} day(s) from ${date}`, {
      entityType: 'BarberProfile',
      entityId: profile._id,
    });

    return res.status(201).json({ blockedSlots: profile.blockedSlots, conflicts });
  } catch (error) {
    return next(error);
  }
};

exports.removeBlockedSlot = async (req, res, next) => {
  try {
    const profile = await BarberProfile.findOne({ user: req.user._id });
    if (!profile) return res.status(404).json({ message: 'Barber profile not found' });

    const before = profile.blockedSlots.length;
    profile.blockedSlots = profile.blockedSlots.filter(
      (slot) => String(slot._id) !== String(req.params.slotId)
    );
    if (profile.blockedSlots.length === before) {
      return res.status(404).json({ message: 'Blocked time not found' });
    }
    await profile.save();
    return res.json({ blockedSlots: profile.blockedSlots });
  } catch (error) {
    return next(error);
  }
};

exports.getAvailability = async (req, res, next) => {
  try {
    const { date, serviceId } = req.query;
    if (!isValidDate(date)) {
      return res.status(400).json({ message: 'date query param is required (YYYY-MM-DD)' });
    }

    const barberId = req.params.id;
    if (!mongoose.isValidObjectId(barberId)) return res.status(404).json({ message: 'Barber not found' });

    const [barber, profile, settings] = await Promise.all([
      User.findById(barberId),
      BarberProfile.findOne({ user: barberId }),
      Settings.get(),
    ]);

    if (!barber || barber.role !== 'barber' || !barber.isActive || !profile || !profile.isApproved) {
      return res.status(404).json({ message: 'Barber not found' });
    }

    if (date < todayString() || date > lastBookableDate(settings)) {
      return res.json({ date, slots: [], message: 'This date is outside the booking window' });
    }

    const hours = profile.workingHours.find((h) => h.day === dayOfWeek(date));
    if (!hours || !hours.isOpen) {
      return res.json({ date, slots: [], message: 'Closed on this day' });
    }

    let duration = profile.slotDurationMinutes;
    if (serviceId) {
      if (!mongoose.isValidObjectId(serviceId)) return res.status(404).json({ message: 'Service not found' });
      const service = await Service.findOne({ _id: serviceId, barber: barberId, isActive: true });
      if (!service) return res.status(404).json({ message: 'Service not found' });
      duration = service.durationMinutes;
    }

    const appointments = await Appointment.find({
      barber: barberId,
      date,
      status: { $in: ACTIVE },
    }).select('startTime endTime');

    const slots = generateSlots({
      openTime: hours.openTime,
      closeTime: hours.closeTime,
      durationMinutes: duration,
      stepMinutes: profile.slotDurationMinutes,
      booked: appointments,
      blocked: profile.blockedSlots.filter((b) => b.date === date),
      earliest: earliestBookable(settings),
      date,
    });

    const allDayBlock = profile.blockedSlots.find(
      (b) => b.date === date && toMinutes(b.startTime) <= toMinutes(hours.openTime) && toMinutes(b.endTime) >= toMinutes(hours.closeTime)
    );

    return res.json({
      date,
      durationMinutes: duration,
      openTime: hours.openTime,
      closeTime: hours.closeTime,
      slots: allDayBlock ? [] : slots,
      // Time-off reasons are private to the barber (see /me/profile); this endpoint is public.
      message: allDayBlock ? 'Unavailable' : undefined,
    });
  } catch (error) {
    return next(error);
  }
};
