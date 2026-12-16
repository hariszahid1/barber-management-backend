const mongoose = require('mongoose');

const workingHoursSchema = new mongoose.Schema(
  {
    day: {
      type: Number, // 0 = Sunday ... 6 = Saturday
      required: true,
      min: 0,
      max: 6,
    },
    isOpen: { type: Boolean, default: true },
    openTime: { type: String, default: '09:00' }, // HH:mm
    closeTime: { type: String, default: '18:00' },
  },
  { _id: false }
);

const blockedSlotSchema = new mongoose.Schema(
  {
    date: { type: String, required: true }, // YYYY-MM-DD
    startTime: { type: String, required: true },
    endTime: { type: String, required: true },
    reason: { type: String, default: 'Unavailable' },
  },
  { _id: true }
);

const barberProfileSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true,
    },
    shopName: { type: String, required: true, trim: true },
    bio: { type: String, default: '', trim: true },
    address: { type: String, default: '', trim: true },
    city: { type: String, default: '', trim: true },
    specialties: [{ type: String, trim: true }],
    slotDurationMinutes: { type: Number, default: 30, min: 15, max: 180 },
    workingHours: {
      type: [workingHoursSchema],
      default: () =>
        [1, 2, 3, 4, 5, 6].map((day) => ({
          day,
          isOpen: true,
          openTime: '09:00',
          closeTime: '18:00',
        })),
    },
    blockedSlots: { type: [blockedSlotSchema], default: [] },
    // When false, new bookings arrive as 'pending' and the barber accepts/rejects them
    autoConfirm: { type: Boolean, default: true },
    isApproved: { type: Boolean, default: true },
  },
  { timestamps: true }
);

module.exports = mongoose.model('BarberProfile', barberProfileSchema);
