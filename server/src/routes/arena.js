const express = require("express");
const { protect } = require("../middleware/auth.js");
const {
  requirePermission,
  enforceMaintenanceMode,
} = require("../middleware/rbac.js");
const {
  getActiveChallenges,
  getChallengeById,
  submitChallenge,
  getLeaderboard,
  getMyArenaProfile,
} = require("../controllers/arenacontroller.js");

const router = express.Router();

router.use(protect, enforceMaintenanceMode, requirePermission("arena:participate"));

router.get("/challenges", getActiveChallenges);
router.get("/challenges/:id", getChallengeById);
router.post("/challenges/:id/submit", submitChallenge);
router.get("/leaderboard", getLeaderboard);
router.get("/profile", getMyArenaProfile);

module.exports = router;
