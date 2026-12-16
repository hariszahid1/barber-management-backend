const express = require('express');
const {
  dashboard,
  listUsers,
  setUserActive,
  setUserStatus,
  listAppointments,
  setBarberApproval,
  listBarberProfiles,
  getSettings,
  updateSettings,
  listActivity,
} = require('../controllers/adminController');
const { protect, authorize } = require('../middleware/auth');

const router = express.Router();

router.use(protect, authorize('admin'));

router.get('/dashboard', dashboard);
router.get('/users', listUsers);
router.patch('/users/:id/active', setUserActive);
router.patch('/users/:id/status', setUserStatus);
router.get('/appointments', listAppointments);
router.get('/barbers', listBarberProfiles);
router.patch('/barbers/:id/approval', setBarberApproval);
router.get('/settings', getSettings);
router.put('/settings', updateSettings);
router.get('/activity', listActivity);

module.exports = router;
