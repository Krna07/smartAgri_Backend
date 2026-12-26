const express = require('express');
const router  = express.Router();
const Sensor  = require('../models/Sensor');
const SensorHistory = require('../models/SensorHistory');
const auth    = require('../middleware/auth');
const { createNotification } = require('./notifications');

// GET all sensors for logged-in user
router.get('/', auth, async (req, res) => {
  try {
    const sensors = await Sensor.find({ userId: req.user._id }).sort({ lastUpdated: -1 });
    res.json(sensors);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// GET /history/:sensorId — last 24h readings for chart
router.get('/history/:sensorId', auth, async (req, res) => {
  try {
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const history = await SensorHistory.find({
      userId:    req.user._id,
      sensorId:  req.params.sensorId,
      timestamp: { $gte: since },
    }).sort({ timestamp: 1 }).limit(200);
    res.json(history);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// POST /update — from IoT hardware or simulator
router.post('/update', async (req, res) => {
  try {
    const { sensorId, soilMoisture, temperature, humidity, userId, plantRow, isDemo } = req.body;
    if (!userId)   return res.status(400).json({ message: 'userId required' });
    if (!sensorId) return res.status(400).json({ message: 'sensorId required' });

    const updateFields = { lastUpdated: new Date(), isActive: true };
    if (plantRow     !== undefined) updateFields.plantRow     = plantRow;
    if (temperature  !== undefined) updateFields.temperature  = temperature;
    if (humidity     !== undefined) updateFields.humidity     = humidity;
    if (soilMoisture !== undefined) updateFields.soilMoisture = soilMoisture;
    updateFields.isDemo = isDemo !== undefined ? isDemo : false;

    const sensor = await Sensor.findOneAndUpdate(
      { userId, sensorId },
      updateFields,
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    // Save to history
    await SensorHistory.create({
      userId, sensorId,
      plantRow:     sensor.plantRow,
      soilMoisture: soilMoisture ?? sensor.soilMoisture,
      temperature:  temperature  ?? sensor.temperature,
      humidity:     humidity     ?? sensor.humidity,
    });

    // Mark user as having real hardware
    if (isDemo === false || isDemo === 'false') {
      const User = require('../models/User');
      await User.findByIdAndUpdate(userId, { hasHardware: true });
    }

    const io = req.app.get('io');
    io.to(`user_${userId}`).emit('sensorUpdate', sensor);

    // Low moisture alert — uses per-sensor threshold (default 30%)
    const threshold = sensor.moistureThreshold ?? 30;
    if (soilMoisture !== undefined && soilMoisture < threshold) {
      const alertMsg = `Low soil moisture in ${sensor.plantRow} (${soilMoisture}%)`;
      io.to(`user_${userId}`).emit('irrigationAlert', {
        plantRow: sensor.plantRow, soilMoisture, message: alertMsg,
      });
      await createNotification(io, userId, {
        message: alertMsg, type: 'warning', plantRow: sensor.plantRow,
      });
    }

    res.json(sensor);
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

// GET /export/:sensorId — download available history (up to 7 days) as CSV
router.get('/export/:sensorId', auth, async (req, res) => {
  try {
    const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const history = await SensorHistory.find({
      userId:    req.user._id,
      sensorId:  req.params.sensorId,
      timestamp: { $gte: since },
    }).sort({ timestamp: 1 });

    const sensor = await Sensor.findOne({ userId: req.user._id, sensorId: req.params.sensorId });
    const plantRow = sensor?.plantRow || req.params.sensorId;

    if (history.length === 0) {
      // Return a CSV with just headers and a note
      const csv = [
        `# No data available for ${plantRow} in the last 7 days`,
        '"Timestamp","Plant Row","Soil Moisture (%)","Temperature (°C)","Humidity (%)"',
      ].join('\n');
      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', `attachment; filename="${req.params.sensorId}_history.csv"`);
      return res.send(csv);
    }

    const firstDate = new Date(history[0].timestamp).toLocaleDateString();
    const lastDate  = new Date(history[history.length - 1].timestamp).toLocaleDateString();

    const rows = [
      `# ${plantRow} — sensor history from ${firstDate} to ${lastDate} (${history.length} readings)`,
      '"Timestamp","Plant Row","Soil Moisture (%)","Temperature (°C)","Humidity (%)"',
      ...history.map(h => [
        new Date(h.timestamp).toISOString(),
        h.plantRow,
        h.soilMoisture,
        h.temperature,
        h.humidity,
      ].map(v => `"${v}"`).join(',')),
    ];

    const csv = rows.join('\n');
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="${req.params.sensorId}_history.csv"`);
    res.send(csv);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// PATCH /:sensorId/threshold — update moisture threshold for a sensor
router.patch('/:sensorId/threshold', auth, async (req, res) => {
  try {
    const { threshold } = req.body;
    if (threshold === undefined || threshold < 0 || threshold > 100)
      return res.status(400).json({ message: 'threshold must be 0-100' });
    const sensor = await Sensor.findOneAndUpdate(
      { userId: req.user._id, sensorId: req.params.sensorId },
      { moistureThreshold: threshold },
      { new: true }
    );
    if (!sensor) return res.status(404).json({ message: 'Sensor not found' });
    res.json(sensor);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
