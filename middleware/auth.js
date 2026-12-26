const jwt = require('jsonwebtoken');
const User = require('../models/User');

const JWT_SECRET = process.env.JWT_SECRET || 'smartagri_secret_key';

module.exports = async (req, res, next) => {
  // Accept token from Authorization header OR ?token= query param (needed for file downloads)
  const header = req.headers.authorization;
  const token  = (header && header.startsWith('Bearer '))
    ? header.split(' ')[1]
    : req.query.token;

  if (!token) {
    return res.status(401).json({ message: 'No token provided' });
  }
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    req.user = await User.findById(decoded.id).select('-password');
    if (!req.user) return res.status(401).json({ message: 'User not found' });
    next();
  } catch {
    res.status(401).json({ message: 'Invalid token' });
  }
};
