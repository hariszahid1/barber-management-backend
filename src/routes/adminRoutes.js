const express = require('express');
const {
  dashboard,
  listUsers,
  setUserActive,
  listAppointments,
  setBarberApproval,
  listBarberProfiles,
} = require('../controllers/adminController');
const { protect, authorize } = require('../middleware/auth');

const router = express.Router();

router.use(protect, authorize('admin'));

router.get('/dashboard', dashboard);
router.get('/users', listUsers);
router.patch('/users/:id/active', setUserActive);
router.get('/appointments', listAppointments);
router.get('/barbers', listBarberProfiles);
router.patch('/barbers/:id/approval', setBarberApproval);

module.exports = router;
