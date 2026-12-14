const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const User = require("../models/User");
const Session = require("../models/Session");
const SecurityToken = require("../models/SecurityToken");
const LoginHistory = require("../models/LoginHistory");
const SecurityAlert = require("../models/SecurityAlert");
const { getPlatformSettings } = require("../models/SystemSetting");
const {
  resolveRoleDefinition,
  resolveUserAuthorization,
} = require("../services/rbacService");
const { logActivity } = require("../services/activityService");
const {
  isLegacyBcryptHash,
  hashPassword,
  verifyDummyTimingHash,
  generateOpaqueToken,
  hashToken,
  encryptSensitive,
  hashTelemetry,
  maskIpAddress,
} = require("../services/cryptoService");
const {
  PASSWORD_HISTORY_LIMIT,
  validatePasswordStrength,
  assertPasswordHistoryAllowed,
} = require("../services/passwordPolicy");
const { extractClientIp, parseDeviceInfo } = require("../services/deviceParser");
const {
  sendVerificationEmail,
  sendPasswordResetEmail,
  sendSecurityAlertEmail,
} = require("../services/mailService");

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function getSessionTtlMs() {
  const val = Number(process.env.SESSION_TTL_MS);
  return Number.isFinite(val) && val > 0 ? val : 24 * 60 * 60 * 1000;
}

function getMaxFailedLoginAttempts() {
  const val = Number(process.env.MAX_FAILED_LOGIN_ATTEMPTS);
  return Number.isFinite(val) && val >= 1 ? val : 5;
}

function getLockoutDurationMs() {
  const val = Number(process.env.LOCKOUT_DURATION_MS);
  return Number.isFinite(val) && val > 0 ? val : 15 * 60 * 1000;
}

function getEmailVerificationTtlMs() {
  const val = Number(process.env.EMAIL_VERIFICATION_TTL_MS);
  return Number.isFinite(val) && val > 0 ? val : 24 * 60 * 60 * 1000;
}

function getPasswordResetTtlMs() {
  const val = Number(process.env.PASSWORD_RESET_TTL_MS);
  return Number.isFinite(val) && val > 0 ? val : 15 * 60 * 1000;
}

function getJwtSecret() {
  const secret =
    typeof process.env.JWT_SECRET === "string"
      ? process.env.JWT_SECRET.trim()
      : "";
  if (!secret) {
    throw new Error("JWT_SECRET environment variable is not configured");
  }
  return secret;
}

function isNonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function getCookieOptions(req, maxAgeMs) {
  const isProd =
    process.env.NODE_ENV === "production" ||
    req.headers["x-forwarded-proto"] === "https";
  const sameSite = process.env.COOKIE_SAME_SITE || (isProd ? "none" : "lax");
  const opts = {
    httpOnly: true,
    secure: isProd,
    sameSite,
    path: "/",
  };
  if (typeof maxAgeMs === "number") {
    opts.maxAge = maxAgeMs;
  }
  return opts;
}

function setAuthCookie(res, req, token, maxAgeMs) {
  res.cookie("ai_auth_token", token, getCookieOptions(req, maxAgeMs));
}

function clearAuthCookie(res, req) {
  res.clearCookie("ai_auth_token", getCookieOptions(req));
}

function buildClientTelemetry(req, customDeviceLabel) {
  const ip = extractClientIp(req);
  const rawUa =
    typeof req.headers["user-agent"] === "string"
      ? req.headers["user-agent"]
      : "";
  const deviceInfo = parseDeviceInfo(rawUa, customDeviceLabel);
  return {
    ip,
    ipEncrypted: encryptSensitive(ip),
    ipDisplay: maskIpAddress(ip),
    ipHash: hashTelemetry(ip),
    userAgentEncrypted: encryptSensitive(rawUa),
    deviceInfo,
  };
}

async function issueSecurityToken(userId, type, ttlMs) {
  const now = new Date();
  await SecurityToken.updateMany(
    { userId, type, usedAt: null },
    { $set: { usedAt: now } }
  );

  const rawToken = generateOpaqueToken(32);
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(now.getTime() + ttlMs);

  const doc = await SecurityToken.create({
    userId,
    type,
    tokenHash,
    expiresAt,
    createdAt: now,
  });

  return { rawToken, doc };
}

async function createSecurityAlert({
  userId,
  type,
  severity,
  title,
  message,
  telemetry,
  userForEmail = null,
}) {
  const metadata = telemetry
    ? {
        deviceLabel: telemetry.deviceInfo.deviceLabel,
        ipDisplay: telemetry.ipDisplay,
        browser: telemetry.deviceInfo.browser,
        os: telemetry.deviceInfo.os,
      }
    : {};

  const alert = await SecurityAlert.create({
    userId,
    type,
    severity,
    title,
    message,
    metadata,
  });

  if (
    userForEmail &&
    userForEmail.email &&
    (severity === "high" || severity === "critical")
  ) {
    try {
      await sendSecurityAlertEmail({
        to: userForEmail.email,
        name: userForEmail.name,
        alert,
      });
    } catch {
      // Do not fail auth request if security alert notification delivery fails
    }
  }

  return alert;
}

function appendPasswordHistory(user, previousHash, changedAt) {
  const existing = Array.isArray(user.passwordHistory)
    ? user.passwordHistory.map((entry) => ({
        hash: entry.hash,
        changedAt: entry.changedAt || changedAt,
      }))
    : [];
  existing.push({ hash: previousHash, changedAt });
  user.passwordHistory = existing.slice(-PASSWORD_HISTORY_LIMIT);
}

const register = async (req, res) => {
  try {
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const { name, email, password } = body;

    const settings = await getPlatformSettings();
    if (settings && settings.registrationEnabled === false) {
      return res.status(403).json({
        code: "REGISTRATION_DISABLED",
        message: "New user registration is currently disabled.",
      });
    }

    const hasElevatedRole =
      body.role !== undefined &&
      (typeof body.role !== "string" ||
        body.role.trim().toLowerCase() !== "student");
    const hasPermissionsField = body.permissions !== undefined;

    if (hasElevatedRole || hasPermissionsField) {
      const telemetry = buildClientTelemetry(req);
      await logActivity({
        actorId: null,
        actorEmail:
          typeof email === "string" ? email.trim().toLowerCase() : null,
        actorRole: "anonymous",
        action: "PRIVILEGE_ESCALATION_ATTEMPT",
        resourceType: "user",
        resourceId: null,
        status: "denied",
        details: {
          endpoint: "/api/auth/register",
          attemptedRole:
            body.role !== undefined ? String(body.role) : undefined,
          attemptedPermissions: hasPermissionsField,
        },
        ipDisplay: telemetry.ipDisplay,
      });

      return res.status(403).json({
        code: "ROLE_ASSIGNMENT_FORBIDDEN",
        message:
          "Role or permission assignment is not permitted during registration.",
      });
    }

    if (
      !isNonEmptyString(name) ||
      !isNonEmptyString(email) ||
      typeof password !== "string" ||
      password.length === 0
    ) {
      return res.status(400).json({
        code: "VALIDATION_ERROR",
        message: "Name, email, and password are required.",
      });
    }

    const trimmedName = name.trim();
    const normalizedEmail = email.trim().toLowerCase();

    if (trimmedName.length > 100 || !EMAIL_REGEX.test(normalizedEmail)) {
      return res.status(400).json({
        code: "VALIDATION_ERROR",
        message: "Please provide a valid name and email address.",
      });
    }

    const strength = validatePasswordStrength(password, {
      name: trimmedName,
      email: normalizedEmail,
    });
    if (!strength.valid) {
      return res.status(400).json({
        code: "WEAK_PASSWORD",
        message:
          strength.errors[0] || "Password does not meet security requirements.",
        errors: strength.errors,
      });
    }

    const exists = await User.findOne({ email: normalizedEmail });
    if (exists) {
      return res.status(409).json({
        code: "EMAIL_IN_USE",
        message: "Email already in use",
      });
    }

    let assignedRole =
      settings &&
      typeof settings.defaultUserRole === "string" &&
      settings.defaultUserRole.trim()
        ? settings.defaultUserRole.trim().toLowerCase()
        : "student";
    if (assignedRole === "admin") {
      assignedRole = "student";
    }
    const roleDef = await resolveRoleDefinition(assignedRole);
    if (!roleDef || !roleDef.isActive) {
      assignedRole = "student";
    } else {
      assignedRole = roleDef.name;
    }

    const requireEmailVerification = settings
      ? settings.requireEmailVerification !== false
      : true;
    const now = new Date();

    const user = await User.create({
      name: trimmedName,
      email: normalizedEmail,
      password,
      role: assignedRole,
      isActive: true,
      isEmailVerified: !requireEmailVerification,
      emailVerifiedAt: requireEmailVerification ? null : now,
    });

    if (requireEmailVerification) {
      const { rawToken } = await issueSecurityToken(
        user._id,
        "email_verification",
        getEmailVerificationTtlMs()
      );

      await sendVerificationEmail({
        to: user.email,
        name: user.name,
        token: rawToken,
      });
    }

    const telemetry = buildClientTelemetry(req);
    await logActivity({
      actorId: user._id,
      actorEmail: user.email,
      actorRole: user.role,
      action: "USER_REGISTERED",
      resourceType: "user",
      resourceId: user._id.toString(),
      status: "success",
      details: {
        role: user.role,
        requiresVerification: requireEmailVerification,
      },
      ipDisplay: telemetry.ipDisplay,
    });

    return res.status(201).json({
      message: requireEmailVerification
        ? "Registration successful. Please verify your email address before signing in."
        : "Registration successful. You can now sign in.",
      requiresVerification: requireEmailVerification,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        isEmailVerified: user.isEmailVerified,
      },
    });
  } catch (err) {
    if (err && err.code === 11000) {
      return res.status(409).json({
        code: "EMAIL_IN_USE",
        message: "Email already in use",
      });
    }
    return res.status(500).json({
      code: "SERVER_ERROR",
      message: "Unable to complete registration.",
    });
  }
};

const verifyEmail = async (req, res) => {
  try {
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const { token } = body;

    if (!isNonEmptyString(token)) {
      return res.status(400).json({
        code: "VALIDATION_ERROR",
        message: "Verification token is required.",
      });
    }

    const now = new Date();
    const tokenHash = hashToken(token.trim());

    const tokenDoc = await SecurityToken.findOneAndUpdate(
      {
        tokenHash,
        type: "email_verification",
        usedAt: null,
        expiresAt: { $gt: now },
      },
      { $set: { usedAt: now } },
      { new: true }
    );

    if (!tokenDoc) {
      return res.status(400).json({
        code: "INVALID_OR_EXPIRED_TOKEN",
        message: "Verification token is invalid or has expired.",
      });
    }

    const updatedUser = await User.findByIdAndUpdate(
      tokenDoc.userId,
      {
        $set: {
          isEmailVerified: true,
          emailVerifiedAt: now,
        },
      },
      { new: true }
    );

    if (!updatedUser) {
      return res.status(400).json({
        code: "INVALID_OR_EXPIRED_TOKEN",
        message: "Verification token is invalid or has expired.",
      });
    }

    return res.status(200).json({
      message: "Email verified successfully. You can now sign in.",
      verified: true,
    });
  } catch (err) {
    return res.status(500).json({
      code: "SERVER_ERROR",
      message: "Unable to verify email address.",
    });
  }
};

const resendVerification = async (req, res) => {
  try {
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const { email } = body;

    if (!isNonEmptyString(email)) {
      return res.status(400).json({
        code: "VALIDATION_ERROR",
        message: "Email address is required.",
      });
    }

    const normalizedEmail = email.trim().toLowerCase();
    if (!EMAIL_REGEX.test(normalizedEmail)) {
      return res.status(400).json({
        code: "VALIDATION_ERROR",
        message: "Please provide a valid email address.",
      });
    }

    const user = await User.findOne({ email: normalizedEmail });
    if (user && !user.isEmailVerified) {
      const { rawToken } = await issueSecurityToken(
        user._id,
        "email_verification",
        getEmailVerificationTtlMs()
      );
      await sendVerificationEmail({
        to: user.email,
        name: user.name,
        token: rawToken,
      });
    }

    return res.status(200).json({
      message:
        "If an unverified account exists for that email, a verification link has been sent.",
    });
  } catch (err) {
    return res.status(500).json({
      code: "SERVER_ERROR",
      message: "Unable to process verification email request.",
    });
  }
};

const login = async (req, res) => {
  try {
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const { email, password, deviceLabel } = body;

    if (
      !isNonEmptyString(email) ||
      typeof password !== "string" ||
      password.length === 0 ||
      (deviceLabel !== undefined && typeof deviceLabel !== "string")
    ) {
      return res.status(400).json({
        code: "VALIDATION_ERROR",
        message: "Email and password must be valid non-empty strings.",
      });
    }

    const jwtSecret = getJwtSecret();
    const normalizedEmail = email.trim().toLowerCase();
    const telemetry = buildClientTelemetry(req, deviceLabel);
    const emailHash = hashTelemetry(normalizedEmail);
    const now = new Date();

    const user = await User.findOne({ email: normalizedEmail });

    if (user && user.lockoutUntil && user.lockoutUntil > now) {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((user.lockoutUntil.getTime() - now.getTime()) / 1000)
      );

      await LoginHistory.create({
        userId: user._id,
        emailHash,
        status: "blocked_lockout",
        failureReason: "account_locked",
        sessionId: null,
        deviceFingerprint: telemetry.deviceInfo.deviceFingerprint,
        deviceInfo: {
          browser: telemetry.deviceInfo.browser,
          os: telemetry.deviceInfo.os,
          deviceType: telemetry.deviceInfo.deviceType,
          deviceLabel: telemetry.deviceInfo.deviceLabel,
        },
        ipEncrypted: telemetry.ipEncrypted,
        ipDisplay: telemetry.ipDisplay,
        ipHash: telemetry.ipHash,
        isSuspicious: true,
        createdAt: now,
      });

      await createSecurityAlert({
        userId: user._id,
        type: "LOCKED_OUT_LOGIN_ATTEMPT",
        severity: "high",
        title: "Login attempt on locked account",
        message: `A sign-in attempt from ${telemetry.deviceInfo.deviceLabel} (${telemetry.ipDisplay}) was blocked while your account was locked.`,
        telemetry,
        userForEmail: user,
      });

      return res.status(423).json({
        code: "ACCOUNT_LOCKED",
        message:
          "Account is temporarily locked due to multiple failed login attempts.",
        lockedUntil: user.lockoutUntil,
        retryAfterSeconds,
      });
    }

    if (user && user.lockoutUntil && user.lockoutUntil <= now) {
      await User.findOneAndUpdate(
        { _id: user._id, lockoutUntil: { $lte: now } },
        {
          $set: {
            failedLoginAttempts: 0,
            lockoutUntil: null,
            lastFailedLoginAt: null,
          },
        }
      );
      user.failedLoginAttempts = 0;
      user.lockoutUntil = null;
      user.lastFailedLoginAt = null;
    }

    const isMatch = user
      ? await user.comparePassword(password)
      : await verifyDummyTimingHash(password);

    if (!isMatch) {
      if (user) {
        const maxAttempts = getMaxFailedLoginAttempts();
        const lockoutDurationMs = getLockoutDurationMs();

        const updatedUser = await User.findOneAndUpdate(
          { _id: user._id },
          {
            $inc: { failedLoginAttempts: 1 },
            $set: { lastFailedLoginAt: now },
          },
          { new: true }
        );

        const attempts = updatedUser
          ? updatedUser.failedLoginAttempts
          : (user.failedLoginAttempts || 0) + 1;
        const isSpike = attempts >= 3;

        await LoginHistory.create({
          userId: user._id,
          emailHash,
          status: "failed",
          failureReason: "invalid_password",
          sessionId: null,
          deviceFingerprint: telemetry.deviceInfo.deviceFingerprint,
          deviceInfo: {
            browser: telemetry.deviceInfo.browser,
            os: telemetry.deviceInfo.os,
            deviceType: telemetry.deviceInfo.deviceType,
            deviceLabel: telemetry.deviceInfo.deviceLabel,
          },
          ipEncrypted: telemetry.ipEncrypted,
          ipDisplay: telemetry.ipDisplay,
          ipHash: telemetry.ipHash,
          isSuspicious: isSpike,
          createdAt: now,
        });

        if (attempts >= maxAttempts) {
          const nextLockoutUntil = new Date(now.getTime() + lockoutDurationMs);
          const lockTransition = await User.findOneAndUpdate(
            {
              _id: user._id,
              $or: [
                { lockoutUntil: null },
                { lockoutUntil: { $lte: now } },
              ],
            },
            {
              $set: { lockoutUntil: nextLockoutUntil },
              $inc: { lockoutCount: 1 },
            },
            { new: true }
          );

          const effectiveLockedUntil =
            (lockTransition && lockTransition.lockoutUntil) ||
            (updatedUser && updatedUser.lockoutUntil) ||
            nextLockoutUntil;

          const retryAfterSeconds = Math.max(
            1,
            Math.ceil(
              (new Date(effectiveLockedUntil).getTime() - now.getTime()) / 1000
            )
          );

          if (lockTransition) {
            await createSecurityAlert({
              userId: user._id,
              type: "ACCOUNT_LOCKED",
              severity: "high",
              title: "Account temporarily locked",
              message: `Your account was locked after ${maxAttempts} consecutive failed login attempts from ${telemetry.deviceInfo.deviceLabel} (${telemetry.ipDisplay}).`,
              telemetry,
              userForEmail: user,
            });
          }

          return res.status(423).json({
            code: "ACCOUNT_LOCKED",
            message:
              "Account is temporarily locked due to too many failed login attempts.",
            lockedUntil: effectiveLockedUntil,
            retryAfterSeconds,
          });
        }

        if (attempts >= 3) {
          await createSecurityAlert({
            userId: user._id,
            type: "FAILED_LOGIN_SPIKE",
            severity: "medium",
            title: "Multiple failed login attempts detected",
            message: `${attempts} failed sign-in attempts detected from ${telemetry.deviceInfo.deviceLabel} (${telemetry.ipDisplay}).`,
            telemetry,
          });
        }

        return res.status(401).json({
          code: "INVALID_CREDENTIALS",
          message: "Invalid email or password",
          attemptsRemaining: Math.max(0, maxAttempts - attempts),
        });
      }

      await LoginHistory.create({
        userId: null,
        emailHash,
        status: "failed",
        failureReason: "user_not_found",
        sessionId: null,
        deviceFingerprint: telemetry.deviceInfo.deviceFingerprint,
        deviceInfo: {
          browser: telemetry.deviceInfo.browser,
          os: telemetry.deviceInfo.os,
          deviceType: telemetry.deviceInfo.deviceType,
          deviceLabel: telemetry.deviceInfo.deviceLabel,
        },
        ipEncrypted: telemetry.ipEncrypted,
        ipDisplay: telemetry.ipDisplay,
        ipHash: telemetry.ipHash,
        isSuspicious: false,
        createdAt: now,
      });

      return res.status(401).json({
        code: "INVALID_CREDENTIALS",
        message: "Invalid email or password",
      });
    }

    if (user.isActive === false) {
      if (user.isModified()) {
        await user.save();
      }

      await LoginHistory.create({
        userId: user._id,
        emailHash,
        status: "failed",
        failureReason: "account_disabled",
        sessionId: null,
        deviceFingerprint: telemetry.deviceInfo.deviceFingerprint,
        deviceInfo: {
          browser: telemetry.deviceInfo.browser,
          os: telemetry.deviceInfo.os,
          deviceType: telemetry.deviceInfo.deviceType,
          deviceLabel: telemetry.deviceInfo.deviceLabel,
        },
        ipEncrypted: telemetry.ipEncrypted,
        ipDisplay: telemetry.ipDisplay,
        ipHash: telemetry.ipHash,
        isSuspicious: true,
        createdAt: now,
      });

      await logActivity({
        actorId: user._id,
        actorEmail: user.email,
        actorRole: user.role || "student",
        action: "LOGIN_BLOCKED_DISABLED",
        resourceType: "user",
        resourceId: user._id.toString(),
        status: "denied",
        details: { reason: "account_disabled" },
        ipDisplay: telemetry.ipDisplay,
      });

      return res.status(403).json({
        code: "ACCOUNT_DISABLED",
        message:
          "Your account has been disabled. Please contact an administrator.",
      });
    }

    const settings = await getPlatformSettings();
    const requireEmailVerification = settings
      ? settings.requireEmailVerification !== false
      : true;

    if (requireEmailVerification && !user.isEmailVerified) {
      if (user.isModified()) {
        await user.save();
      }

      await LoginHistory.create({
        userId: user._id,
        emailHash,
        status: "blocked_unverified",
        failureReason: "email_not_verified",
        sessionId: null,
        deviceFingerprint: telemetry.deviceInfo.deviceFingerprint,
        deviceInfo: {
          browser: telemetry.deviceInfo.browser,
          os: telemetry.deviceInfo.os,
          deviceType: telemetry.deviceInfo.deviceType,
          deviceLabel: telemetry.deviceInfo.deviceLabel,
        },
        ipEncrypted: telemetry.ipEncrypted,
        ipDisplay: telemetry.ipDisplay,
        ipHash: telemetry.ipHash,
        isSuspicious: false,
        createdAt: now,
      });

      return res.status(403).json({
        code: "EMAIL_NOT_VERIFIED",
        message: "Please verify your email address before signing in.",
      });
    }

    // Successful verified login: reset lockout state & migrate legacy bcrypt hash if needed
    user.failedLoginAttempts = 0;
    user.lastFailedLoginAt = null;
    user.lockoutUntil = null;

    if (isLegacyBcryptHash(user.password)) {
      user.password = await hashPassword(password);
      user.$locals.skipPasswordHash = true;
    }

    await user.save();

    const [priorActiveSessions, priorSuccessCount, seenDeviceHistory] =
      await Promise.all([
        Session.find({
          userId: user._id,
          isActive: true,
          revokedAt: null,
          expiresAt: { $gt: now },
        }).select("_id deviceFingerprint deviceInfo"),
        LoginHistory.countDocuments({ userId: user._id, status: "success" }),
        LoginHistory.exists({
          userId: user._id,
          status: "success",
          deviceFingerprint: telemetry.deviceInfo.deviceFingerprint,
        }),
      ]);

    const revokeResult = await Session.updateMany(
      { userId: user._id, isActive: true },
      {
        $set: {
          isActive: false,
          revokedAt: now,
          revokedReason: "duplicate_session_prevented",
        },
      }
    );

    const replacedPreviousSessions = revokeResult.modifiedCount || 0;
    const priorOtherDeviceSession = priorActiveSessions.find(
      (s) => s.deviceFingerprint !== telemetry.deviceInfo.deviceFingerprint
    );
    const replacedOtherDevice = Boolean(priorOtherDeviceSession);
    const isNewDevice = priorSuccessCount > 0 && !seenDeviceHistory;

    const sessionTtlMs = getSessionTtlMs();
    const sessionCreatedAt = new Date();
    const expiresAt = new Date(sessionCreatedAt.getTime() + sessionTtlMs);
    const jti = generateOpaqueToken(32);

    const session = await Session.create({
      userId: user._id,
      tokenHash: hashToken(jti),
      deviceFingerprint: telemetry.deviceInfo.deviceFingerprint,
      deviceInfo: {
        browser: telemetry.deviceInfo.browser,
        os: telemetry.deviceInfo.os,
        deviceType: telemetry.deviceInfo.deviceType,
        deviceLabel: telemetry.deviceInfo.deviceLabel,
      },
      ipEncrypted: telemetry.ipEncrypted,
      ipDisplay: telemetry.ipDisplay,
      ipHash: telemetry.ipHash,
      userAgentEncrypted: telemetry.userAgentEncrypted,
      isActive: true,
      expiresAt,
      lastActiveAt: sessionCreatedAt,
      createdAt: sessionCreatedAt,
    });

    // Race-safety sweep ensuring exactly one active session survives under concurrent logins
    // via strict total-order tie-breaker on (createdAt, _id).
    await Session.updateMany(
      {
        userId: user._id,
        isActive: true,
        $or: [
          { createdAt: { $lt: session.createdAt } },
          { createdAt: session.createdAt, _id: { $lt: session._id } },
        ],
      },
      {
        $set: {
          isActive: false,
          revokedAt: sessionCreatedAt,
          revokedReason: "duplicate_session_prevented",
        },
      }
    );

    const newerActiveExists = await Session.exists({
      userId: user._id,
      isActive: true,
      $or: [
        { createdAt: { $gt: session.createdAt } },
        { createdAt: session.createdAt, _id: { $gt: session._id } },
      ],
    });
    if (newerActiveExists) {
      await Session.updateOne(
        { _id: session._id, isActive: true },
        {
          $set: {
            isActive: false,
            revokedAt: new Date(),
            revokedReason: "duplicate_session_prevented",
          },
        }
      );
    }

    await LoginHistory.create({
      userId: user._id,
      emailHash,
      status: "success",
      failureReason: null,
      sessionId: session._id,
      deviceFingerprint: telemetry.deviceInfo.deviceFingerprint,
      deviceInfo: {
        browser: telemetry.deviceInfo.browser,
        os: telemetry.deviceInfo.os,
        deviceType: telemetry.deviceInfo.deviceType,
        deviceLabel: telemetry.deviceInfo.deviceLabel,
      },
      ipEncrypted: telemetry.ipEncrypted,
      ipDisplay: telemetry.ipDisplay,
      ipHash: telemetry.ipHash,
      isSuspicious: Boolean(isNewDevice || replacedOtherDevice),
      createdAt: now,
    });

    if (replacedOtherDevice) {
      const prevLabel =
        (priorOtherDeviceSession.deviceInfo &&
          priorOtherDeviceSession.deviceInfo.deviceLabel) ||
        "another device";
      await createSecurityAlert({
        userId: user._id,
        type: "DUPLICATE_SESSION_PREVENTED",
        severity: "medium",
        title: "Previous device session signed out",
        message: `Your previous active session on "${prevLabel}" was signed out because a new login occurred from "${telemetry.deviceInfo.deviceLabel}".`,
        telemetry,
      });
    }

    if (isNewDevice) {
      await createSecurityAlert({
        userId: user._id,
        type: "NEW_DEVICE_LOGIN",
        severity: "medium",
        title: "Sign-in from a new device",
        message: `A new sign-in was recorded from ${telemetry.deviceInfo.deviceLabel} (${telemetry.ipDisplay}).`,
        telemetry,
      });
    }

    const authz = await resolveUserAuthorization(user);

    const token = jwt.sign(
      {
        userId: user._id.toString(),
        sid: session._id.toString(),
        jti,
      },
      jwtSecret,
      { expiresIn: Math.max(1, Math.floor(sessionTtlMs / 1000)) }
    );

    setAuthCookie(res, req, token, sessionTtlMs);

    await logActivity({
      actorId: user._id,
      actorEmail: user.email,
      actorRole: authz.role,
      action: "USER_LOGIN",
      resourceType: "session",
      resourceId: session._id.toString(),
      status: "success",
      details: {
        deviceLabel: telemetry.deviceInfo.deviceLabel,
        replacedPreviousSessions,
      },
      ipDisplay: telemetry.ipDisplay,
    });

    return res.status(200).json({
      token,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: authz.role,
        roleDisplayName: authz.roleDisplayName,
        permissions: authz.permissions,
        isEmailVerified: Boolean(user.isEmailVerified),
        isActive: user.isActive !== false,
      },
      session: {
        id: session._id,
        deviceInfo: session.deviceInfo,
        ipDisplay: session.ipDisplay,
        createdAt: session.createdAt,
        expiresAt: session.expiresAt,
      },
      replacedPreviousSessions,
    });
  } catch (err) {
    return res.status(500).json({
      code: "SERVER_ERROR",
      message: "Unable to complete login.",
    });
  }
};

const logout = async (req, res) => {
  try {
    if (req.sessionId) {
      await Session.updateOne(
        { _id: req.sessionId, userId: req.userId, isActive: true },
        {
          $set: {
            isActive: false,
            revokedAt: new Date(),
            revokedReason: "user_logout",
          },
        }
      );
    }

    clearAuthCookie(res, req);

    return res.status(200).json({
      message: "Logged out successfully",
    });
  } catch (err) {
    return res.status(500).json({
      code: "SERVER_ERROR",
      message: "Unable to complete logout.",
    });
  }
};

const getMe = async (req, res) => {
  try {
    const user = await User.findById(req.userId).select(
      "-password -passwordHistory"
    );
    if (!user) {
      return res.status(404).json({
        code: "USER_NOT_FOUND",
        message: "User not found",
      });
    }

    const authz = req.authz || (await resolveUserAuthorization(user));

    return res.status(200).json({
      user: {
        id: user._id,
        _id: user._id,
        name: user.name,
        email: user.email,
        role: authz.role,
        roleDisplayName: authz.roleDisplayName,
        permissions: authz.permissions,
        isActive: user.isActive !== false,
        isEmailVerified: user.isEmailVerified,
        emailVerifiedAt: user.emailVerifiedAt,
        passwordChangedAt: user.passwordChangedAt,
        createdAt: user.createdAt,
      },
      currentSessionId: req.sessionId,
    });
  } catch (err) {
    return res.status(500).json({
      code: "SERVER_ERROR",
      message: "Server error",
    });
  }
};

const forgotPassword = async (req, res) => {
  try {
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const { email } = body;

    if (!isNonEmptyString(email)) {
      return res.status(400).json({
        code: "VALIDATION_ERROR",
        message: "Email address is required.",
      });
    }

    const normalizedEmail = email.trim().toLowerCase();
    if (!EMAIL_REGEX.test(normalizedEmail)) {
      return res.status(400).json({
        code: "VALIDATION_ERROR",
        message: "Please provide a valid email address.",
      });
    }

    const user = await User.findOne({ email: normalizedEmail });
    if (user) {
      const { rawToken } = await issueSecurityToken(
        user._id,
        "password_reset",
        getPasswordResetTtlMs()
      );
      await sendPasswordResetEmail({
        to: user.email,
        name: user.name,
        token: rawToken,
      });
    }

    return res.status(200).json({
      message:
        "If an account with that email exists, a password reset link has been sent.",
    });
  } catch (err) {
    return res.status(500).json({
      code: "SERVER_ERROR",
      message: "Unable to process password reset request.",
    });
  }
};

const resetPassword = async (req, res) => {
  try {
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const { token, newPassword } = body;

    if (
      !isNonEmptyString(token) ||
      typeof newPassword !== "string" ||
      newPassword.length === 0
    ) {
      return res.status(400).json({
        code: "VALIDATION_ERROR",
        message: "Reset token and new password are required.",
      });
    }

    const now = new Date();
    const tokenHash = hashToken(token.trim());

    const tokenDoc = await SecurityToken.findOne({
      tokenHash,
      type: "password_reset",
      usedAt: null,
      expiresAt: { $gt: now },
    });

    if (!tokenDoc) {
      return res.status(400).json({
        code: "INVALID_OR_EXPIRED_TOKEN",
        message: "Password reset token is invalid or has expired.",
      });
    }

    const user = await User.findById(tokenDoc.userId);
    if (!user) {
      return res.status(400).json({
        code: "INVALID_OR_EXPIRED_TOKEN",
        message: "Password reset token is invalid or has expired.",
      });
    }

    const strength = validatePasswordStrength(newPassword, {
      name: user.name,
      email: user.email,
    });
    if (!strength.valid) {
      return res.status(400).json({
        code: "WEAK_PASSWORD",
        message:
          strength.errors[0] || "Password does not meet security requirements.",
        errors: strength.errors,
      });
    }

    try {
      await assertPasswordHistoryAllowed(newPassword, user);
    } catch (policyErr) {
      if (policyErr && policyErr.code === "PASSWORD_REUSED") {
        return res.status(400).json({
          code: "PASSWORD_REUSED",
          message: policyErr.message,
        });
      }
      throw policyErr;
    }

    const consumedToken = await SecurityToken.findOneAndUpdate(
      {
        _id: tokenDoc._id,
        usedAt: null,
        expiresAt: { $gt: now },
      },
      { $set: { usedAt: now } },
      { new: true }
    );

    if (!consumedToken) {
      return res.status(400).json({
        code: "INVALID_OR_EXPIRED_TOKEN",
        message: "Password reset token is invalid or has expired.",
      });
    }

    appendPasswordHistory(user, user.password, now);
    user.password = newPassword;
    user.passwordChangedAt = now;
    user.failedLoginAttempts = 0;
    user.lastFailedLoginAt = null;
    user.lockoutUntil = null;
    await user.save();

    await Session.updateMany(
      { userId: user._id, isActive: true },
      {
        $set: {
          isActive: false,
          revokedAt: now,
          revokedReason: "password_reset",
        },
      }
    );

    const telemetry = buildClientTelemetry(req);
    await createSecurityAlert({
      userId: user._id,
      type: "PASSWORD_RESET",
      severity: "medium",
      title: "Password was reset",
      message: `Your password was reset via recovery token from ${telemetry.deviceInfo.deviceLabel} (${telemetry.ipDisplay}). All active sessions were signed out.`,
      telemetry,
      userForEmail: user,
    });

    return res.status(200).json({
      message: "Password reset successfully. Please sign in.",
    });
  } catch (err) {
    return res.status(500).json({
      code: "SERVER_ERROR",
      message: "Unable to reset password.",
    });
  }
};

const updatePassword = async (req, res) => {
  try {
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const { currentPassword, newPassword } = body;

    if (
      typeof currentPassword !== "string" ||
      currentPassword.length === 0 ||
      typeof newPassword !== "string" ||
      newPassword.length === 0
    ) {
      return res.status(400).json({
        code: "VALIDATION_ERROR",
        message: "Current password and new password are required.",
      });
    }

    const user = await User.findById(req.userId);
    if (!user) {
      return res.status(404).json({
        code: "USER_NOT_FOUND",
        message: "User not found",
      });
    }

    const telemetry = buildClientTelemetry(req);
    const now = new Date();

    const currentMatches = await user.comparePassword(currentPassword);
    if (!currentMatches) {
      await createSecurityAlert({
        userId: user._id,
        type: "SUSPICIOUS_PASSWORD_CHANGE",
        severity: "high",
        title: "Failed password change attempt",
        message: `An attempt to change your password failed current password verification from ${telemetry.deviceInfo.deviceLabel} (${telemetry.ipDisplay}).`,
        telemetry,
        userForEmail: user,
      });

      return res.status(401).json({
        code: "INVALID_CURRENT_PASSWORD",
        message: "Current password is incorrect.",
      });
    }

    const strength = validatePasswordStrength(newPassword, {
      name: user.name,
      email: user.email,
    });
    if (!strength.valid) {
      return res.status(400).json({
        code: "WEAK_PASSWORD",
        message:
          strength.errors[0] || "Password does not meet security requirements.",
        errors: strength.errors,
      });
    }

    try {
      await assertPasswordHistoryAllowed(newPassword, user);
    } catch (policyErr) {
      if (policyErr && policyErr.code === "PASSWORD_REUSED") {
        return res.status(400).json({
          code: "PASSWORD_REUSED",
          message: policyErr.message,
        });
      }
      throw policyErr;
    }

    appendPasswordHistory(user, user.password, now);
    user.password = newPassword;
    user.passwordChangedAt = now;
    await user.save();

    await Session.updateMany(
      { userId: user._id, isActive: true },
      {
        $set: {
          isActive: false,
          revokedAt: now,
          revokedReason: "password_changed",
        },
      }
    );

    clearAuthCookie(res, req);

    await createSecurityAlert({
      userId: user._id,
      type: "PASSWORD_CHANGED",
      severity: "medium",
      title: "Password changed",
      message: `Your account password was changed from ${telemetry.deviceInfo.deviceLabel} (${telemetry.ipDisplay}). All active sessions have been signed out.`,
      telemetry,
    });

    return res.status(200).json({
      message: "Password updated successfully. Please sign in again.",
      requiresReauth: true,
    });
  } catch (err) {
    return res.status(500).json({
      code: "SERVER_ERROR",
      message: "Unable to update password.",
    });
  }
};

const listSessions = async (req, res) => {
  try {
    const includeRevoked = req.query.includeRevoked === "true";
    const now = new Date();

    const filter = includeRevoked
      ? { userId: req.userId }
      : {
          userId: req.userId,
          isActive: true,
          revokedAt: null,
          expiresAt: { $gt: now },
        };

    const docs = await Session.find(filter)
      .sort({ isActive: -1, lastActiveAt: -1, createdAt: -1 })
      .limit(50);

    const sessions = docs.map((s) => ({
      id: s._id,
      deviceInfo: s.deviceInfo,
      ipDisplay: s.ipDisplay,
      isActive: s.isActive,
      isCurrent: s._id.toString() === req.sessionId,
      createdAt: s.createdAt,
      lastActiveAt: s.lastActiveAt,
      expiresAt: s.expiresAt,
      revokedAt: s.revokedAt,
      revokedReason: s.revokedReason,
    }));

    return res.status(200).json({
      sessions,
      policy: "single_device",
    });
  } catch (err) {
    return res.status(500).json({
      code: "SERVER_ERROR",
      message: "Unable to load sessions.",
    });
  }
};

const revokeSession = async (req, res) => {
  try {
    const { sessionId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(sessionId)) {
      return res.status(404).json({
        code: "SESSION_NOT_FOUND",
        message: "Session not found",
      });
    }

    const session = await Session.findOne({
      _id: sessionId,
      userId: req.userId,
    });

    if (!session) {
      return res.status(404).json({
        code: "SESSION_NOT_FOUND",
        message: "Session not found",
      });
    }

    const now = new Date();
    const revokedCurrent = session._id.toString() === req.sessionId;

    if (session.isActive) {
      session.isActive = false;
      session.revokedAt = now;
      session.revokedReason = "user_revoked";
      await session.save();

      const telemetry = buildClientTelemetry(req);
      const targetDevice =
        (session.deviceInfo && session.deviceInfo.deviceLabel) || "device";
      await createSecurityAlert({
        userId: req.userId,
        type: "SESSION_REVOKED",
        severity: "low",
        title: "Session revoked",
        message: `Session on "${targetDevice}" (${session.ipDisplay}) was manually revoked.`,
        telemetry,
      });
    }

    if (revokedCurrent) {
      clearAuthCookie(res, req);
    }

    return res.status(200).json({
      message: "Session revoked successfully",
      revokedCurrent,
    });
  } catch (err) {
    return res.status(500).json({
      code: "SERVER_ERROR",
      message: "Unable to revoke session.",
    });
  }
};

const revokeAllSessions = async (req, res) => {
  try {
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const includeCurrent = Boolean(body.includeCurrent);
    const now = new Date();

    const query = { userId: req.userId, isActive: true };
    if (!includeCurrent && req.sessionId) {
      query._id = { $ne: req.sessionId };
    }

    const result = await Session.updateMany(query, {
      $set: {
        isActive: false,
        revokedAt: now,
        revokedReason: "user_revoked",
      },
    });

    if (includeCurrent) {
      clearAuthCookie(res, req);
    }

    if (result.modifiedCount > 0) {
      const telemetry = buildClientTelemetry(req);
      await createSecurityAlert({
        userId: req.userId,
        type: "SESSION_REVOKED",
        severity: "low",
        title: "Active sessions revoked",
        message: `${result.modifiedCount} active session(s) were revoked from your Security Center.`,
        telemetry,
      });
    }

    return res.status(200).json({
      message: "Sessions revoked successfully",
      revokedCount: result.modifiedCount || 0,
    });
  } catch (err) {
    return res.status(500).json({
      code: "SERVER_ERROR",
      message: "Unable to revoke sessions.",
    });
  }
};

const getLoginHistory = async (req, res) => {
  try {
    const parsedLimit = Number.parseInt(String(req.query.limit || "20"), 10);
    const parsedPage = Number.parseInt(String(req.query.page || "1"), 10);
    const limit =
      Number.isFinite(parsedLimit) && parsedLimit > 0
        ? Math.min(parsedLimit, 100)
        : 20;
    const page =
      Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1;
    const skip = (page - 1) * limit;

    const [items, total] = await Promise.all([
      LoginHistory.find({ userId: req.userId })
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit),
      LoginHistory.countDocuments({ userId: req.userId }),
    ]);

    const history = items.map((item) => ({
      id: item._id,
      status: item.status,
      failureReason: item.failureReason,
      deviceInfo: item.deviceInfo,
      ipDisplay: item.ipDisplay,
      isSuspicious: item.isSuspicious,
      createdAt: item.createdAt,
    }));

    return res.status(200).json({
      history,
      pagination: {
        page,
        limit,
        total,
      },
    });
  } catch (err) {
    return res.status(500).json({
      code: "SERVER_ERROR",
      message: "Unable to load login history.",
    });
  }
};

const getSecurityAlerts = async (req, res) => {
  try {
    const unreadOnly = req.query.unreadOnly === "true";
    const filter = { userId: req.userId };
    if (unreadOnly) {
      filter.acknowledged = false;
    }

    const [docs, unreadCount] = await Promise.all([
      SecurityAlert.find(filter).sort({ createdAt: -1 }).limit(100),
      SecurityAlert.countDocuments({ userId: req.userId, acknowledged: false }),
    ]);

    const alerts = docs.map((a) => ({
      id: a._id,
      _id: a._id,
      type: a.type,
      severity: a.severity,
      title: a.title,
      message: a.message,
      metadata: a.metadata,
      acknowledged: a.acknowledged,
      acknowledgedAt: a.acknowledgedAt,
      createdAt: a.createdAt,
    }));

    return res.status(200).json({
      alerts,
      unreadCount,
    });
  } catch (err) {
    return res.status(500).json({
      code: "SERVER_ERROR",
      message: "Unable to load security alerts.",
    });
  }
};

const acknowledgeSecurityAlert = async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(404).json({
        code: "ALERT_NOT_FOUND",
        message: "Security alert not found",
      });
    }

    const now = new Date();
    const alert = await SecurityAlert.findOneAndUpdate(
      { _id: id, userId: req.userId },
      { $set: { acknowledged: true, acknowledgedAt: now } },
      { new: true }
    );

    if (!alert) {
      return res.status(404).json({
        code: "ALERT_NOT_FOUND",
        message: "Security alert not found",
      });
    }

    return res.status(200).json({
      alert: {
        id: alert._id,
        _id: alert._id,
        type: alert.type,
        severity: alert.severity,
        title: alert.title,
        message: alert.message,
        metadata: alert.metadata,
        acknowledged: alert.acknowledged,
        acknowledgedAt: alert.acknowledgedAt,
        createdAt: alert.createdAt,
      },
    });
  } catch (err) {
    return res.status(500).json({
      code: "SERVER_ERROR",
      message: "Unable to acknowledge security alert.",
    });
  }
};

const acknowledgeAllSecurityAlerts = async (req, res) => {
  try {
    const now = new Date();
    const result = await SecurityAlert.updateMany(
      { userId: req.userId, acknowledged: false },
      { $set: { acknowledged: true, acknowledgedAt: now } }
    );

    return res.status(200).json({
      updatedCount: result.modifiedCount || 0,
    });
  } catch (err) {
    return res.status(500).json({
      code: "SERVER_ERROR",
      message: "Unable to acknowledge security alerts.",
    });
  }
};

module.exports = {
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
};
