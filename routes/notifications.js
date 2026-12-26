const express = require('express');
const router  = express.Router();
const auth    = require('../middleware/auth');
const Notification = require('../models/Notification');

// Lazy-load push to avoid circular dependency at startup
const getPush = () => {
  try { return require('./push').sendPushToUser; } catch { return null; }
};

// Helper used by server.js and sensors.js to create + emit a notification
async function createNotification(io, userId, { message, type = 'info', plantRow }) {
  const uid = String(userId);
  const n = await Notification.create({ userId: uid, message, type, plantRow });

  // Keep max 100 per user — delete oldest beyond that
  const count = await Notification.countDocuments({ userId: uid });
  if (count > 100) {
    const oldest = await Notification.find({ userId: uid })
      .sort({ timestamp: 1 })
      .limit(count - 100)
      .select('_id');
    await Notification.deleteMany({ _id: { $in: oldest.map(o => o._id) } });
  }

  if (io) io.to(`user_${uid}`).emit('newNotification', toClient(n));

  // Send Web Push for warning/error types
  if (type === 'warning' || type === 'error') {
    try {
      await getPush()(userId, {
        title: type === 'warning' ? '⚠️ SmartAgri Alert' : '🔴 SmartAgri Error',
        body:  message,
      });
    } catch (e) { /* push failure never blocks */ }
  }

  return n;
}

function toClient(n) {
  return {
    id:        n._id,
    message:   n.message,
    type:      n.type,
    plantRow:  n.plantRow,
    timestamp: n.timestamp,
    read:      n.read,
  };
}

// GET /api/notifications
router.get('/', auth, async (req, res) => {
  try {
    const list = await Notification.find({ userId: req.user._id })
      .sort({ timestamp: -1 })
      .limit(100);
    res.json(list.map(toClient));
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// POST /api/notifications
router.post('/', auth, async (req, res) => {
  try {
    const n = await createNotification(
      req.app.get('io'),
      req.user._id,
      { message: req.body.message, type: req.body.type, plantRow: req.body.plantRow }
    );
    res.json(toClient(n));
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// PATCH /api/notifications/:id/read
router.patch('/:id/read', auth, async (req, res) => {
  try {
    const n = await Notification.findOneAndUpdate(
      { _id: req.params.id, userId: req.user._id },
      { read: true },
      { new: true }
    );
    if (!n) return res.status(404).json({ message: 'Not found' });
    res.json(toClient(n));
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// PATCH /api/notifications/read-all
router.patch('/read-all', auth, async (req, res) => {
  try {
    await Notification.updateMany({ userId: req.user._id, read: false }, { read: true });
    res.json({ message: 'All marked as read' });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// DELETE /api/notifications — clear all
router.delete('/', auth, async (req, res) => {
  try {
    await Notification.deleteMany({ userId: req.user._id });
    res.json({ message: 'Cleared' });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
module.exports.createNotification = createNotification;
