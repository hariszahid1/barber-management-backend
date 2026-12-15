const { validationResult } = require('express-validator');
const User = require('../models/User');
const BarberProfile = require('../models/BarberProfile');
const { generateToken } = require('../utils/token');

const formatUser = (user) => ({
  id: user._id,
  name: user.name,
  email: user.email,
  phone: user.phone,
  role: user.role,
  isActive: user.isActive,
});

exports.register = async (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ message: errors.array()[0].msg, errors: errors.array() });
    }

    const { name, email, password, phone, role, shopName, bio, city } = req.body;
    const allowedRoles = ['customer', 'barber'];
    const selectedRole = allowedRoles.includes(role) ? role : 'customer';

    const existing = await User.findOne({ email: email.toLowerCase() });
    if (existing) {
      return res.status(409).json({ message: 'Email already registered' });
    }

    if (selectedRole === 'barber' && !shopName) {
      return res.status(400).json({ message: 'Shop name is required for barbers' });
    }

    const user = await User.create({
      name,
      email,
      password,
      phone: phone || '',
      role: selectedRole,
    });

    if (selectedRole === 'barber') {
      await BarberProfile.create({
        user: user._id,
        shopName,
        bio: bio || '',
        city: city || '',
      });
    }

    const token = generateToken(user._id);
    return res.status(201).json({
      token,
      user: formatUser(user),
    });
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
    const user = await User.findOne({ email: email.toLowerCase() }).select('+password');

    if (!user || !(await user.matchPassword(password))) {
      return res.status(401).json({ message: 'Invalid email or password' });
    }

    if (!user.isActive) {
      return res.status(403).json({ message: 'Account is deactivated' });
    }

    const token = generateToken(user._id);
    return res.json({
      token,
      user: formatUser(user),
    });
  } catch (error) {
    return next(error);
  }
};

exports.getMe = async (req, res) => {
  res.json({ user: formatUser(req.user) });
};
