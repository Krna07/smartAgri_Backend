// Sensor offline detection — runs every minute, checks all active sensors
const Sensor = require('../models/Sensor');
const { createNotification } = require('../routes/notifications');

const OFFLINE_THRESHOLD_MS = 2 * 60 * 1000; // 2 minutes

// Track which sensors already have an "offline" notification sent
// so we don't spam every minute
const offlineNotified = new Set(); // "userId_sensorId"

async function checkSensors(io) {
  try {
    const sensors = await Sensor.find({ isActive: true });
    const now = Date.now();

    for (const sensor of sensors) {
      const key = `${sensor.userId}_${sensor.sensorId}`;
      const lastUpdated = sensor.lastUpdated ? new Date(sensor.lastUpdated).getTime() : 0;
      const isOffline = (now - lastUpdated) > OFFLINE_THRESHOLD_MS;

      if (isOffline) {
        // Mark sensor as inactive in DB
        await Sensor.findByIdAndUpdate(sensor._id, { isActive: false });

        // Send notification only once per offline event
        if (!offlineNotified.has(key)) {
          offlineNotified.add(key);
          await createNotification(io, sensor.userId, {
            message:  `Sensor "${sensor.plantRow}" (${sensor.sensorId}) has gone offline — no data received for over 2 minutes.`,
            type:     'error',
            plantRow: sensor.plantRow,
          });
          // Emit socket event so dashboard badge updates
          io.to(`user_${sensor.userId}`).emit('sensorOffline', {
            sensorId: sensor.sensorId,
            plantRow: sensor.plantRow,
          });
        }
      } else {
        // Sensor is back online — clear the notified flag
        if (offlineNotified.has(key)) {
          offlineNotified.delete(key);
          await createNotification(io, sensor.userId, {
            message:  `Sensor "${sensor.plantRow}" (${sensor.sensorId}) is back online.`,
            type:     'success',
            plantRow: sensor.plantRow,
          });
        }
      }
    }
  } catch (err) {
    console.error('Sensor monitor error:', err.message);
  }
}

function startSensorMonitor(io) {
  console.log('🔍 Sensor offline monitor started (checks every 60s)');
  setInterval(() => checkSensors(io), 60 * 1000);
}

module.exports = { startSensorMonitor };
