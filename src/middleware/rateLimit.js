// Small in-memory fixed-window limiter for auth endpoints (single instance).
const rateLimit = ({ windowMs = 15 * 60 * 1000, max = 20, message } = {}) => {
  const hits = new Map();
  return (req, res, next) => {
    const now = Date.now();
    const key = `${req.ip}:${req.baseUrl}${req.path}`;
    const entry = hits.get(key);
    if (!entry || entry.reset < now) {
      hits.set(key, { count: 1, reset: now + windowMs });
      if (hits.size > 5000) {
        hits.forEach((v, k) => v.reset < now && hits.delete(k));
      }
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
