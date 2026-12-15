const express = require('express');
const {
  bookAppointment,
  myAppointments,
  updateStatus,
  reschedule,
} = require('../controllers/appointmentController');
const { protect, authorize } = require('../middleware/auth');

const router = express.Router();

router.use(protect);

router.post('/', authorize('customer'), bookAppointment);
router.get('/mine', myAppointments);
router.patch('/:id/status', updateStatus);
router.patch('/:id/reschedule', reschedule);

module.exports = router;
