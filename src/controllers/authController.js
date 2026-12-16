const { validationResult } = require('express-validator');
const User = require('../models/User');
const BarberProfile = require('../models/BarberProfile');
const Settings = require('../models/Settings');
const { generateToken } = require('../utils/token');
const { notify, logActivity } = require('../services/events');

const formatUser = (user, profile = null) => ({
  id: user._id,
  name: user.name,
  email: user.email,
  phone: user.phone,
  role: user.role,
  isActive: user.isActive,
  status: user.accountStatus(),
  createdAt: user.createdAt,
  ...(profile ? { isApproved: profile.isApproved, shopName: profile.shopName } : {}),
});

const barberProfileFor = (user) =>
  user.role === 'barber' ? BarberProfile.findOne({ user: user._id }).select('isApproved shopName') : null;

exports.register = async (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ message: errors.array()[0].msg, errors: errors.array() });
    }

    const { name, email, password, phone, role, shopName, bio, city, address } = req.body;
    const selectedRole = role === 'barber' ? 'barber' : 'customer';
    const settings = await Settings.get();

    if (selectedRole === 'barber' && !settings.allowBarberRegistration) {
      return res.status(403).json({ message: 'Barber registration is currently closed' });
    }
    if (selectedRole === 'customer' && !settings.allowCustomerRegistration) {
      return res.status(403).json({ message: 'Customer registration is currently closed' });
    }

    const existing = await User.findOne({ email: String(email).toLowerCase() });
    if (existing) {
      return res.status(409).json({ message: 'Email already registered' });
    }

    if (selectedRole === 'barber' && !String(shopName || '').trim()) {
      return res.status(400).json({ message: 'Shop name is required for barbers' });
    }

    const user = await User.create({
      name,
      email,
      password,
      phone: phone || '',
      role: selectedRole,
    });

    let profile = null;
    if (selectedRole === 'barber') {
      try {
        profile = await BarberProfile.create({
          user: user._id,
          shopName,
          bio: bio || '',
          city: city || '',
          address: address || '',
          isApproved: !settings.requireBarberApproval,
        });
      } catch (error) {
        // No transactions on a standalone MongoDB: remove the half-made account
        // so the same email can register again.
        await User.deleteOne({ _id: user._id }).catch(() => {});
        throw error;
      }
      if (!profile.isApproved) {
        const admins = await User.find({ role: 'admin', isActive: true }).select('_id');
        await notify(
          admins.map((a) => a._id),
          {
            type: 'barber_registered',
            title: 'New barber awaiting approval',
            message: `${shopName} (${name}) registered and needs review.`,
          }
        );
      }
    }

    await logActivity(user, 'user.registered', `${user.name} registered as ${selectedRole}`, {
      entityType: 'User',
      entityId: user._id,
    });

    const token = generateToken(user._id);
    return res.status(201).json({ token, user: formatUser(user, profile) });
  } catch (error) {
    return next(error);
  }
};

exports.login = async (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ message: errors.array()[0].msg });
    }

    const { email, password } = req.body;
    const user = await User.findOne({ email: String(email).toLowerCase() }).select('+password');

    if (!user || !(await user.matchPassword(password))) {
      return res.status(401).json({ message: 'Invalid email or password' });
    }

    if (!user.isActive) {
      const suspended = user.accountStatus() === 'suspended';
      return res.status(403).json({
        message: suspended
          ? `Your account has been suspended${user.statusReason ? `: ${user.statusReason}` : ''}`
          : 'Account is deactivated',
      });
    }

    const token = generateToken(user._id);
    return res.json({ token, user: formatUser(user, await barberProfileFor(user)) });
  } catch (error) {
    return next(error);
  }
};

exports.getMe = async (req, res, next) => {
  try {
    res.json({ user: formatUser(req.user, await barberProfileFor(req.user)) });
  } catch (error) {
    next(error);
  }
};

exports.updateMe = async (req, res, next) => {
  try {
    const { name, phone } = req.body;
    if (name !== undefined) {
      if (!String(name).trim()) return res.status(400).json({ message: 'Name is required' });
      req.user.name = String(name).trim();
    }
    if (phone !== undefined) req.user.phone = String(phone).trim();
    await req.user.save();
    return res.json({ user: formatUser(req.user, await barberProfileFor(req.user)) });
  } catch (error) {
    return next(error);
  }
};

exports.changePassword = async (req, res, next) => {
  try {
    const { currentPassword, newPassword } = req.body;
    if (!currentPassword || !newPassword) {
      return res.status(400).json({ message: 'Current and new password are required' });
    }
    if (String(newPassword).length < 6) {
      return res.status(400).json({ message: 'New password must be at least 6 characters' });
    }
    const user = await User.findById(req.user._id).select('+password');
    if (!(await user.matchPassword(currentPassword))) {
      return res.status(400).json({ message: 'Current password is incorrect' });
    }
    user.password = newPassword;
    await user.save();
    await logActivity(req.user, 'user.password_changed', `${req.user.name} changed their password`, {
      entityType: 'User',
      entityId: req.user._id,
    });
    return res.json({ message: 'Password updated' });
  } catch (error) {
    return next(error);
  }
};
