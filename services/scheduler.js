// Auto-irrigation scheduler — checks schedules every minute via node-cron
const cron = require('node-cron');
const IrrigationSchedule = require('../models/IrrigationSchedule');
const IrrigationLog      = require('../models/IrrigationLog');
const { createNotification } = require('../routes/notifications');

function startScheduler(io) {
  // Run every minute
  cron.schedule('* * * * *', async () => {
    try {
      const now     = new Date();
      const hour    = now.getHours();
      const minute  = now.getMinutes();

      // Find all enabled schedules matching current time
      const schedules = await IrrigationSchedule.find({ enabled: true, hour, minute });

      for (const schedule of schedules) {
        try {
          // Don't double-start if already in-progress for this row
          const existing = await IrrigationLog.findOne({
            userId:   schedule.userId,
            plantRow: schedule.plantRow,
            status:   'in-progress',
          });
          if (existing) continue;

          const log = await IrrigationLog.create({
            userId:          schedule.userId,
            plantRow:        schedule.plantRow,
            duration:        schedule.duration,
            triggerType:     'scheduled',
            triggeredBy:     'Auto-Scheduler',
            waterUsedLitres: Math.round(schedule.duration * 2 * 10) / 10,
            status:          'in-progress',
          });

          io.to(`user_${schedule.userId}`).emit('irrigationStarted', {
            plantRow: schedule.plantRow,
            duration: schedule.duration,
            logId:    log._id,
          });

          await createNotification(io, schedule.userId, {
            message:  `Scheduled irrigation started for ${schedule.plantRow} (${schedule.duration} min)`,
            type:     'info',
            plantRow: schedule.plantRow,
          });

          console.log(`⏰ Scheduled irrigation: ${schedule.plantRow} for ${schedule.duration}min`);

          // Complete after duration
          setTimeout(async () => {
            await IrrigationLog.findByIdAndUpdate(log._id, { status: 'completed' });
            io.to(`user_${schedule.userId}`).emit('irrigationCompleted', {
              plantRow: schedule.plantRow, logId: log._id,
            });
            await createNotification(io, schedule.userId, {
              message:  `Scheduled irrigation completed for ${schedule.plantRow}`,
              type:     'success',
              plantRow: schedule.plantRow,
            });
          }, schedule.duration * 60 * 1000);

        } catch (err) {
          console.error(`Scheduler error for ${schedule.plantRow}:`, err.message);
        }
      }
    } catch (err) {
      console.error('Scheduler tick error:', err.message);
    }
  });

  console.log('⏰ Irrigation scheduler started');
}

module.exports = { startScheduler };
