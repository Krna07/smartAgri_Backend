const express   = require('express');
const router    = express.Router();
const auth      = require('../middleware/auth');
const webpush   = require('web-push');
const User      = require('../models/User');

// Set VAPID details once on load
const VAPID_PUBLIC  = process.env.VAPID_PUBLIC_KEY;
const VAPID_PRIVATE = process.env.VAPID_PRIVATE_KEY;

if (VAPID_PUBLIC && VAPID_PRIVATE) {
  webpush.setVapidDetails(
    'mailto:contact@smartagri.io',
    VAPID_PUBLIC,
    VAPID_PRIVATE
  );
}

// GET /api/push/vapid-public — frontend needs this to subscribe
router.get('/vapid-public', (req, res) => {
  if (!VAPID_PUBLIC) return res.status(503).json({ message: 'Push not configured' });
  res.json({ publicKey: VAPID_PUBLIC });
});

// POST /api/push/subscribe — save subscription for this user
router.post('/subscribe', auth, async (req, res) => {
  try {
    const subscription = req.body;
    await User.findByIdAndUpdate(req.user._id, {
      pushSubscription: JSON.stringify(subscription),
    });
    res.json({ message: 'Subscribed' });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// POST /api/push/unsubscribe
router.post('/unsubscribe', auth, async (req, res) => {
  try {
    await User.findByIdAndUpdate(req.user._id, { pushSubscription: null });
    res.json({ message: 'Unsubscribed' });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// Helper — send push to a user (called from notifications helper)
async function sendPushToUser(userId, { title, body, icon = '/icon.png' }) {
  if (!VAPID_PUBLIC || !VAPID_PRIVATE) return;
  try {
    const user = await User.findById(userId).select('pushSubscription');
    if (!user?.pushSubscription) return;
    const sub = JSON.parse(user.pushSubscription);
    await webpush.sendNotification(sub, JSON.stringify({ title, body, icon }));
  } catch (err) {
    if (err.statusCode === 410) {
      // Subscription expired — clear it
      await User.findByIdAndUpdate(userId, { pushSubscription: null });
    } else {
      console.warn('Push send error:', err.message);
    }
  }
}

module.exports = router;
module.exports.sendPushToUser = sendPushToUser;
