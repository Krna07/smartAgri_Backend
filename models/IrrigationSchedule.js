const mongoose = require('mongoose');

const scheduleSchema = new mongoose.Schema({
  userId:   { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  plantRow: { type: String, required: true },
  hour:     { type: Number, required: true, min: 0, max: 23 },   // 0-23
  minute:   { type: Number, required: true, min: 0, max: 59 },   // 0-59
  duration: { type: Number, required: true, min: 1, max: 60 },   // minutes
  enabled:  { type: Boolean, default: true },
  createdAt:{ type: Date, default: Date.now },
});

scheduleSchema.index({ userId: 1 });

module.exports = mongoose.model('IrrigationSchedule', scheduleSchema);
