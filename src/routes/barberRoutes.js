const express = require('express');
const {
  listBarbers,
  getBarber,
  getMyProfile,
  updateMyProfile,
  addBlockedSlot,
  removeBlockedSlot,
  getAvailability,
} = require('../controllers/barberController');
const { protect, authorize } = require('../middleware/auth');

const router = express.Router();

router.get('/', listBarbers);
router.get('/me/profile', protect, authorize('barber'), getMyProfile);
router.put('/me/profile', protect, authorize('barber'), updateMyProfile);
router.post('/me/blocked-slots', protect, authorize('barber'), addBlockedSlot);
router.delete('/me/blocked-slots/:slotId', protect, authorize('barber'), removeBlockedSlot);
router.get('/:id/availability', getAvailability);
router.get('/:id', getBarber);

module.exports = router;
