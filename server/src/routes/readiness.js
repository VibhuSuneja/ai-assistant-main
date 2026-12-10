const express = require("express");
const { protect } = require("../middleware/auth.js");
const {
  getReadiness,
  updateProfile,
  evaluateReadiness,
} = require("../controllers/readinesscontroller.js");

const router = express.Router();

router.get("/", protect, getReadiness);
router.put("/profile", protect, updateProfile);
router.post("/evaluate", protect, evaluateReadiness);

module.exports = router;
