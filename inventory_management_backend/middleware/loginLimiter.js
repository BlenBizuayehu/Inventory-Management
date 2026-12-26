// Small in-memory limiter for failed logins (per client IP and username).
// It resets on restart and is per instance, which is enough to slow down password
// guessing against this single-instance deployment without adding a dependency.

const WINDOW_MS = Number(process.env.LOGIN_WINDOW_MS) || 15 * 60 * 1000;
const MAX_FAILURES = Number(process.env.LOGIN_MAX_FAILURES) || 10;

const failures = new Map(); // key -> { count, resetAt }

const keyFor = (req) => `${req.ip}|${String(req.body?.username || '').toLowerCase().slice(0, 100)}`;

const current = (key) => {
  const entry = failures.get(key);
  if (!entry) return null;
  if (entry.resetAt <= Date.now()) {
    failures.delete(key);
    return null;
  }
  return entry;
};

const loginLimiter = (req, res, next) => {
  const key = keyFor(req);
  const entry = current(key);
  if (entry && entry.count >= MAX_FAILURES) {
    res.set('Retry-After', String(Math.ceil((entry.resetAt - Date.now()) / 1000)));
    return res.status(429).json({ success: false, error: 'Too many failed login attempts. Please try again later.' });
  }
  // Count the attempt once the response is known.
  res.on('finish', () => {
    if (res.statusCode === 401) {
      const e = current(key) || { count: 0, resetAt: Date.now() + WINDOW_MS };
      e.count += 1;
      failures.set(key, e);
    } else if (res.statusCode === 200) {
      failures.delete(key);
    }
  });
  next();
};

loginLimiter.reset = () => failures.clear();

module.exports = loginLimiter;
