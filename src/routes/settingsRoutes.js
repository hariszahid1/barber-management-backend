const express = require('express');
const Settings = require('../models/Settings');
const { lastBookableDate } = require('../services/scheduling');

const router = express.Router();

// Public, non-sensitive platform settings used by the web client
router.get('/public', async (req, res, next) => {
  try {
    const s = await Settings.get();
    res.json({
      settings: {
        platformName: s.platformName,
        currency: s.currency,
        bookingWindowDays: s.bookingWindowDays,
        cancellationCutoffHours: s.cancellationCutoffHours,
        minBookingNoticeMinutes: s.minBookingNoticeMinutes,
        allowBarberRegistration: s.allowBarberRegistration,
        allowCustomerRegistration: s.allowCustomerRegistration,
        lastBookableDate: lastBookableDate(s),
      },
    });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
