const express = require("express");
const { protect } = require("../middleware/auth.js");
const {
  requirePermission,
  enforceMaintenanceMode,
} = require("../middleware/rbac.js");
const {
  getReceivedFeedback,
  getStudents,
  getStudentPerformance,
  getMentorFeedback,
  createFeedback,
  updateFeedback,
  deleteFeedback,
} = require("../controllers/mentorcontroller.js");

const router = express.Router();

router.use(protect, enforceMaintenanceMode);

// Student-facing received feedback (defined before dynamic :id routes)
router.get(
  "/feedback/received",
  requirePermission("feedback:read:own"),
  getReceivedFeedback
);

// Mentor student discovery & performance
router.get("/students", requirePermission("mentor:students:read"), getStudents);
router.get(
  "/students/:studentId/performance",
  requirePermission("mentor:students:read"),
  getStudentPerformance
);

// Mentor feedback management
router.get(
  "/feedback",
  requirePermission("mentor:feedback:read"),
  getMentorFeedback
);
router.post(
  "/feedback",
  requirePermission("mentor:feedback:write"),
  createFeedback
);
router.patch(
  "/feedback/:feedbackId",
  requirePermission("mentor:feedback:write"),
  updateFeedback
);
router.delete(
  "/feedback/:feedbackId",
  requirePermission("mentor:feedback:write"),
  deleteFeedback
);

module.exports = router;
