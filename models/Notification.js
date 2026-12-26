const mongoose = require('mongoose');

const notificationSchema = new mongoose.Schema({
  userId:    { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  message:   { type: String, required: true },
  type:      { type: String, enum: ['warning', 'info', 'success', 'error'], default: 'info' },
  plantRow:  { type: String },
  read:      { type: Boolean, default: false },
  timestamp: { type: Date, default: Date.now },
});

// Keep only last 100 per user — TTL not suitable here, use count-based cleanup in route
notificationSchema.index({ userId: 1, timestamp: -1 });

module.exports = mongoose.model('Notification', notificationSchema);
