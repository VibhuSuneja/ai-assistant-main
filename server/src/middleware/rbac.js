const { PERMISSIONS } = require("../config/rbac");
const { getPlatformSettings } = require("../models/SystemSetting");
const { logActivity } = require("../services/activityService");
const { extractClientIp } = require("../services/deviceParser");
const { maskIpAddress } = require("../services/cryptoService");

function getPermissionSet(req) {
  if (!req || !req.authz) return new Set();
  if (req.authz.permissionSet instanceof Set) {
    return req.authz.permissionSet;
  }
  if (Array.isArray(req.authz.permissions)) {
    return new Set(req.authz.permissions);
  }
  return new Set();
}

function getSafeIpDisplay(req) {
  try {
    return maskIpAddress(extractClientIp(req));
  } catch {
    return "unknown";
  }
}

function requirePermission(...requiredPermissions) {
  const required = requiredPermissions
    .flat()
    .filter((p) => typeof p === "string" && p.trim().length > 0)
    .map((p) => p.trim().toLowerCase());

  return async (req, res, next) => {
    if (!req.userId || !req.authz) {
      return res.status(401).json({
        code: "UNAUTHORIZED",
        message: "Authentication required",
      });
    }

    const permSet = getPermissionSet(req);
    const missing = required.filter((perm) => !permSet.has(perm));

    if (missing.length > 0) {
      await logActivity({
        actorId: req.userId,
        actorEmail: req.user && req.user.email ? req.user.email : null,
        actorRole: req.authz.role || (req.user && req.user.role) || null,
        action: "UNAUTHORIZED_ACCESS",
        resourceType: "route",
        resourceId: req.originalUrl || req.path || null,
        status: "denied",
        details: {
          method: req.method,
          path: req.originalUrl || req.path || null,
          requiredPermissions: required,
          missingPermissions: missing,
        },
        ipDisplay: getSafeIpDisplay(req),
      });

      return res.status(403).json({
        code: "FORBIDDEN",
        message: "You do not have permission to perform this action.",
        requiredPermissions: required,
        missingPermissions: missing,
      });
    }

    return next();
  };
}

function requireAnyPermission(...candidatePermissions) {
  const candidates = candidatePermissions
    .flat()
    .filter((p) => typeof p === "string" && p.trim().length > 0)
    .map((p) => p.trim().toLowerCase());

  return async (req, res, next) => {
    if (!req.userId || !req.authz) {
      return res.status(401).json({
        code: "UNAUTHORIZED",
        message: "Authentication required",
      });
    }

    const permSet = getPermissionSet(req);
    const hasAny = candidates.some((perm) => permSet.has(perm));

    if (!hasAny) {
      await logActivity({
        actorId: req.userId,
        actorEmail: req.user && req.user.email ? req.user.email : null,
        actorRole: req.authz.role || (req.user && req.user.role) || null,
        action: "UNAUTHORIZED_ACCESS",
        resourceType: "route",
        resourceId: req.originalUrl || req.path || null,
        status: "denied",
        details: {
          method: req.method,
          path: req.originalUrl || req.path || null,
          requiredAnyPermissions: candidates,
        },
        ipDisplay: getSafeIpDisplay(req),
      });

      return res.status(403).json({
        code: "FORBIDDEN",
        message: "You do not have permission to perform this action.",
        requiredAnyPermissions: candidates,
      });
    }

    return next();
  };
}

async function enforceMaintenanceMode(req, res, next) {
  try {
    const settings = await getPlatformSettings();
    if (settings && settings.maintenanceMode) {
      const permSet = getPermissionSet(req);
      if (!permSet.has(PERMISSIONS.ADMIN_SETTINGS_WRITE)) {
        return res.status(503).json({
          code: "MAINTENANCE_MODE",
          message:
            "The platform is currently undergoing scheduled maintenance. Please try again later.",
        });
      }
    }
    return next();
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  requirePermission,
  requireAnyPermission,
  enforceMaintenanceMode,
};
