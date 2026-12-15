const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    password: { type: String, required: true, minlength: 6, select: false },
    phone: { type: String, trim: true, default: '' },
    role: {
      type: String,
      enum: ['customer', 'barber', 'admin'],
      default: 'customer',
    },
    isActive: { type: Boolean, default: true },
    // active | inactive | suspended. isActive stays the flag auth checks.
    status: {
      type: String,
      enum: ['active', 'inactive', 'suspended'],
      default: 'active',
    },
    statusReason: { type: String, default: '', trim: true },
  },
  { timestamps: true }
);

userSchema.pre('save', async function hashPassword(next) {
  if (!this.isModified('password')) return next();
  this.password = await bcrypt.hash(this.password, 10);
  return next();
});

userSchema.methods.accountStatus = function accountStatus() {
  if (this.isActive) return 'active';
  return this.status === 'suspended' ? 'suspended' : 'inactive';
};

userSchema.methods.matchPassword = async function matchPassword(enteredPassword) {
  return bcrypt.compare(enteredPassword, this.password);
};

module.exports = mongoose.model('User', userSchema);
