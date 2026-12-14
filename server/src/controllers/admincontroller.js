const crypto = require("node:crypto");
const mongoose = require("mongoose");
const User = require("../models/User.js");
const Session = require("../models/Session.js");
const Permission = require("../models/Permission.js");
const Role = require("../models/Role.js");
const ActivityLog = require("../models/ActivityLog.js");
const SystemSetting = require("../models/SystemSetting.js");
const { getPlatformSettings } = SystemSetting;
const {
  PERMISSION_KEY_REGEX,
  ROLE_NAME_REGEX,
  VALID_PERMISSION_KEYS,
  CORE_ADMIN_PERMISSIONS,
} = require("../config/rbac.js");
const {
  ensureSystemRoles,
  getPermissionCatalog,
  validatePermissionsList,
} = require("../services/rbacService.js");
const { logActivity } = require("../services/activityService.js");
const { maskIpAddress } = require("../services/cryptoService.js");
const { extractClientIp } = require("../services/deviceParser.js");

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function getIpDisplay(req) {
  try {
    return maskIpAddress(extractClientIp(req));
  } catch {
    return "unknown";
  }
}

function getActorRole(req) {
  return req.authz?.role || req.user?.role || "unknown";
}

function sanitizeUser(user) {
  if (!user) return null;
  const obj = typeof user.toJSON === "function" ? user.toJSON() : { ...user };
  delete obj.password;
  delete obj.passwordHistory;
  return obj;
}

async function withAdminMutationLock(fn) {
  await getPlatformSettings();
  const lockToken = crypto.randomBytes(16).toString("hex");
  const maxAttempts = 50;
  let acquired = false;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const now = new Date();
    const expiresAt = new Date(now.getTime() + 5000);
    const result = await SystemSetting.collection.findOneAndUpdate(
      {
        key: "platform_settings",
        $or: [
          { adminMutationLockToken: { $exists: false } },
          { adminMutationLockToken: null },
          { adminMutationLockExpiresAt: { $lte: now } },
        ],
      },
      {
        $set: {
          adminMutationLockToken: lockToken,
          adminMutationLockExpiresAt: expiresAt,
        },
      },
      { returnDocument: "after" }
    );

    const doc = result && result.value !== undefined ? result.value : result;
    if (doc && doc.adminMutationLockToken === lockToken) {
      acquired = true;
      break;
    }

    const delayMs = 15 + Math.floor(Math.random() * 15);
    await new Promise((resolve) => setTimeout(resolve, delayMs));
  }

  if (!acquired) {
    const err = new Error("Concurrent admin mutation in progress; please retry");
    err.status = 503;
    err.code = "LOCK_TIMEOUT";
    throw err;
  }

  try {
    return await fn();
  } finally {
    await SystemSetting.collection
      .updateOne(
        { key: "platform_settings", adminMutationLockToken: lockToken },
        {
          $set: {
            adminMutationLockToken: null,
            adminMutationLockExpiresAt: null,
          },
        }
      )
      .catch(() => {});
  }
}

// ── GET /api/admin/users ──────────────────────────────────
const listUsers = async (req, res) => {
  try {
    const { q, role, status } = req.query;

    if (
      (q !== undefined && typeof q !== "string") ||
      (role !== undefined && typeof role !== "string") ||
      (status !== undefined && typeof status !== "string")
    ) {
      return res.status(400).json({
        code: "VALIDATION_ERROR",
        message: "Query parameters must be strings",
      });
    }

    const parsedLimit = Number.parseInt(req.query.limit, 10);
    const limit = Number.isFinite(parsedLimit)
      ? Math.min(100, Math.max(1, parsedLimit))
      : 20;

    const parsedPage = Number.parseInt(req.query.page, 10);
    const page = Number.isFinite(parsedPage) ? Math.max(1, parsedPage) : 1;

    const filter = {};
    if (q && q.trim()) {
      const regex = new RegExp(escapeRegex(q.trim()), "i");
      filter.$or = [{ name: regex }, { email: regex }];
    }
    if (role && role.trim()) {
      filter.role = role.trim().toLowerCase();
    }
    if (status && status.trim()) {
      const normalizedStatus = status.trim().toLowerCase();
      if (normalizedStatus === "active") {
        filter.isActive = { $ne: false };
      } else if (normalizedStatus === "disabled") {
        filter.isActive = false;
      } else {
        return res.status(400).json({
          code: "VALIDATION_ERROR",
          message: "Invalid status filter",
        });
      }
    }

    const [total, rawUsers] = await Promise.all([
      User.countDocuments(filter),
      User.find(filter)
        .select("-password -passwordHistory")
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
    ]);

    const users = rawUsers.map(sanitizeUser);
    return res.json({ users, total, page, limit });
  } catch (err) {
    return res.status(500).json({
      code: "SERVER_ERROR",
      message: "Failed to load users",
    });
  }
};

// ── PATCH /api/admin/users/:userId/role ───────────────────
const updateUserRole = async (req, res) => {
  try {
    const { userId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(userId)) {
      return res.status(400).json({
        code: "INVALID_ID",
        message: "Invalid userId",
      });
    }

    const body =
      req.body && typeof req.body === "object" && !Array.isArray(req.body)
        ? req.body
        : {};
    if (typeof body.role !== "string" || !body.role.trim()) {
      return res.status(400).json({
        code: "VALIDATION_ERROR",
        message: "Role is required",
      });
    }

    const nextRole = body.role.trim().toLowerCase();

    await ensureSystemRoles();
    const roleDoc = await Role.findOne({ name: nextRole, isActive: true }).lean();
    if (!roleDoc) {
      return res.status(400).json({
        code: "INVALID_ROLE",
        message: "Role does not exist or is inactive",
      });
    }

    const outcome = await withAdminMutationLock(async () => {
      const user = await User.findById(userId);
      if (!user) {
        return {
          status: 404,
          body: {
            code: "NOT_FOUND",
            message: "User not found",
          },
        };
      }

      if (
        user.role === "admin" &&
        nextRole !== "admin" &&
        user.isActive !== false
      ) {
        const activeAdmins = await User.countDocuments({
          role: "admin",
          isActive: { $ne: false },
        });
        if (activeAdmins <= 1) {
          return {
            status: 400,
            body: {
              code: "LAST_ADMIN_PROTECTED",
              message: "Cannot demote the last active admin",
            },
          };
        }
      }

      const previousRole = user.role;
      user.role = nextRole;
      await user.save();

      return {
        status: 200,
        user,
        previousRole,
      };
    });

    if (outcome.status !== 200) {
      return res.status(outcome.status).json(outcome.body);
    }

    await logActivity({
      actorId: req.userId,
      actorEmail: req.user?.email,
      actorRole: getActorRole(req),
      action: "USER_ROLE_UPDATED",
      resourceType: "user",
      resourceId: outcome.user._id.toString(),
      status: "success",
      details: { previousRole: outcome.previousRole, newRole: nextRole },
      ipDisplay: getIpDisplay(req),
    });

    return res.json({ user: sanitizeUser(outcome.user) });
  } catch (err) {
    return res.status(err.status || 500).json({
      code: err.code || "SERVER_ERROR",
      message: err.status ? err.message : "Failed to update user role",
    });
  }
};

// ── PATCH /api/admin/users/:userId/status ─────────────────
const updateUserStatus = async (req, res) => {
  try {
    const { userId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(userId)) {
      return res.status(400).json({
        code: "INVALID_ID",
        message: "Invalid userId",
      });
    }

    const body =
      req.body && typeof req.body === "object" && !Array.isArray(req.body)
        ? req.body
        : {};
    if (typeof body.isActive !== "boolean") {
      return res.status(400).json({
        code: "VALIDATION_ERROR",
        message: "isActive must be a boolean",
      });
    }

    if (
      userId.toString() === req.userId.toString() &&
      body.isActive === false
    ) {
      return res.status(400).json({
        code: "CANNOT_DISABLE_SELF",
        message: "You cannot disable your own account",
      });
    }

    const outcome = await withAdminMutationLock(async () => {
      const user = await User.findById(userId);
      if (!user) {
        return {
          status: 404,
          body: {
            code: "NOT_FOUND",
            message: "User not found",
          },
        };
      }

      if (
        user.role === "admin" &&
        body.isActive === false &&
        user.isActive !== false
      ) {
        const activeAdmins = await User.countDocuments({
          role: "admin",
          isActive: { $ne: false },
        });
        if (activeAdmins <= 1) {
          return {
            status: 400,
            body: {
              code: "LAST_ADMIN_PROTECTED",
              message: "Cannot disable the last active admin",
            },
          };
        }
      }

      const previousStatus = user.isActive !== false;
      user.isActive = body.isActive;
      await user.save();

      if (body.isActive === false) {
        await Session.updateMany(
          { userId: user._id, isActive: true },
          {
            $set: {
              isActive: false,
              revokedAt: new Date(),
              revokedReason: "admin_disabled",
            },
          }
        );
      }

      return {
        status: 200,
        user,
        previousStatus,
      };
    });

    if (outcome.status !== 200) {
      return res.status(outcome.status).json(outcome.body);
    }

    await logActivity({
      actorId: req.userId,
      actorEmail: req.user?.email,
      actorRole: getActorRole(req),
      action: "USER_STATUS_UPDATED",
      resourceType: "user",
      resourceId: outcome.user._id.toString(),
      status: "success",
      details: { previousStatus: outcome.previousStatus, isActive: body.isActive },
      ipDisplay: getIpDisplay(req),
    });

    return res.json({ user: sanitizeUser(outcome.user) });
  } catch (err) {
    return res.status(err.status || 500).json({
      code: err.code || "SERVER_ERROR",
      message: err.status ? err.message : "Failed to update user status",
    });
  }
};

// ── GET /api/admin/permissions ────────────────────────────
const listPermissions = async (_req, res) => {
  try {
    const permissions = await getPermissionCatalog();
    return res.json({ permissions });
  } catch (err) {
    return res.status(500).json({
      code: "SERVER_ERROR",
      message: "Failed to load permissions",
    });
  }
};

// ── POST /api/admin/permissions ───────────────────────────
const createPermission = async (req, res) => {
  try {
    const body =
      req.body && typeof req.body === "object" && !Array.isArray(req.body)
        ? req.body
        : {};
    const { key, group, label, description } = body;

    if (typeof key !== "string" || !key.trim()) {
      return res.status(400).json({
        code: "VALIDATION_ERROR",
        message: "Permission key is required",
      });
    }

    const normalizedKey = key.trim().toLowerCase();
    if (normalizedKey.length > 80) {
      return res.status(400).json({
        code: "VALIDATION_ERROR",
        message: "Permission key must be 80 characters or fewer.",
      });
    }
    if (!PERMISSION_KEY_REGEX.test(normalizedKey)) {
      return res.status(400).json({
        code: "VALIDATION_ERROR",
        message:
          "Permission key must match resource:action or resource:action:scope format",
      });
    }

    if (
      group !== undefined &&
      (typeof group !== "string" || group.trim().length > 40)
    ) {
      return res.status(400).json({
        code: "VALIDATION_ERROR",
        message: "group must be a string up to 40 characters",
      });
    }
    if (
      label !== undefined &&
      (typeof label !== "string" || label.trim().length > 80)
    ) {
      return res.status(400).json({
        code: "VALIDATION_ERROR",
        message: "label must be a string up to 80 characters",
      });
    }
    if (
      description !== undefined &&
      (typeof description !== "string" || description.trim().length > 240)
    ) {
      return res.status(400).json({
        code: "VALIDATION_ERROR",
        message: "description must be a string up to 240 characters",
      });
    }

    const existing = await Permission.findOne({ key: normalizedKey }).lean();
    if (VALID_PERMISSION_KEYS.has(normalizedKey) || existing) {
      return res.status(409).json({
        code: "PERMISSION_EXISTS",
        message: "Permission key already exists",
      });
    }

    const permission = await Permission.create({
      key: normalizedKey,
      group: (group && group.trim()) || "custom",
      label: (label && label.trim()) || normalizedKey,
      description: (description && description.trim()) || "",
      isSystem: false,
      isActive: true,
      createdBy: req.userId,
    });

    await logActivity({
      actorId: req.userId,
      actorEmail: req.user?.email,
      actorRole: getActorRole(req),
      action: "PERMISSION_CREATED",
      resourceType: "permission",
      resourceId: permission._id.toString(),
      status: "success",
      details: { key: permission.key, group: permission.group },
      ipDisplay: getIpDisplay(req),
    });

    return res.status(201).json({ permission });
  } catch (err) {
    if (err && err.code === 11000) {
      return res.status(409).json({
        code: "PERMISSION_EXISTS",
        message: "Permission key already exists",
      });
    }
    return res.status(500).json({
      code: "SERVER_ERROR",
      message: "Failed to create permission",
    });
  }
};

// ── GET /api/admin/roles ──────────────────────────────────
const listRoles = async (_req, res) => {
  try {
    await ensureSystemRoles();
    const [rawRoles, userCounts] = await Promise.all([
      Role.find({}).sort({ isSystem: -1, createdAt: 1 }).lean(),
      User.aggregate([{ $group: { _id: "$role", count: { $sum: 1 } } }]),
    ]);

    const countMap = new Map(userCounts.map((item) => [item._id, item.count]));
    const roles = rawRoles.map((role) => ({
      ...role,
      userCount: countMap.get(role.name) || 0,
    }));

    return res.json({ roles });
  } catch (err) {
    return res.status(500).json({
      code: "SERVER_ERROR",
      message: "Failed to load roles",
    });
  }
};

// ── POST /api/admin/roles ─────────────────────────────────
const createRole = async (req, res) => {
  try {
    const settings = await getPlatformSettings();
    if (settings.allowCustomRoles === false) {
      return res.status(403).json({
        code: "CUSTOM_ROLES_DISABLED",
        message: "Custom role creation is disabled in system settings",
      });
    }

    const body =
      req.body && typeof req.body === "object" && !Array.isArray(req.body)
        ? req.body
        : {};
    const { name, displayName, description, permissions } = body;

    if (typeof name !== "string" || !name.trim()) {
      return res.status(400).json({
        code: "VALIDATION_ERROR",
        message: "Role name is required",
      });
    }

    const normalizedName = name.trim().toLowerCase();
    if (!ROLE_NAME_REGEX.test(normalizedName)) {
      return res.status(400).json({
        code: "VALIDATION_ERROR",
        message: "Invalid role name format",
      });
    }

    if (
      typeof displayName !== "string" ||
      !displayName.trim() ||
      displayName.trim().length > 60
    ) {
      return res.status(400).json({
        code: "VALIDATION_ERROR",
        message: "displayName is required and must be at most 60 characters",
      });
    }

    if (
      description !== undefined &&
      (typeof description !== "string" || description.trim().length > 300)
    ) {
      return res.status(400).json({
        code: "VALIDATION_ERROR",
        message: "description must be a string up to 300 characters",
      });
    }

    const permsCheck = await validatePermissionsList(
      permissions === undefined ? [] : permissions
    );
    if (!permsCheck.valid) {
      return res.status(400).json({
        code: "INVALID_PERMISSIONS",
        message: "One or more permissions are invalid",
        invalidPermissions: permsCheck.invalidPermissions,
      });
    }

    await ensureSystemRoles();
    const existing = await Role.findOne({ name: normalizedName }).lean();
    if (existing) {
      return res.status(409).json({
        code: "ROLE_EXISTS",
        message: "Role already exists",
      });
    }

    const role = await Role.create({
      name: normalizedName,
      displayName: displayName.trim(),
      description: (description && description.trim()) || "",
      permissions: permsCheck.normalized,
      isSystem: false,
      isActive: true,
      createdBy: req.userId,
    });

    await logActivity({
      actorId: req.userId,
      actorEmail: req.user?.email,
      actorRole: getActorRole(req),
      action: "ROLE_CREATED",
      resourceType: "role",
      resourceId: role._id.toString(),
      status: "success",
      details: { name: role.name, permissions: role.permissions },
      ipDisplay: getIpDisplay(req),
    });

    return res.status(201).json({ role });
  } catch (err) {
    if (err && err.code === 11000) {
      return res.status(409).json({
        code: "ROLE_EXISTS",
        message: "Role already exists",
      });
    }
    return res.status(500).json({
      code: "SERVER_ERROR",
      message: "Failed to create role",
    });
  }
};

// ── PATCH /api/admin/roles/:roleId ────────────────────────
const updateRole = async (req, res) => {
  try {
    const { roleId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(roleId)) {
      return res.status(400).json({
        code: "INVALID_ID",
        message: "Invalid roleId",
      });
    }

    await ensureSystemRoles();
    const role = await Role.findById(roleId);
    if (!role) {
      return res.status(404).json({
        code: "NOT_FOUND",
        message: "Role not found",
      });
    }

    const body =
      req.body && typeof req.body === "object" && !Array.isArray(req.body)
        ? req.body
        : {};
    const { name, displayName, description, permissions, isActive } = body;

    if (role.isSystem) {
      if (isActive === false) {
        return res.status(400).json({
          code: "SYSTEM_ROLE_PROTECTED",
          message: "System roles cannot be deactivated",
        });
      }
      if (
        name !== undefined &&
        (typeof name !== "string" || name.trim().toLowerCase() !== role.name)
      ) {
        return res.status(400).json({
          code: "SYSTEM_ROLE_PROTECTED",
          message: "System roles cannot be renamed",
        });
      }
    } else if (name !== undefined) {
      if (typeof name !== "string" || !ROLE_NAME_REGEX.test(name.trim().toLowerCase())) {
        return res.status(400).json({
          code: "VALIDATION_ERROR",
          message: "Invalid role name format",
        });
      }
      const nextName = name.trim().toLowerCase();
      if (nextName !== role.name) {
        const duplicate = await Role.findOne({
          name: nextName,
          _id: { $ne: role._id },
        }).lean();
        if (duplicate) {
          return res.status(409).json({
            code: "ROLE_EXISTS",
            message: "Role name already exists",
          });
        }
        const assignedUsers = await User.countDocuments({ role: role.name });
        if (assignedUsers > 0) {
          return res.status(409).json({
            code: "ROLE_IN_USE",
            message: "Cannot rename role while users are assigned to it",
          });
        }
        role.name = nextName;
      }
    }

    if (permissions !== undefined) {
      const permsCheck = await validatePermissionsList(permissions);
      if (!permsCheck.valid) {
        return res.status(400).json({
          code: "INVALID_PERMISSIONS",
          message: "One or more permissions are invalid",
          invalidPermissions: permsCheck.invalidPermissions,
        });
      }
      if (role.isSystem && role.name === "admin") {
        const permSet = new Set(permsCheck.normalized);
        const missingCore = CORE_ADMIN_PERMISSIONS.filter(
          (corePerm) => !permSet.has(corePerm)
        );
        if (missingCore.length > 0) {
          return res.status(400).json({
            code: "SYSTEM_ROLE_PROTECTED",
            message: "Core admin permissions cannot be removed from admin role",
          });
        }
      }
      role.permissions = permsCheck.normalized;
    }

    if (displayName !== undefined) {
      if (
        typeof displayName !== "string" ||
        !displayName.trim() ||
        displayName.trim().length > 60
      ) {
        return res.status(400).json({
          code: "VALIDATION_ERROR",
          message: "displayName must be a non-empty string up to 60 characters",
        });
      }
      role.displayName = displayName.trim();
    }

    if (description !== undefined) {
      if (typeof description !== "string" || description.trim().length > 300) {
        return res.status(400).json({
          code: "VALIDATION_ERROR",
          message: "description must be a string up to 300 characters",
        });
      }
      role.description = description.trim();
    }

    if (isActive !== undefined && !role.isSystem) {
      if (typeof isActive !== "boolean") {
        return res.status(400).json({
          code: "VALIDATION_ERROR",
          message: "isActive must be a boolean",
        });
      }
      role.isActive = isActive;
    }

    await role.save();

    await logActivity({
      actorId: req.userId,
      actorEmail: req.user?.email,
      actorRole: getActorRole(req),
      action: "ROLE_UPDATED",
      resourceType: "role",
      resourceId: role._id.toString(),
      status: "success",
      details: { name: role.name, permissions: role.permissions },
      ipDisplay: getIpDisplay(req),
    });

    return res.json({ role });
  } catch (err) {
    return res.status(500).json({
      code: "SERVER_ERROR",
      message: "Failed to update role",
    });
  }
};

// ── DELETE /api/admin/roles/:roleId ───────────────────────
const deleteRole = async (req, res) => {
  try {
    const { roleId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(roleId)) {
      return res.status(400).json({
        code: "INVALID_ID",
        message: "Invalid roleId",
      });
    }

    const role = await Role.findById(roleId);
    if (!role) {
      return res.status(404).json({
        code: "NOT_FOUND",
        message: "Role not found",
      });
    }

    if (role.isSystem) {
      return res.status(400).json({
        code: "SYSTEM_ROLE_PROTECTED",
        message: "System roles cannot be deleted",
      });
    }

    const userCount = await User.countDocuments({ role: role.name });
    if (userCount > 0) {
      return res.status(409).json({
        code: "ROLE_IN_USE",
        message: "Cannot delete role while users are assigned to it",
      });
    }

    await role.deleteOne();

    await logActivity({
      actorId: req.userId,
      actorEmail: req.user?.email,
      actorRole: getActorRole(req),
      action: "ROLE_DELETED",
      resourceType: "role",
      resourceId: roleId,
      status: "success",
      details: { name: role.name },
      ipDisplay: getIpDisplay(req),
    });

    return res.json({ message: "Role deleted successfully" });
  } catch (err) {
    return res.status(500).json({
      code: "SERVER_ERROR",
      message: "Failed to delete role",
    });
  }
};

// ── GET /api/admin/activity ───────────────────────────────
const getActivityLogs = async (req, res) => {
  try {
    const { action, status, actorId } = req.query;

    if (
      (action !== undefined && typeof action !== "string") ||
      (status !== undefined && typeof status !== "string") ||
      (actorId !== undefined && typeof actorId !== "string")
    ) {
      return res.status(400).json({
        code: "VALIDATION_ERROR",
        message: "Filter query parameters must be strings",
      });
    }

    const filter = {};
    if (action && action.trim()) {
      filter.action = action.trim();
    }
    if (status && status.trim()) {
      filter.status = status.trim();
    }
    if (actorId && actorId.trim()) {
      if (!mongoose.Types.ObjectId.isValid(actorId.trim())) {
        return res.status(400).json({
          code: "INVALID_ID",
          message: "Invalid actorId",
        });
      }
      filter.actorId = actorId.trim();
    }

    const parsedLimit = Number.parseInt(req.query.limit, 10);
    const limit = Number.isFinite(parsedLimit)
      ? Math.min(100, Math.max(1, parsedLimit))
      : 25;

    const parsedPage = Number.parseInt(req.query.page, 10);
    const page = Number.isFinite(parsedPage) ? Math.max(1, parsedPage) : 1;

    const now = new Date();
    const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000);

    const [logs, total, totalUsers, activeSessions, deniedCount24h, totalEvents] =
      await Promise.all([
        ActivityLog.find(filter)
          .populate("actorId", "name email role")
          .sort({ createdAt: -1 })
          .skip((page - 1) * limit)
          .limit(limit)
          .lean(),
        ActivityLog.countDocuments(filter),
        User.countDocuments({}),
        Session.countDocuments({
          isActive: true,
          revokedAt: null,
          expiresAt: { $gt: now },
        }),
        ActivityLog.countDocuments({
          status: "denied",
          createdAt: { $gte: yesterday },
        }),
        ActivityLog.countDocuments({}),
      ]);

    return res.json({
      logs,
      total,
      page,
      limit,
      stats: {
        totalUsers,
        activeSessions,
        deniedCount24h,
        totalEvents,
      },
    });
  } catch (err) {
    return res.status(500).json({
      code: "SERVER_ERROR",
      message: "Failed to load activity logs",
    });
  }
};

// ── GET /api/admin/settings ───────────────────────────────
const getSettings = async (_req, res) => {
  try {
    const settings = await getPlatformSettings();
    return res.json({ settings });
  } catch (err) {
    return res.status(500).json({
      code: "SERVER_ERROR",
      message: "Failed to load system settings",
    });
  }
};

// ── PUT /api/admin/settings ───────────────────────────────
const updateSettings = async (req, res) => {
  try {
    const body =
      req.body && typeof req.body === "object" && !Array.isArray(req.body)
        ? req.body
        : {};
    const settings = await getPlatformSettings();

    const {
      platformName,
      maintenanceMode,
      registrationEnabled,
      requireEmailVerification,
      defaultUserRole,
      maxInterviewQuestions,
      allowCustomRoles,
      auditRetentionDays,
    } = body;

    if (platformName !== undefined) {
      if (
        typeof platformName !== "string" ||
        !platformName.trim() ||
        platformName.trim().length > 80
      ) {
        return res.status(400).json({
          code: "VALIDATION_ERROR",
          message: "platformName must be a non-empty string up to 80 characters",
        });
      }
      settings.platformName = platformName.trim();
    }

    if (maintenanceMode !== undefined) {
      if (typeof maintenanceMode !== "boolean") {
        return res.status(400).json({
          code: "VALIDATION_ERROR",
          message: "maintenanceMode must be a boolean",
        });
      }
      settings.maintenanceMode = maintenanceMode;
    }

    if (registrationEnabled !== undefined) {
      if (typeof registrationEnabled !== "boolean") {
        return res.status(400).json({
          code: "VALIDATION_ERROR",
          message: "registrationEnabled must be a boolean",
        });
      }
      settings.registrationEnabled = registrationEnabled;
    }

    if (requireEmailVerification !== undefined) {
      if (typeof requireEmailVerification !== "boolean") {
        return res.status(400).json({
          code: "VALIDATION_ERROR",
          message: "requireEmailVerification must be a boolean",
        });
      }
      settings.requireEmailVerification = requireEmailVerification;
    }

    if (allowCustomRoles !== undefined) {
      if (typeof allowCustomRoles !== "boolean") {
        return res.status(400).json({
          code: "VALIDATION_ERROR",
          message: "allowCustomRoles must be a boolean",
        });
      }
      settings.allowCustomRoles = allowCustomRoles;
    }

    if (defaultUserRole !== undefined) {
      if (typeof defaultUserRole !== "string" || !defaultUserRole.trim()) {
        return res.status(400).json({
          code: "INVALID_ROLE",
          message: "defaultUserRole must be a valid role name",
        });
      }
      const normalizedRole = defaultUserRole.trim().toLowerCase();
      if (normalizedRole === "admin") {
        return res.status(400).json({
          code: "INVALID_ROLE",
          message: "defaultUserRole cannot be admin",
        });
      }
      await ensureSystemRoles();
      const roleDoc = await Role.findOne({
        name: normalizedRole,
        isActive: true,
      }).lean();
      if (!roleDoc) {
        return res.status(400).json({
          code: "INVALID_ROLE",
          message: "defaultUserRole must be an active role",
        });
      }
      settings.defaultUserRole = normalizedRole;
    }

    if (maxInterviewQuestions !== undefined) {
      if (
        typeof maxInterviewQuestions !== "number" ||
        !Number.isFinite(maxInterviewQuestions) ||
        !Number.isInteger(maxInterviewQuestions) ||
        maxInterviewQuestions < 1 ||
        maxInterviewQuestions > 20
      ) {
        return res.status(400).json({
          code: "VALIDATION_ERROR",
          message: "maxInterviewQuestions must be an integer between 1 and 20",
        });
      }
      settings.maxInterviewQuestions = maxInterviewQuestions;
    }

    if (auditRetentionDays !== undefined) {
      if (
        typeof auditRetentionDays !== "number" ||
        !Number.isFinite(auditRetentionDays) ||
        !Number.isInteger(auditRetentionDays) ||
        auditRetentionDays < 7 ||
        auditRetentionDays > 365
      ) {
        return res.status(400).json({
          code: "VALIDATION_ERROR",
          message: "auditRetentionDays must be an integer between 7 and 365",
        });
      }
      settings.auditRetentionDays = auditRetentionDays;
    }

    settings.updatedBy = req.userId;
    settings.updatedAt = new Date();
    await settings.save();

    await logActivity({
      actorId: req.userId,
      actorEmail: req.user?.email,
      actorRole: getActorRole(req),
      action: "SYSTEM_SETTINGS_UPDATED",
      resourceType: "system_setting",
      resourceId: settings._id ? settings._id.toString() : "platform_settings",
      status: "success",
      details: {
        maintenanceMode: settings.maintenanceMode,
        registrationEnabled: settings.registrationEnabled,
        defaultUserRole: settings.defaultUserRole,
        maxInterviewQuestions: settings.maxInterviewQuestions,
        allowCustomRoles: settings.allowCustomRoles,
        auditRetentionDays: settings.auditRetentionDays,
      },
      ipDisplay: getIpDisplay(req),
    });

    return res.json({ settings });
  } catch (err) {
    return res.status(500).json({
      code: "SERVER_ERROR",
      message: "Failed to update system settings",
    });
  }
};

module.exports = {
  listUsers,
  updateUserRole,
  updateUserStatus,
  listPermissions,
  createPermission,
  listRoles,
  createRole,
  updateRole,
  deleteRole,
  getActivityLogs,
  getSettings,
  updateSettings,
};
