const Appointment = require('../models/Appointment');
const Service = require('../models/Service');
const BarberProfile = require('../models/BarberProfile');
const User = require('../models/User');
const { addMinutes, rangesOverlap, toMinutes } = require('../utils/time');

const ACTIVE = ['pending', 'confirmed'];

const populateQuery = [
  { path: 'customer', select: 'name email phone' },
  { path: 'barber', select: 'name email phone' },
  { path: 'service', select: 'name price durationMinutes' },
];

exports.bookAppointment = async (req, res, next) => {
  try {
    const { barberId, serviceId, date, startTime, notes } = req.body;

    if (!barberId || !serviceId || !date || !startTime) {
      return res.status(400).json({
        message: 'barberId, serviceId, date and startTime are required',
      });
    }

    if (req.user.role !== 'customer') {
      return res.status(403).json({ message: 'Only customers can book appointments' });
    }

    const barber = await User.findById(barberId);
    const profile = await BarberProfile.findOne({ user: barberId, isApproved: true });
    const service = await Service.findOne({ _id: serviceId, barber: barberId, isActive: true });

    if (!barber || barber.role !== 'barber' || !barber.isActive || !profile) {
      return res.status(404).json({ message: 'Barber not available' });
    }
    if (!service) return res.status(404).json({ message: 'Service not found' });

    const day = new Date(`${date}T00:00:00`).getDay();
    const hours = profile.workingHours.find((h) => h.day === day);
    if (!hours || !hours.isOpen) {
      return res.status(400).json({ message: 'Barber is closed on the selected day' });
    }

    const endTime = addMinutes(startTime, service.durationMinutes);
    if (
      toMinutes(startTime) < toMinutes(hours.openTime) ||
      toMinutes(endTime) > toMinutes(hours.closeTime)
    ) {
      return res.status(400).json({ message: 'Selected time is outside working hours' });
    }

    const blocked = profile.blockedSlots.filter((b) => b.date === date);
    if (blocked.some((b) => rangesOverlap(startTime, endTime, b.startTime, b.endTime))) {
      return res.status(409).json({ message: 'Selected time is blocked by the barber' });
    }

    const conflicts = await Appointment.find({
      barber: barberId,
      date,
      status: { $in: ACTIVE },
    });

    if (conflicts.some((a) => rangesOverlap(startTime, endTime, a.startTime, a.endTime))) {
      return res.status(409).json({ message: 'This time slot is already booked' });
    }

    const appointment = await Appointment.create({
      customer: req.user._id,
      barber: barberId,
      service: serviceId,
      date,
      startTime,
      endTime,
      status: 'confirmed',
      notes: notes || '',
    });

    await appointment.populate(populateQuery);
    return res.status(201).json({ appointment });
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

    if (req.query.status) filter.status = req.query.status;

    const appointments = await Appointment.find(filter)
      .populate(populateQuery)
      .sort({ date: 1, startTime: 1 });

    return res.json({ appointments });
  } catch (error) {
    return next(error);
  }
};

exports.updateStatus = async (req, res, next) => {
  try {
    const { status, cancelReason } = req.body;
    const allowed = ['confirmed', 'rejected', 'cancelled', 'completed'];
    if (!allowed.includes(status)) {
      return res.status(400).json({ message: 'Invalid status' });
    }

    const appointment = await Appointment.findById(req.params.id);
    if (!appointment) return res.status(404).json({ message: 'Appointment not found' });

    const isCustomer = String(appointment.customer) === String(req.user._id);
    const isBarber = String(appointment.barber) === String(req.user._id);
    const isAdmin = req.user.role === 'admin';

    if (!isCustomer && !isBarber && !isAdmin) {
      return res.status(403).json({ message: 'Not allowed to update this appointment' });
    }

    if (status === 'cancelled') {
      if (!ACTIVE.includes(appointment.status) && appointment.status !== 'pending') {
        return res.status(400).json({ message: 'Only active appointments can be cancelled' });
      }
      appointment.status = 'cancelled';
      appointment.cancelledBy = isAdmin ? 'admin' : isBarber ? 'barber' : 'customer';
      appointment.cancelReason = cancelReason || '';
    } else if (status === 'rejected' || status === 'confirmed' || status === 'completed') {
      if (!isBarber && !isAdmin) {
        return res.status(403).json({ message: 'Only barber/admin can set this status' });
      }
      appointment.status = status;
    }

    await appointment.save();
    await appointment.populate(populateQuery);
    return res.json({ appointment });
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

    const appointment = await Appointment.findById(req.params.id).populate('service');
    if (!appointment) return res.status(404).json({ message: 'Appointment not found' });

    const isCustomer = String(appointment.customer) === String(req.user._id);
    const isBarber = String(appointment.barber) === String(req.user._id);
    const isAdmin = req.user.role === 'admin';

    if (!isCustomer && !isBarber && !isAdmin) {
      return res.status(403).json({ message: 'Not allowed to reschedule this appointment' });
    }

    if (!ACTIVE.includes(appointment.status)) {
      return res.status(400).json({ message: 'Only active appointments can be rescheduled' });
    }

    const profile = await BarberProfile.findOne({ user: appointment.barber });
    const day = new Date(`${date}T00:00:00`).getDay();
    const hours = profile.workingHours.find((h) => h.day === day);
    if (!hours || !hours.isOpen) {
      return res.status(400).json({ message: 'Barber is closed on the selected day' });
    }

    const endTime = addMinutes(startTime, appointment.service.durationMinutes);
    if (
      toMinutes(startTime) < toMinutes(hours.openTime) ||
      toMinutes(endTime) > toMinutes(hours.closeTime)
    ) {
      return res.status(400).json({ message: 'Selected time is outside working hours' });
    }

    const conflicts = await Appointment.find({
      _id: { $ne: appointment._id },
      barber: appointment.barber,
      date,
      status: { $in: ACTIVE },
    });

    if (conflicts.some((a) => rangesOverlap(startTime, endTime, a.startTime, a.endTime))) {
      return res.status(409).json({ message: 'This time slot is already booked' });
    }

    appointment.date = date;
    appointment.startTime = startTime;
    appointment.endTime = endTime;
    await appointment.save();
    await appointment.populate(populateQuery);

    return res.json({ appointment });
  } catch (error) {
    return next(error);
  }
};
