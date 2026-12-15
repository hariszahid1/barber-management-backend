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

const readLock = async (barber, date) => {
  try {
    return await ScheduleLock.findOneAndUpdate(
      { barber, date },
      { $setOnInsert: { version: 0 } },
      { upsert: true, new: true }
    );
  } catch (error) {
    if (error.code === 11000) return ScheduleLock.findOne({ barber, date });
    throw error;
  }
};

/**
 * Optimistic per-barber-day lock. `work` must (1) read/validate, (2) write, and
 * return { value, rollback }. The lock version is read BEFORE work runs and
 * bumped AFTER it writes; if another writer bumped it meanwhile, our write is
 * rolled back and retried, so two overlapping bookings can never both commit.
 */
const withDayLock = async (barber, date, work, attempts = 4) => {
  for (let i = 0; i < attempts; i += 1) {
    const lock = await readLock(barber, date);
    const { value, rollback } = await work();
    const bumped = await ScheduleLock.updateOne(
      { _id: lock._id, version: lock.version },
      { $inc: { version: 1 } }
    );
    if (bumped.modifiedCount === 1) return value;
    await rollback();
  }
  throw new HttpError(409, 'This time slot was just taken, please pick another');
};

// Bump without validation, used by writes that only remove availability
const bumpDayLock = async (barber, date) => {
  await readLock(barber, date);
  await ScheduleLock.updateOne({ barber, date }, { $inc: { version: 1 } });
};

const hoursUntil = (appointment) =>
  (toDateTime(appointment.date, appointment.startTime) - Date.now()) / 3600000;

module.exports = {
  ACTIVE,
  assertSlotBookable,
  withDayLock,
  bumpDayLock,
  earliestBookable,
  lastBookableDate,
  hoursUntil,
};
