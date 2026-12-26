const express = require('express');
const router  = express.Router();
const IrrigationLog = require('../models/IrrigationLog');
const Sensor  = require('../models/Sensor');
const auth    = require('../middleware/auth');
const { getWeatherReport } = require('../services/weather');

// Assumed flow rate for a typical drip/sprinkler: 2 litres per minute
const FLOW_RATE_LPM = 2;

// GET /status?userId=xxx — ESP32 polls this
router.get('/status', async (req, res) => {
  try {
    const { userId } = req.query;
    if (!userId) return res.status(400).json({ message: 'userId required' });
    const active = await IrrigationLog.findOne({ userId, status: 'in-progress' });
    res.json({ irrigating: !!active, plantRow: active?.plantRow || null });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// POST /start — weather-aware
router.post('/start', auth, async (req, res) => {
  try {
    const { plantRow, duration, triggeredBy, force } = req.body;
    const sensor = await Sensor.findOne({ userId: req.user._id, plantRow });

    if (!force) {
      try {
        const lat = parseFloat(req.user.latitude);
        const lon = parseFloat(req.user.longitude);
        if (!Number.isNaN(lat) && !Number.isNaN(lon)) {
          const sensors = await Sensor.find({ userId: req.user._id });
          const avgMoisture = sensors.length
            ? sensors.reduce((sum, s) => sum + (s.soilMoisture || 0), 0) / sensors.length
            : null;
          const { advice } = await getWeatherReport(lat, lon, avgMoisture);
          if (advice.decision === 'postpone') {
            return res.status(409).json({ message: advice.reason, advice, postponed: true });
          }
        }
      } catch (weatherErr) {
        console.warn('Weather check skipped:', weatherErr.message);
      }
    }

    const waterUsedLitres = Math.round(duration * FLOW_RATE_LPM * 10) / 10;

    const log = await IrrigationLog.create({
      userId:             req.user._id,
      plantRow,
      duration,
      triggerType:        'manual',
      triggeredBy:        triggeredBy || 'User',
      soilMoistureBefore: sensor?.soilMoisture,
      weatherAdvice:      force ? 'forced (user override)' : undefined,
      waterUsedLitres,
      status:             'in-progress',
    });

    req.app.get('io').to(`user_${req.user._id}`).emit('irrigationStarted', { plantRow, duration, logId: log._id });

    setTimeout(async () => {
      await IrrigationLog.findByIdAndUpdate(log._id, { status: 'completed' });
      req.app.get('io').to(`user_${req.user._id}`).emit('irrigationCompleted', { plantRow, logId: log._id });
    }, duration * 60 * 1000);

    res.json(log);
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

// GET /history
router.get('/history', auth, async (req, res) => {
  try {
    const logs = await IrrigationLog.find({ userId: req.user._id }).sort({ timestamp: -1 }).limit(50);
    res.json(logs);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// GET /usage — weekly & monthly water usage summary
router.get('/usage', auth, async (req, res) => {
  try {
    const now       = new Date();
    const weekAgo   = new Date(now - 7  * 24 * 60 * 60 * 1000);
    const monthAgo  = new Date(now - 30 * 24 * 60 * 60 * 1000);

    const [weekLogs, monthLogs] = await Promise.all([
      IrrigationLog.find({ userId: req.user._id, timestamp: { $gte: weekAgo },  status: 'completed' }),
      IrrigationLog.find({ userId: req.user._id, timestamp: { $gte: monthAgo }, status: 'completed' }),
    ]);

    const sum = logs => logs.reduce((t, l) => t + (l.waterUsedLitres || l.duration * FLOW_RATE_LPM), 0);

    // Per-row breakdown for the month
    const byRow = {};
    for (const log of monthLogs) {
      if (!byRow[log.plantRow]) byRow[log.plantRow] = { litres: 0, cycles: 0 };
      byRow[log.plantRow].litres += log.waterUsedLitres || log.duration * FLOW_RATE_LPM;
      byRow[log.plantRow].cycles += 1;
    }

    // Daily usage for last 7 days (for chart)
    const daily = {};
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now);
      d.setDate(d.getDate() - i);
      daily[d.toLocaleDateString('en-CA')] = 0; // YYYY-MM-DD
    }
    for (const log of weekLogs) {
      const key = new Date(log.timestamp).toLocaleDateString('en-CA');
      if (key in daily) daily[key] += log.waterUsedLitres || log.duration * FLOW_RATE_LPM;
    }

    res.json({
      week:  { litres: Math.round(sum(weekLogs)  * 10) / 10, cycles: weekLogs.length },
      month: { litres: Math.round(sum(monthLogs) * 10) / 10, cycles: monthLogs.length },
      byRow: Object.entries(byRow).map(([plantRow, v]) => ({ plantRow, ...v, litres: Math.round(v.litres * 10) / 10 })),
      daily: Object.entries(daily).map(([date, litres]) => ({ date, litres: Math.round(litres * 10) / 10 })),
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
