const express = require("express");
const {
  getCompanies,
  startInterview,
  submitAnswer,
  getInterviews,
  getInterview,
} = require("../controllers/interviewcontroller.js");
const { protect } = require("../middleware/auth.js");
const {
  requirePermission,
  enforceMaintenanceMode,
} = require("../middleware/rbac.js");

const router = express.Router();

router.use(protect, enforceMaintenanceMode); // all routes require auth & non-maintenance

router.get("/companies", requirePermission("interviews:read"), getCompanies);
router.post("/start", requirePermission("interviews:write"), startInterview);
router.post("/submit-answer", requirePermission("interviews:write"), submitAnswer);
router.get("/", requirePermission("interviews:read"), getInterviews);
router.get("/:id", requirePermission("interviews:read"), getInterview);

module.exports = router;
