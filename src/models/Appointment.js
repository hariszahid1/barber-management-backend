const mongoose = require('mongoose');

const appointmentSchema = new mongoose.Schema(
  {
    customer: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    barber: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    service: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Service',
      required: true,
    },
    date: { type: String, required: true, index: true }, // YYYY-MM-DD
    startTime: { type: String, required: true }, // HH:mm
    endTime: { type: String, required: true },
    status: {
      type: String,
      enum: ['pending', 'confirmed', 'rejected', 'cancelled', 'completed'],
      default: 'confirmed',
    },
    price: { type: Number, default: null }, // service price snapshot at booking time
    notes: { type: String, default: '', trim: true, maxlength: 500 },
    cancelledBy: {
      type: String,
      enum: ['customer', 'barber', 'admin', null],
      default: null,
    },
    cancelReason: { type: String, default: '' },
    rescheduleCount: { type: Number, default: 0 },
  },
  // save() refuses to overwrite a newer copy (VersionError), so two concurrent
  // status changes or reschedules of one appointment cannot both win.
  { timestamps: true, optimisticConcurrency: true }
);

// Prevent double booking for the same barber/date/startTime while active
appointmentSchema.index(
  { barber: 1, date: 1, startTime: 1 },
  {
    unique: true,
    partialFilterExpression: {
      status: { $in: ['pending', 'confirmed'] },
    },
  }
);

module.exports = mongoose.model('Appointment', appointmentSchema);
