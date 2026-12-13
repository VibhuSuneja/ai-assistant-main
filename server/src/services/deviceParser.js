const { hashTelemetry } = require("./cryptoService");

function normalizeIp(rawIp) {
  if (typeof rawIp !== "string") return "unknown";
  let ip = rawIp.trim();
  if (!ip) return "unknown";
  if (ip.startsWith("::ffff:")) {
    ip = ip.slice(7);
  }
  return ip.slice(0, 64);
}

function extractClientIp(req) {
  if (!req || typeof req !== "object") {
    return "unknown";
  }

  if (typeof req.ip === "string" && req.ip.trim().length > 0) {
    const normalized = normalizeIp(req.ip);
    if (normalized !== "unknown") return normalized;
  }

  const remoteAddress =
    (req.socket && req.socket.remoteAddress) ||
    (req.connection && req.connection.remoteAddress);

  if (typeof remoteAddress === "string" && remoteAddress.trim().length > 0) {
    const normalized = normalizeIp(remoteAddress);
    if (normalized !== "unknown") return normalized;
  }

  const forwarded = req.headers && req.headers["x-forwarded-for"];
  if (typeof forwarded === "string" && forwarded.trim().length > 0) {
    const first = forwarded.split(",")[0];
    const normalized = normalizeIp(first);
    if (normalized !== "unknown") return normalized;
  } else if (Array.isArray(forwarded) && forwarded.length > 0) {
    const first = String(forwarded[0]).split(",")[0];
    const normalized = normalizeIp(first);
    if (normalized !== "unknown") return normalized;
  }

  return "unknown";
}

function detectBrowser(ua) {
  if (!ua) return "Unknown";
  if (/Edg\//i.test(ua) || /Edge\//i.test(ua)) return "Edge";
  if (/OPR\//i.test(ua) || /Opera/i.test(ua)) return "Opera";
  if (/PostmanRuntime/i.test(ua)) return "Postman/API";
  if (/curl\/|axios\/|undici|node-fetch|python-requests/i.test(ua)) {
    return "API Client";
  }
  if (/Chrome\/|CriOS\//i.test(ua)) return "Chrome";
  if (/Firefox\/|FxiOS\//i.test(ua)) return "Firefox";
  if (/Safari\//i.test(ua) && !/Chrome|Chromium/i.test(ua)) return "Safari";
  return "Unknown";
}

function detectOs(ua) {
  if (!ua) return "Unknown";
  if (/iPhone|iPad|iPod/i.test(ua)) return "iOS";
  if (/Android/i.test(ua)) return "Android";
  if (/Windows/i.test(ua)) return "Windows";
  if (/Mac OS X|Macintosh/i.test(ua)) return "macOS";
  if (/Linux|X11/i.test(ua)) return "Linux";
  return "Unknown";
}

function detectDeviceType(ua, browser) {
  if (browser === "Postman/API" || browser === "API Client") {
    return "api";
  }
  if (!ua) return "unknown";
  if (/iPad|Tablet|PlayBook|Silk/i.test(ua)) return "tablet";
  if (/Android/i.test(ua) && !/Mobile/i.test(ua)) return "tablet";
  if (/Mobile|iPhone|iPod|Android.*Mobile|Windows Phone/i.test(ua)) {
    return "mobile";
  }
  if (browser !== "Unknown" || detectOs(ua) !== "Unknown") {
    return "desktop";
  }
  return "unknown";
}

function sanitizeDeviceLabel(customLabel) {
  if (typeof customLabel !== "string") return "";
  return customLabel
    .replace(/[\x00-\x1f\x7f<>]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
}

function parseDeviceInfo(userAgent, customDeviceLabel) {
  const rawUa = typeof userAgent === "string" ? userAgent.trim() : "";
  const browser = detectBrowser(rawUa);
  const os = detectOs(rawUa);
  const deviceType = detectDeviceType(rawUa, browser);

  let parsedSummary = "Unknown Device";
  if (browser !== "Unknown" && os !== "Unknown") {
    parsedSummary = `${browser} on ${os}`;
  } else if (browser !== "Unknown") {
    parsedSummary = browser;
  } else if (os !== "Unknown") {
    parsedSummary = `${os} Device`;
  } else if (deviceType === "api") {
    parsedSummary = "API Client";
  }

  const sanitizedCustom = sanitizeDeviceLabel(customDeviceLabel);
  const deviceLabel = sanitizedCustom
    ? `${sanitizedCustom} (${parsedSummary})`.slice(0, 80)
    : parsedSummary;

  const normalizedUa = rawUa.toLowerCase().replace(/\s+/g, " ").slice(0, 300);
  const deviceFingerprint = hashTelemetry(
    `${browser}|${os}|${deviceType}|${normalizedUa}`
  );

  return {
    browser,
    os,
    deviceType,
    deviceLabel,
    deviceFingerprint,
  };
}

module.exports = {
  extractClientIp,
  parseDeviceInfo,
};
