const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const User = require("../models/User");
const Session = require("../models/Session");
const { getPlatformSettings } = require("../models/SystemSetting");
const { resolveUserAuthorization } = require("../services/rbacService");
const { hashToken, timingSafeEqualHex } = require("../services/cryptoService");

const LAST_ACTIVE_THROTTLE_MS = 60 * 1000;

function parseCookieToken(cookieHeader) {
  if (typeof cookieHeader !== "string" || !cookieHeader.trim()) {
    return null;
  }
  const pairs = cookieHeader.split(";");
  for (const pair of pairs) {
    const eqIdx = pair.indexOf("=");
    if (eqIdx === -1) continue;
    const name = pair.slice(0, eqIdx).trim();
    if (name !== "ai_auth_token") continue;
    const rawVal = pair.slice(eqIdx + 1).trim();
    if (!rawVal) return null;
    try {
      return decodeURIComponent(rawVal);
    } catch {
      return null;
    }
  }
  return null;
}

const protect = async (req, res, next) => {
  const jwtSecret =
    typeof process.env.JWT_SECRET === "string"
      ? process.env.JWT_SECRET.trim()
      : "";
  if (!jwtSecret) {
    return res.status(500).json({
      code: "SERVER_CONFIG_ERROR",
      message: "Authentication configuration error.",
    });
  }

  let token = null;
  const authHeader = req.headers.authorization;

  // Strict Bearer-vs-Cookie precedence:
  // If Authorization header is present at all, never fall back to ai_auth_token cookie.
  if (authHeader !== undefined) {
    if (typeof authHeader !== "string" || !authHeader.startsWith("Bearer ")) {
      return res.status(401).json({
        code: "INVALID_TOKEN",
        message: "Invalid authorization header format",
      });
    }
    const bearerToken = authHeader.slice(7).trim();
    if (!bearerToken) {
      return res.status(401).json({
        code: "NO_TOKEN",
        message: "No token provided",
      });
    }
    token = bearerToken;
  } else {
    token = parseCookieToken(req.headers.cookie);
  }

  if (!token) {
    return res.status(401).json({
      code: "NO_TOKEN",
      message: "No token provided",
    });
  }

  let decoded;
  try {
    decoded = jwt.verify(token, jwtSecret);
  } catch (err) {
    return res.status(401).json({
      code: "INVALID_TOKEN",
      message: "Invalid or expired token",
    });
  }

  if (
    !decoded ||
    typeof decoded.userId !== "string" ||
    typeof decoded.sid !== "string" ||
    typeof decoded.jti !== "string" ||
    !decoded.jti ||
    !mongoose.Types.ObjectId.isValid(decoded.userId) ||
    !mongoose.Types.ObjectId.isValid(decoded.sid)
  ) {
    return res.status(401).json({
      code: "INVALID_TOKEN",
      message: "Invalid or expired token",
    });
  }

  try {
    const now = new Date();

    const session = await Session.findOne({
      _id: decoded.sid,
      userId: decoded.userId,
      isActive: true,
      revokedAt: null,
      expiresAt: { $gt: now },
    });

    if (!session) {
      return res.status(401).json({
        code: "SESSION_REVOKED",
        message: "Session has been revoked or superseded by another login.",
      });
    }

    const incomingHash = hashToken(decoded.jti);
    if (!timingSafeEqualHex(session.tokenHash, incomingHash)) {
      return res.status(401).json({
        code: "SESSION_REVOKED",
        message: "Session has been revoked or superseded by another login.",
      });
    }

    const user = await User.findById(decoded.userId).select(
      "name email role isActive isEmailVerified lockoutUntil"
    );

    if (!user) {
      return res.status(401).json({
        code: "INVALID_TOKEN",
        message: "Invalid or expired token",
      });
    }

    if (user.isActive === false) {
      return res.status(403).json({
        code: "ACCOUNT_DISABLED",
        message: "Your account has been disabled. Please contact an administrator.",
      });
    }

    const settings = await getPlatformSettings();
    const requireEmailVerification = settings
      ? settings.requireEmailVerification !== false
      : true;

    if (requireEmailVerification && !user.isEmailVerified) {
      return res.status(403).json({
        code: "EMAIL_NOT_VERIFIED",
        message: "Please verify your email address before signing in.",
      });
    }

    if (user.lockoutUntil && user.lockoutUntil > now) {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((user.lockoutUntil.getTime() - now.getTime()) / 1000)
      );
      return res.status(423).json({
        code: "ACCOUNT_LOCKED",
        message: "Account is temporarily locked.",
        lockedUntil: user.lockoutUntil,
        retryAfterSeconds,
      });
    }

    if (
      !session.lastActiveAt ||
      now.getTime() - session.lastActiveAt.getTime() > LAST_ACTIVE_THROTTLE_MS
    ) {
      await Session.updateOne(
        { _id: session._id },
        { $set: { lastActiveAt: now } }
      );
    }

    const authz = await resolveUserAuthorization(user);

    req.userId = user._id.toString();
    req.sessionId = session._id.toString();
    req.user = user;
    req.authz = authz;
    next();
  } catch (err) {
    return res.status(500).json({
      code: "AUTH_ERROR",
      message: "Authentication verification failed",
    });
  }
};

module.exports = { protect };
