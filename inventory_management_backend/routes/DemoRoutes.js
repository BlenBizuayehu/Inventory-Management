// routes/DemoRoutes.js - entry to the live demo (config/demo.js, docs/DEMO.md).
//
// POST /api/demo/session issues a short-lived token for the shared demo visitor account. It
// exists only on a DEMO_MODE deployment (404 elsewhere), takes no credentials, and is limited
// per client IP. The visitor account is an admin of the demo database only; what it may change
// is limited by middleware/demoGuard.js.
const express = require('express');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { isDemoMode, DEMO_VISITOR_USERNAME, demoTokenLifetime } = require('../config/demo');

const router = express.Router();

const WINDOW_MS = 15 * 60 * 1000;
const maxSessions = () => Number(process.env.DEMO_SESSION_MAX) || 30;
const hits = new Map(); // ip -> { count, resetAt }

const sessionLimiter = (req, res, next) => {
  const now = Date.now();
  let entry = hits.get(req.ip);
  if (!entry || entry.resetAt <= now) entry = { count: 0, resetAt: now + WINDOW_MS };
  entry.count += 1;
  hits.set(req.ip, entry);
  if (entry.count > maxSessions()) {
    res.set('Retry-After', String(Math.ceil((entry.resetAt - now) / 1000)));
    return res.status(429).json({ success: false, error: 'Too many demo sessions from this address. Please try again later.' });
  }
  next();
};
sessionLimiter.reset = () => hits.clear();

// Outside demo mode the demo API does not exist.
router.use((req, res, next) => {
  if (!isDemoMode()) return res.status(404).json({ success: false, error: 'Not found' });
  next();
});

router.get('/status', (req, res) => {
  res.status(200).json({ success: true, demo: true });
});

router.post('/session', sessionLimiter, async (req, res) => {
  try {
    const user = await User.findOne({ username: DEMO_VISITOR_USERNAME, isDemo: true }).select('-passwordHash');
    if (!user) {
      return res.status(503).json({ success: false, error: 'The demo is being prepared. Please try again in a few minutes.' });
    }
    const token = jwt.sign({ id: user._id, role: user.role, demo: true }, process.env.JWT_SECRET, { expiresIn: demoTokenLifetime() });
    res.status(200).json({ success: true, token, data: user.toObject() });
  } catch (err) {
    res.status(500).json({ success: false, error: 'Could not start a demo session.' });
  }
});

router.sessionLimiter = sessionLimiter;
module.exports = router;
