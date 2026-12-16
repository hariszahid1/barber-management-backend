const mongoose = require('mongoose');

// One document per barber per calendar day, used as an exclusive lease (see
// withDayLocks in services/scheduling.js). Every write that changes what is
// bookable on that day runs while holding it, which serialises bookings,
// reschedules and time-off on a standalone MongoDB (no multi-document
// transactions) so overlapping ranges can never both be committed.
const scheduleLockSchema = new mongoose.Schema({
  barber: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  date: { type: String, required: true },
  version: { type: Number, default: 0 }, // bumped on every release
  heldBy: { type: String, default: null },
  heldUntil: { type: Date, default: null },
});

scheduleLockSchema.index({ barber: 1, date: 1 }, { unique: true });

module.exports = mongoose.model('ScheduleLock', scheduleLockSchema);
