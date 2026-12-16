const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$|^24:00$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const toMinutes = (time) => {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
};

const toTimeString = (minutes) => {
  const h = Math.floor(minutes / 60)
    .toString()
    .padStart(2, '0');
  const m = (minutes % 60).toString().padStart(2, '0');
  return `${h}:${m}`;
};

const rangesOverlap = (startA, endA, startB, endB) =>
  toMinutes(startA) < toMinutes(endB) && toMinutes(startB) < toMinutes(endA);

const addMinutes = (time, minutes) => toTimeString(toMinutes(time) + minutes);

const isValidTime = (value) => typeof value === 'string' && TIME_RE.test(value);

const isValidDate = (value) => {
  if (typeof value !== 'string' || !DATE_RE.test(value)) return false;
  const d = new Date(`${value}T00:00:00`);
  return !Number.isNaN(d.getTime()) && formatDate(d) === value;
};

// Dates are stored as local calendar dates (YYYY-MM-DD) in the server's timezone.
const formatDate = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const todayString = () => formatDate(new Date());

const dayOfWeek = (date) => new Date(`${date}T00:00:00`).getDay();

// Local Date for a calendar date + HH:mm
const toDateTime = (date, time) => {
  const d = new Date(`${date}T00:00:00`);
  d.setMinutes(toMinutes(time));
  return d;
};

const addDays = (date, days) => {
  const d = new Date(`${date}T00:00:00`);
  d.setDate(d.getDate() + days);
  return formatDate(d);
};

const generateSlots = ({
  openTime,
  closeTime,
  durationMinutes,
  stepMinutes,
  booked = [],
  blocked = [],
  earliest = null, // Date before which slots are not bookable
  date = null,
}) => {
  const slots = [];
  const step = stepMinutes || durationMinutes;
  let cursor = toMinutes(openTime);
  const end = toMinutes(closeTime);

  while (cursor + durationMinutes <= end) {
    const startTime = toTimeString(cursor);
    const endTime = toTimeString(cursor + durationMinutes);

    let reason = null;
    if (earliest && date && toDateTime(date, startTime) < earliest) reason = 'past';
    else if (blocked.some((b) => rangesOverlap(startTime, endTime, b.startTime, b.endTime)))
      reason = 'blocked';
    else if (booked.some((b) => rangesOverlap(startTime, endTime, b.startTime, b.endTime)))
      reason = 'booked';

    slots.push({ startTime, endTime, available: !reason, reason });
    cursor += step;
  }

  return slots;
};

module.exports = {
  toMinutes,
  toTimeString,
  rangesOverlap,
  addMinutes,
  isValidTime,
  isValidDate,
  formatDate,
  todayString,
  dayOfWeek,
  toDateTime,
  addDays,
  generateSlots,
};
