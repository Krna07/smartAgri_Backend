const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const userSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  password: { type: String, required: true, minlength: 6 },
  farmName: { type: String, default: 'My Farm' },
  latitude:  { type: Number, min: -90, max: 90 },
  longitude: { type: Number, min: -180, max: 180 },
  hasHardware: { type: Boolean, default: false },
  pushSubscription: { type: String, default: null },  // Web Push subscription JSON
  createdAt: { type: Date, default: Date.now }
});

userSchema.pre('save', async function (next) {
  if (!this.isModified('password')) return next();
  this.password = await bcrypt.hash(this.password, 10);
  next();
});

userSchema.methods.comparePassword = function (plain) {
  return bcrypt.compare(plain, this.password);
};

module.exports = mongoose.model('User', userSchema);
