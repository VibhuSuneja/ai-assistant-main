const express = require("express");
const { protect } = require("../middleware/auth.js");
const {
  requirePermission,
  enforceMaintenanceMode,
} = require("../middleware/rbac.js");
const {
  getReadiness,
  updateProfile,
  evaluateReadiness,
} = require("../controllers/readinesscontroller.js");

const router = express.Router();

router.use(protect, enforceMaintenanceMode);

router.get("/", requirePermission("reports:read"), getReadiness);
router.put("/profile", requirePermission("readiness:write"), updateProfile);
router.post("/evaluate", requirePermission("readiness:write"), evaluateReadiness);

module.exports = router;
