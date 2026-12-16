const crypto = require('crypto');
const Appointment = require('../models/Appointment');
const ScheduleLock = require('../models/ScheduleLock');
const HttpError = require('../utils/httpError');
const {
  toMinutes,
  addMinutes,
  rangesOverlap,
  isValidDate,
  isValidTime,
  dayOfWeek,
  toDateTime,
  todayString,
  addDays,
} = require('../utils/time');

const ACTIVE = ['pending', 'confirmed'];

const earliestBookable = (settings) =>
  new Date(Date.now() + (settings.minBookingNoticeMinutes || 0) * 60000);

const lastBookableDate = (settings) => addDays(todayString(), settings.bookingWindowDays);

/**
 * Validates that [startTime, startTime + durationMinutes) on `date` is a
 * published, free slot for the barber. Throws HttpError otherwise.
 * Returns the computed endTime.
 */
const assertSlotBookable = async ({
  profile,
  date,
  startTime,
  durationMinutes,
  settings,
  excludeAppointmentId = null,
}) => {
  if (!isValidDate(date)) throw new HttpError(400, 'Invalid date, expected YYYY-MM-DD');
  if (!isValidTime(startTime)) throw new HttpError(400, 'Invalid time, expected HH:mm');

  if (date > lastBookableDate(settings)) {
    throw new HttpError(
      400,
      `Bookings can be made up to ${settings.bookingWindowDays} days in advance`
    );
  }

  if (toDateTime(date, startTime) < earliestBookable(settings)) {
    throw new HttpError(400, 'This time has already passed or is too soon to book');
  }

  const hours = profile.workingHours.find((h) => h.day === dayOfWeek(date));
  if (!hours || !hours.isOpen) throw new HttpError(400, 'Barber is closed on the selected day');

  const endTime = addMinutes(startTime, durationMinutes);
  const offset = toMinutes(startTime) - toMinutes(hours.openTime);
  if (offset < 0 || toMinutes(endTime) > toMinutes(hours.closeTime)) {
    throw new HttpError(400, 'Selected time is outside working hours');
  }
  if (offset % (profile.slotDurationMinutes || 30) !== 0) {
    throw new HttpError(400, 'Selected time is not one of the published slots');
  }

  const blocked = profile.blockedSlots.filter((b) => b.date === date);
  if (blocked.some((b) => rangesOverlap(startTime, endTime, b.startTime, b.endTime))) {
    throw new HttpError(409, 'Selected time is blocked by the barber');
  }

  const filter = { barber: profile.user, date, status: { $in: ACTIVE } };
  if (excludeAppointmentId) filter._id = { $ne: excludeAppointmentId };
  const existing = await Appointment.find(filter).select('startTime endTime');
  if (existing.some((a) => rangesOverlap(startTime, endTime, a.startTime, a.endTime))) {
    throw new HttpError(409, 'This time slot is already booked');
  }

  return endTime;
};

const LEASE_MS = 15000; // a crashed holder frees the day after this
const WAIT_MS = 8000; // how long a request waits for a busy day before giving up

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const ensureLock = async (barber, date) => {
  try {
    await ScheduleLock.updateOne(
      { barber, date },
      { $setOnInsert: { version: 0 } },
      { upsert: true }
    );
  } catch (error) {
    if (error.code !== 11000) throw error; // another request created it first
  }
};

const acquireDayLock = async (barber, date, token) => {
  await ensureLock(barber, date);
  const deadline = Date.now() + WAIT_MS;
  for (;;) {
    const now = new Date();
    const taken = await ScheduleLock.updateOne(
      { barber, date, $or: [{ heldUntil: null }, { heldUntil: { $lte: now } }] },
      { $set: { heldBy: token, heldUntil: new Date(now.getTime() + LEASE_MS) } }
    );
    if (taken.modifiedCount === 1) return;
    if (Date.now() > deadline) {
      throw new HttpError(409, 'This schedule is busy right now, please try again');
    }
    await sleep(20 + Math.floor(Math.random() * 40));
  }
};

const releaseDayLock = async (barber, date, token) => {
  try {
    await ScheduleLock.updateOne(
      { barber, date, heldBy: token },
      { $set: { heldBy: null, heldUntil: null }, $inc: { version: 1 } }
    );
  } catch (error) {
    // The work already committed; the lease simply expires on its own.
    console.error('schedule lock release failed', error.message);
  }
};

/**
 * Exclusive lease on one or more barber days. `work` runs only while every
 * listed day is held, so it can read, validate and write without another
 * writer changing those days in between, and nothing has to be rolled back.
 * Days are taken in sorted order so two multi-day holders cannot deadlock.
 */
const withDayLocks = async (barber, dates, work) => {
  const days = [...new Set(dates)].sort();
  const token = crypto.randomUUID();
  const held = [];
  try {
    for (const date of days) {
      await acquireDayLock(barber, date, token);
      held.push(date);
    }
    return await work();
  } finally {
    await Promise.all(held.map((date) => releaseDayLock(barber, date, token)));
  }
};

const withDayLock = (barber, date, work) => withDayLocks(barber, [date], work);

const hoursUntil = (appointment) =>
  (toDateTime(appointment.date, appointment.startTime) - Date.now()) / 3600000;

module.exports = {
  ACTIVE,
  assertSlotBookable,
  withDayLock,
  withDayLocks,
  earliestBookable,
  lastBookableDate,
  hoursUntil,
};
