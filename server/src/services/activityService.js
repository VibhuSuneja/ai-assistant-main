const ActivityLog = require("../models/ActivityLog");
const { getPlatformSettings } = require("../models/SystemSetting");

const SENSITIVE_KEY_NAMES = new Set([
  "password",
  "newpassword",
  "currentpassword",
  "token",
  "jti",
  "authorization",
  "secret",
  "refreshtoken",
  "passwordhistory",
  "accesstoken",
  "rawtoken",
  "apikey",
  "clientsecret",
  "new_password",
  "current_password",
  "refresh_token",
  "access_token",
  "password_history",
  "api_key",
  "client_secret",
  "raw_token",
]);

const MAX_REDACTION_DEPTH = 8;

function isSensitiveKey(key) {
  if (typeof key !== "string") return false;
  return SENSITIVE_KEY_NAMES.has(key.trim().toLowerCase());
}

function redactSensitiveDetails(value, depth = 0, seen = new WeakSet()) {
  if (value === null || value === undefined) {
    return value;
  }

  if (typeof value !== "object") {
    return value;
  }

  if (value instanceof Date) {
    return value;
  }

  if (depth > MAX_REDACTION_DEPTH) {
    return "[TRUNCATED]";
  }

  if (seen.has(value)) {
    return "[CIRCULAR]";
  }
  seen.add(value);

  if (Array.isArray(value)) {
    return value.map((item) => redactSensitiveDetails(item, depth + 1, seen));
  }

  const redacted = {};
  for (const [k, v] of Object.entries(value)) {
    if (isSensitiveKey(k)) {
      redacted[k] = "[REDACTED]";
    } else {
      redacted[k] = redactSensitiveDetails(v, depth + 1, seen);
    }
  }
  return redacted;
}

async function logActivity({
  actorId = null,
  actorEmail = null,
  actorRole = null,
  action,
  resourceType = null,
  resourceId = null,
  status = "success",
  details = {},
  ipDisplay = null,
} = {}) {
  try {
    let retentionDays = 90;
    try {
      const settings = await getPlatformSettings();
      const parsedDays = Number(settings && settings.auditRetentionDays);
      if (Number.isFinite(parsedDays) && parsedDays >= 7 && parsedDays <= 365) {
        retentionDays = parsedDays;
      }
    } catch {
      retentionDays = 90;
    }

    const now = new Date();
    const expiresAt = new Date(
      now.getTime() + retentionDays * 24 * 60 * 60 * 1000
    );

    const safeStatus = ["success", "denied", "error"].includes(status)
      ? status
      : "success";

    const sanitizedDetails =
      details && typeof details === "object"
        ? redactSensitiveDetails(details)
        : {};

    return await ActivityLog.create({
      actorId: actorId || null,
      actorEmail:
        typeof actorEmail === "string" && actorEmail.trim()
          ? actorEmail.trim().toLowerCase()
          : null,
      actorRole:
        typeof actorRole === "string" && actorRole.trim()
          ? actorRole.trim().toLowerCase()
          : null,
      action:
        typeof action === "string" && action.trim()
          ? action.trim()
          : "UNKNOWN_ACTION",
      resourceType:
        typeof resourceType === "string" && resourceType.trim()
          ? resourceType.trim()
          : null,
      resourceId:
        resourceId !== null && resourceId !== undefined
          ? String(resourceId)
          : null,
      status: safeStatus,
      details: sanitizedDetails,
      ipDisplay:
        typeof ipDisplay === "string" && ipDisplay.trim()
          ? ipDisplay.trim()
          : null,
      createdAt: now,
      expiresAt,
    });
  } catch {
    return null;
  }
}

module.exports = {
  logActivity,
  redactSensitiveDetails,
};
