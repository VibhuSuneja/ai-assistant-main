const { extractClientIp } = require("../services/deviceParser");

const rateLimitStore = new Map();
const MAX_STORE_ENTRIES = 10000;

function getWindowMs(overrideMs) {
  if (typeof overrideMs === "number" && overrideMs > 0) {
    return overrideMs;
  }
  const envVal = Number(process.env.AUTH_RATE_LIMIT_WINDOW_MS);
  return Number.isFinite(envVal) && envVal > 0 ? envVal : 15 * 60 * 1000;
}

function getMaxRequests(overrideMax) {
  if (typeof overrideMax === "number" && overrideMax > 0) {
    return overrideMax;
  }
  const envVal = Number(process.env.AUTH_RATE_LIMIT_MAX);
  if (Number.isFinite(envVal) && envVal > 0) {
    return envVal;
  }
  return process.env.NODE_ENV === "test" ? 100 : 30;
}

function pruneExpiredEntries(now) {
  if (rateLimitStore.size < MAX_STORE_ENTRIES) {
    return;
  }
  for (const [key, entry] of rateLimitStore.entries()) {
    if (entry.resetAt <= now) {
      rateLimitStore.delete(key);
    }
  }
  while (rateLimitStore.size >= MAX_STORE_ENTRIES) {
    const oldestKey = rateLimitStore.keys().next().value;
    if (oldestKey === undefined) break;
    rateLimitStore.delete(oldestKey);
  }
}

function createRateLimiter(routeKey, options = {}) {
  return (req, res, next) => {
    const now = Date.now();
    const windowMs = getWindowMs(options.windowMs);
    const maxRequests = getMaxRequests(options.max);
    const ip = extractClientIp(req);
    const key = `${ip}:${routeKey}`;

    let entry = rateLimitStore.get(key);
    if (!entry || entry.resetAt <= now) {
      pruneExpiredEntries(now);
      entry = { count: 0, resetAt: now + windowMs };
      rateLimitStore.set(key, entry);
    }

    entry.count += 1;

    if (entry.count > maxRequests) {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((entry.resetAt - now) / 1000)
      );
      res.setHeader("Retry-After", String(retryAfterSeconds));
      return res.status(429).json({
        code: "RATE_LIMITED",
        message: "Too many requests. Please try again later.",
        retryAfterSeconds,
      });
    }

    next();
  };
}

function __resetRateLimitStore() {
  rateLimitStore.clear();
}

module.exports = {
  createRateLimiter,
  __resetRateLimitStore,
};
