// Small in-memory fixed-window limiter for auth endpoints (single instance).
const MAX_KEYS = 10000;
const SWEEP_EVERY_MS = 60 * 1000;

const rateLimit = ({ windowMs = 15 * 60 * 1000, max = 20, message } = {}) => {
  const hits = new Map();
  let lastSweep = 0;

  // Expired entries are removed at most once a minute, not on every new key.
  // Over the cap, only the oldest keys are dropped (Map keeps insertion
  // order), which is cheap, so memory stays bounded without full scans.
  const sweep = (now) => {
    if (now - lastSweep >= SWEEP_EVERY_MS) {
      lastSweep = now;
      hits.forEach((v, k) => v.reset < now && hits.delete(k));
    }
    while (hits.size > MAX_KEYS) hits.delete(hits.keys().next().value);
  };

  return (req, res, next) => {
    const now = Date.now();
    const key = `${req.ip}:${req.baseUrl}${req.path}`;
    const entry = hits.get(key);
    if (!entry || entry.reset < now) {
      hits.delete(key); // re-insert so insertion order follows window start
      hits.set(key, { count: 1, reset: now + windowMs });
      sweep(now);
      return next();
    }
    entry.count += 1;
    if (entry.count > max) {
      res.set('Retry-After', Math.ceil((entry.reset - now) / 1000));
      return res
        .status(429)
        .json({ message: message || 'Too many attempts, please try again later' });
    }
    return next();
  };
};

module.exports = rateLimit;
