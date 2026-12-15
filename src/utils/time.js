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

const generateSlots = ({ openTime, closeTime, durationMinutes, booked = [], blocked = [] }) => {
  const slots = [];
  let cursor = toMinutes(openTime);
  const end = toMinutes(closeTime);

  while (cursor + durationMinutes <= end) {
    const startTime = toTimeString(cursor);
    const endTime = toTimeString(cursor + durationMinutes);

    const isBooked = booked.some((b) => rangesOverlap(startTime, endTime, b.startTime, b.endTime));
    const isBlocked = blocked.some((b) => rangesOverlap(startTime, endTime, b.startTime, b.endTime));

    slots.push({
      startTime,
      endTime,
      available: !isBooked && !isBlocked,
    });

    cursor += durationMinutes;
  }

  return slots;
};

module.exports = {
  toMinutes,
  toTimeString,
  rangesOverlap,
  addMinutes,
  generateSlots,
};
