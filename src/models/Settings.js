const mongoose = require('mongoose');

// Single platform-wide settings document (key: 'platform')
const settingsSchema = new mongoose.Schema(
  {
    key: { type: String, default: 'platform', unique: true },
    platformName: { type: String, default: 'ClipBook', trim: true, maxlength: 60 },
    currency: { type: String, default: 'PKR', trim: true, uppercase: true, maxlength: 5 },
    bookingWindowDays: { type: Number, default: 30, min: 1, max: 365 },
    minBookingNoticeMinutes: { type: Number, default: 30, min: 0, max: 10080 },
    cancellationCutoffHours: { type: Number, default: 2, min: 0, max: 168 },
    requireBarberApproval: { type: Boolean, default: false },
    allowBarberRegistration: { type: Boolean, default: true },
    allowCustomerRegistration: { type: Boolean, default: true },
  },
  { timestamps: true }
);

settingsSchema.statics.get = async function getSettings() {
  return this.findOneAndUpdate(
    { key: 'platform' },
    { $setOnInsert: { key: 'platform' } },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );
};

module.exports = mongoose.model('Settings', settingsSchema);
