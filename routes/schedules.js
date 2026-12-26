const express  = require('express');
const router   = express.Router();
const auth     = require('../middleware/auth');
const IrrigationSchedule = require('../models/IrrigationSchedule');

// GET all schedules for user
router.get('/', auth, async (req, res) => {
  try {
    const schedules = await IrrigationSchedule.find({ userId: req.user._id }).sort({ hour: 1, minute: 1 });
    res.json(schedules);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// POST — create schedule
router.post('/', auth, async (req, res) => {
  try {
    const { plantRow, hour, minute, duration } = req.body;
    if (!plantRow) return res.status(400).json({ message: 'plantRow required' });
    const s = await IrrigationSchedule.create({
      userId: req.user._id, plantRow,
      hour: parseInt(hour), minute: parseInt(minute), duration: parseInt(duration),
    });
    res.status(201).json(s);
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

// PATCH /:id — toggle enabled or update
router.patch('/:id', auth, async (req, res) => {
  try {
    const s = await IrrigationSchedule.findOneAndUpdate(
      { _id: req.params.id, userId: req.user._id },
      req.body,
      { new: true }
    );
    if (!s) return res.status(404).json({ message: 'Not found' });
    res.json(s);
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

// DELETE /:id
router.delete('/:id', auth, async (req, res) => {
  try {
    await IrrigationSchedule.findOneAndDelete({ _id: req.params.id, userId: req.user._id });
    res.json({ message: 'Deleted' });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
