const mongoose = require('mongoose');
const Appointment = require('../models/Appointment');
const Service = require('../models/Service');
const BarberProfile = require('../models/BarberProfile');
const User = require('../models/User');
const Settings = require('../models/Settings');
const HttpError = require('../utils/httpError');
const {
  ACTIVE,
  assertSlotBookable,
  withDayLock,
  withDayLocks,
  hoursUntil,
} = require('../services/scheduling');
const { notify, logActivity } = require('../services/events');
const { toDateTime, isValidDate } = require('../utils/time');

const populateQuery = [
  { path: 'customer', select: 'name email phone' },
  { path: 'barber', select: 'name email phone' },
  { path: 'service', select: 'name price durationMinutes' },
];

const isId = (id) => mongoose.isValidObjectId(id);

const prettyWhen = (a) => {
  const d = toDateTime(a.date, a.startTime);
  return d.toLocaleString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
};

const roleOf = (appointment, user) => {
  if (String(appointment.customer._id || appointment.customer) === String(user._id)) return 'customer';
  if (String(appointment.barber._id || appointment.barber) === String(user._id)) return 'barber';
  if (user.role === 'admin') return 'admin';
  return null;
};

const attachShopNames = async (appointments) => {
  const list = Array.isArray(appointments) ? appointments : [appointments];
  const barberIds = [...new Set(list.map((a) => String(a.barber?._id || a.barber)))];
  const profiles = await BarberProfile.find({ user: { $in: barberIds } }).select(
    'user shopName city address'
  );
  const map = new Map(profiles.map((p) => [String(p.user), p]));
  const out = list.map((a) => {
    const obj = a.toObject ? a.toObject() : a;
    const p = map.get(String(obj.barber?._id || obj.barber));
    return {
      ...obj,
      price: obj.price ?? obj.service?.price ?? null,
      shop: p ? { shopName: p.shopName, city: p.city, address: p.address } : null,
    };
  });
  return Array.isArray(appointments) ? out : out[0];
};

exports.attachShopNames = attachShopNames;

exports.bookAppointment = async (req, res, next) => {
  try {
    const { barberId, serviceId, date, startTime, notes } = req.body;

    if (!barberId || !serviceId || !date || !startTime) {
      return res.status(400).json({ message: 'barberId, serviceId, date and startTime are required' });
    }
    if (!isId(barberId) || !isId(serviceId)) {
      return res.status(400).json({ message: 'Invalid barber or service' });
    }
    if (!isValidDate(date)) return res.status(400).json({ message: 'Invalid date, expected YYYY-MM-DD' });

    const [barber, profile, service, settings] = await Promise.all([
      User.findById(barberId),
      BarberProfile.findOne({ user: barberId, isApproved: true }),
      Service.findOne({ _id: serviceId, barber: barberId, isActive: true }),
      Settings.get(),
    ]);

    if (!barber || barber.role !== 'barber' || !barber.isActive || !profile) {
      return res.status(404).json({ message: 'Barber not available' });
    }
    if (!service) return res.status(404).json({ message: 'Service not found' });

    let status = 'pending';

    const appointment = await withDayLock(barberId, date, async () => {
      // Re-read inside the lock: hours or time-off may have changed since the request started
      const current = await BarberProfile.findOne({ user: barberId, isApproved: true });
      if (!current) throw new HttpError(404, 'Barber not available');
      status = current.autoConfirm ? 'confirmed' : 'pending';
      const endTime = await assertSlotBookable({
        profile: current,
        date,
        startTime,
        durationMinutes: service.durationMinutes,
        settings,
      });
      const created = await Appointment.create({
        customer: req.user._id,
        barber: barberId,
        service: serviceId,
        date,
        startTime,
        endTime,
        price: service.price,
        status,
        notes: String(notes || '').slice(0, 500),
      });
      return created;
    });

    const when = prettyWhen(appointment);
    await Promise.all([
      notify(req.user._id, {
        type: status === 'confirmed' ? 'booking_confirmed' : 'booking_requested',
        title: status === 'confirmed' ? 'Booking confirmed' : 'Booking request sent',
        message:
          status === 'confirmed'
            ? `${service.name} at ${profile.shopName} on ${when} is confirmed.`
            : `${profile.shopName} will confirm your ${service.name} on ${when} shortly.`,
        appointment: appointment._id,
      }),
      notify(barberId, {
        type: status === 'confirmed' ? 'booking_new' : 'booking_request',
        title: status === 'confirmed' ? 'New booking' : 'New booking request',
        message: `${req.user.name} booked ${service.name} on ${when}.`,
        appointment: appointment._id,
      }),
      logActivity(req.user, 'appointment.booked', `${req.user.name} booked ${service.name} with ${profile.shopName} on ${when}`, {
        entityType: 'Appointment',
        entityId: appointment._id,
      }),
    ]);

    await appointment.populate(populateQuery);
    return res.status(201).json({ appointment: await attachShopNames(appointment) });
  } catch (error) {
    return next(error);
  }
};

exports.myAppointments = async (req, res, next) => {
  try {
    const filter =
      req.user.role === 'customer'
        ? { customer: req.user._id }
        : req.user.role === 'barber'
          ? { barber: req.user._id }
          : {};

    if (req.query.status) filter.status = String(req.query.status);

    const appointments = await Appointment.find(filter)
      .populate(populateQuery)
      .sort({ date: 1, startTime: 1 });

    return res.json({ appointments: await attachShopNames(appointments) });
  } catch (error) {
    return next(error);
  }
};

const TRANSITIONS = {
  confirmed: ['pending'],
  rejected: ['pending'],
  cancelled: ['pending', 'confirmed'],
  completed: ['confirmed'],
};

exports.updateStatus = async (req, res, next) => {
  try {
    const { status, cancelReason } = req.body;
    if (!Object.hasOwn(TRANSITIONS, status)) return res.status(400).json({ message: 'Invalid status' });

    const appointment = await Appointment.findById(req.params.id).populate(populateQuery);
    if (!appointment) return res.status(404).json({ message: 'Appointment not found' });

    const actorRole = roleOf(appointment, req.user);
    if (!actorRole) return res.status(403).json({ message: 'Not allowed to update this appointment' });

    if (!TRANSITIONS[status].includes(appointment.status)) {
      return res
        .status(400)
        .json({ message: `A ${appointment.status} appointment cannot be ${status}` });
    }

    if (status !== 'cancelled' && actorRole === 'customer') {
      return res.status(403).json({ message: 'Only the barber or an admin can set this status' });
    }

    if (status === 'completed' && toDateTime(appointment.date, appointment.startTime) > new Date()) {
      return res.status(400).json({ message: 'An appointment can only be completed after it starts' });
    }

    if (status === 'cancelled' && actorRole === 'customer') {
      const settings = await Settings.get();
      if (hoursUntil(appointment) < settings.cancellationCutoffHours) {
        return res.status(400).json({
          message: `Appointments can only be cancelled at least ${settings.cancellationCutoffHours} hour(s) in advance`,
        });
      }
    }

    appointment.status = status;
    if (status === 'cancelled' || status === 'rejected') {
      appointment.cancelledBy = actorRole;
      appointment.cancelReason = String(cancelReason || '').slice(0, 300);
    }
    await appointment.save();

    const when = prettyWhen(appointment);
    const serviceName = appointment.service?.name || 'Appointment';
    const titles = {
      confirmed: 'Booking confirmed',
      rejected: 'Booking declined',
      cancelled: 'Booking cancelled',
      completed: 'Thanks for visiting',
    };
    const byLabel = actorRole === 'admin' ? 'an administrator' : req.user.name;
    const recipients =
      actorRole === 'customer'
        ? [appointment.barber._id]
        : actorRole === 'barber'
          ? [appointment.customer._id]
          : [appointment.customer._id, appointment.barber._id];

    await Promise.all([
      notify(recipients, {
        type: `booking_${status}`,
        title: titles[status],
        message:
          status === 'completed'
            ? `${serviceName} on ${when} is marked as completed.`
            : `${serviceName} on ${when} was ${status} by ${byLabel}.${
                appointment.cancelReason ? ` Reason: ${appointment.cancelReason}` : ''
              }`,
        appointment: appointment._id,
      }),
      logActivity(req.user, `appointment.${status}`, `${req.user.name} marked ${serviceName} on ${when} as ${status}`, {
        entityType: 'Appointment',
        entityId: appointment._id,
      }),
    ]);

    return res.json({ appointment: await attachShopNames(appointment) });
  } catch (error) {
    return next(error);
  }
};

exports.reschedule = async (req, res, next) => {
  try {
    const { date, startTime } = req.body;
    if (!date || !startTime) {
      return res.status(400).json({ message: 'date and startTime are required' });
    }
    if (!isValidDate(date)) return res.status(400).json({ message: 'Invalid date, expected YYYY-MM-DD' });

    const appointment = await Appointment.findById(req.params.id).populate('service');
    if (!appointment) return res.status(404).json({ message: 'Appointment not found' });

    const actorRole = roleOf(appointment, req.user);
    if (!actorRole) return res.status(403).json({ message: 'Not allowed to reschedule this appointment' });

    if (!ACTIVE.includes(appointment.status)) {
      return res.status(400).json({ message: 'Only active appointments can be rescheduled' });
    }

    // A repeated request for the slot it already has (e.g. a client retry) is a no-op
    if (appointment.date === date && appointment.startTime === startTime) {
      await appointment.populate(populateQuery);
      return res.json({ appointment: await attachShopNames(appointment) });
    }

    const [profile, settings] = await Promise.all([
      BarberProfile.findOne({ user: appointment.barber }),
      Settings.get(),
    ]);
    if (!profile) return res.status(404).json({ message: 'Barber profile not found' });

    if (actorRole === 'customer' && hoursUntil(appointment) < settings.cancellationCutoffHours) {
      return res.status(400).json({
        message: `Appointments can only be rescheduled at least ${settings.cancellationCutoffHours} hour(s) in advance`,
      });
    }

    const oldWhen = prettyWhen(appointment);

    // Hold the original day too: the move frees that slot, and nothing may book
    // or change it until the move is final. A stale copy fails save() (VersionError).
    await withDayLocks(appointment.barber, [appointment.date, date], async () => {
      const current = await BarberProfile.findOne({ user: appointment.barber });
      if (!current) throw new HttpError(404, 'Barber profile not found');
      const endTime = await assertSlotBookable({
        profile: current,
        date,
        startTime,
        durationMinutes: appointment.service.durationMinutes,
        settings,
        excludeAppointmentId: appointment._id,
      });
      appointment.date = date;
      appointment.startTime = startTime;
      appointment.endTime = endTime;
      appointment.rescheduleCount = (appointment.rescheduleCount || 0) + 1;
      // A customer-initiated move needs fresh approval from barbers who review bookings
      if (actorRole === 'customer' && !current.autoConfirm) appointment.status = 'pending';
      await appointment.save();
    });

    const when = prettyWhen(appointment);
    const serviceName = appointment.service?.name || 'Appointment';
    const recipients =
      actorRole === 'customer'
        ? [appointment.barber]
        : actorRole === 'barber'
          ? [appointment.customer]
          : [appointment.customer, appointment.barber];

    await Promise.all([
      notify(recipients, {
        type: 'booking_rescheduled',
        title: 'Booking rescheduled',
        message: `${serviceName} moved from ${oldWhen} to ${when} by ${
          actorRole === 'admin' ? 'an administrator' : req.user.name
        }.`,
        appointment: appointment._id,
      }),
      logActivity(req.user, 'appointment.rescheduled', `${req.user.name} moved ${serviceName} from ${oldWhen} to ${when}`, {
        entityType: 'Appointment',
        entityId: appointment._id,
      }),
    ]);

    await appointment.populate(populateQuery);
    return res.json({ appointment: await attachShopNames(appointment) });
  } catch (error) {
    if (error instanceof HttpError) return res.status(error.statusCode).json({ message: error.message });
    return next(error);
  }
};
