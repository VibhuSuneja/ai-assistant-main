const express = require("express");
const {
  register,
  verifyEmail,
  resendVerification,
  login,
  logout,
  getMe,
  forgotPassword,
  resetPassword,
  updatePassword,
  listSessions,
  revokeSession,
  revokeAllSessions,
  getLoginHistory,
  getSecurityAlerts,
  acknowledgeSecurityAlert,
  acknowledgeAllSecurityAlerts,
} = require("../controllers/authcontroller.js");
const { protect } = require("../middleware/auth.js");
const { createRateLimiter } = require("../middleware/rateLimit.js");

const router = express.Router();

// Public auth endpoints (rate-limited)
router.post("/register", createRateLimiter("register"), register);
router.post("/verify-email", createRateLimiter("verify-email"), verifyEmail);
router.post(
  "/resend-verification",
  createRateLimiter("resend-verification"),
  resendVerification
);
router.post("/login", createRateLimiter("login"), login);
router.post(
  "/forgot-password",
  createRateLimiter("forgot-password"),
  forgotPassword
);
router.post(
  "/reset-password",
  createRateLimiter("reset-password"),
  resetPassword
);

// Protected auth & security management endpoints
router.post("/logout", protect, logout);
router.get("/me", protect, getMe);
router.put("/password", protect, updatePassword);

router.get("/sessions", protect, listSessions);
router.post("/sessions/revoke-all", protect, revokeAllSessions);
router.delete("/sessions/:sessionId", protect, revokeSession);

router.get("/login-history", protect, getLoginHistory);

router.get("/security-alerts", protect, getSecurityAlerts);
router.post(
  "/security-alerts/acknowledge-all",
  protect,
  acknowledgeAllSecurityAlerts
);
router.patch(
  "/security-alerts/:id/acknowledge",
  protect,
  acknowledgeSecurityAlert
);

module.exports = router;
