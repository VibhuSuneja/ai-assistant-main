const express = require("express");
const { protect } = require("../middleware/auth.js");
const { requirePermission } = require("../middleware/rbac.js");
const {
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
} = require("../controllers/admincontroller.js");

const router = express.Router();

// Admin routes intentionally omit enforceMaintenanceMode so admins can manage settings
router.use(protect);

// Users
router.get("/users", requirePermission("admin:users:read"), listUsers);
router.patch(
  "/users/:userId/role",
  requirePermission("admin:users:write"),
  updateUserRole
);
router.patch(
  "/users/:userId/status",
  requirePermission("admin:users:write"),
  updateUserStatus
);

// Permissions & Roles
router.get(
  "/permissions",
  requirePermission("admin:roles:read"),
  listPermissions
);
router.post(
  "/permissions",
  requirePermission("admin:roles:write"),
  createPermission
);
router.get("/roles", requirePermission("admin:roles:read"), listRoles);
router.post("/roles", requirePermission("admin:roles:write"), createRole);
router.patch(
  "/roles/:roleId",
  requirePermission("admin:roles:write"),
  updateRole
);
router.delete(
  "/roles/:roleId",
  requirePermission("admin:roles:write"),
  deleteRole
);

// Activity logs
router.get(
  "/activity",
  requirePermission("admin:activity:read"),
  getActivityLogs
);

// Platform settings
router.get("/settings", requirePermission("admin:settings:read"), getSettings);
router.put("/settings", requirePermission("admin:settings:write"), updateSettings);

module.exports = router;
