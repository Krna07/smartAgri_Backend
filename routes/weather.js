const express = require('express');
const router = express.Router();
const auth = require('../middleware/auth');
const Sensor = require('../models/Sensor');
const { getWeatherReport } = require('../services/weather');

// GET /api/weather — current conditions + irrigation advice for the user's farm
// Location priority: query params (lat/lon) > user profile (latitude/longitude)
router.get('/', auth, async (req, res) => {
  try {
    const latitude = parseFloat(req.query.latitude ?? req.user.latitude);
    const longitude = parseFloat(req.query.longitude ?? req.user.longitude);

    if (Number.isNaN(latitude) || Number.isNaN(longitude)) {
      return res.status(400).json({
        message: 'Farm location not set — add latitude/longitude on the Profile page.',
        locationMissing: true,
      });
    }

    const sensors = await Sensor.find({ userId: req.user._id });
    const avgSoilMoisture = sensors.length
      ? sensors.reduce((sum, s) => sum + (s.soilMoisture || 0), 0) / sensors.length
      : null;

    const report = await getWeatherReport(latitude, longitude, avgSoilMoisture);
    res.json(report);
  } catch (err) {
    res.status(502).json({ message: `Weather service unavailable: ${err.message}` });
  }
});

module.exports = router;
