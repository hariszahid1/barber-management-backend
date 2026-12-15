const mongoose = require('mongoose');

// One document per barber per calendar day. Every write that changes what is
// bookable on that day must bump `version`; a write whose version check fails
// is rolled back. This serialises concurrent bookings on a standalone MongoDB
// (no multi-document transactions) without double booking overlapping ranges.
const scheduleLockSchema = new mongoose.Schema({
  barber: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  date: { type: String, required: true },
  version: { type: Number, default: 0 },
});

scheduleLockSchema.index({ barber: 1, date: 1 }, { unique: true });

module.exports = mongoose.model('ScheduleLock', scheduleLockSchema);
