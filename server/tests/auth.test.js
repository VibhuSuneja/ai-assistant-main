process.env.NODE_ENV = "test";
process.env.JWT_SECRET =
  process.env.JWT_SECRET || "test-jwt-secret-enterprise-auth-suite-2026";
process.env.DATA_ENCRYPTION_KEY =
  process.env.DATA_ENCRYPTION_KEY ||
  "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
process.env.GROQ_API_KEY = process.env.GROQ_API_KEY || "test-groq-key";
process.env.CLIENT_URL = process.env.CLIENT_URL || "http://localhost:3000";

const { describe, it, before, beforeEach, after } = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");

const { createApp } = require("../src/app");
const mailService = require("../src/services/mailService");
const { __resetRateLimitStore } = require("../src/middleware/rateLimit");
const { hashToken, verifyPassword } = require("../src/services/cryptoService");
const User = require("../src/models/User");
const SecurityToken = require("../src/models/SecurityToken");
const Session = require("../src/models/Session");
const LoginHistory = require("../src/models/LoginHistory");
const SecurityAlert = require("../src/models/SecurityAlert");

const MONGO_URI =
  process.env.TEST_MONGO_URI ||
  `mongodb://127.0.0.1:27017/ai_assistant_test_auth_${process.pid}`;

let server;
let baseUrl;
let userCounter = 0;

function uniqueEmail(prefix = "user") {
  userCounter += 1;
  return `${prefix}.${process.pid}.${userCounter}@example.com`;
}

async function api(path, { method = "GET", body, token, cookie, headers = {} } = {}) {
  const reqHeaders = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/124.0.0.0",
    ...headers,
  };
  if (body !== undefined) {
    reqHeaders["Content-Type"] = "application/json";
  }
  if (token) {
    reqHeaders.Authorization = `Bearer ${token}`;
  }
  if (cookie) {
    reqHeaders.Cookie = cookie;
  }

  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: reqHeaders,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }

  return {
    status: res.status,
    headers: res.headers,
    setCookies: res.headers.getSetCookie(),
    data,
  };
}

async function registerAndVerifyUser({
  name = "Alice Tester",
  email = uniqueEmail("alice"),
  password = "StrongPass!901",
} = {}) {
  const reg = await api("/api/auth/register", {
    method: "POST",
    body: { name, email, password },
  });
  assert.equal(reg.status, 201);

  const outbox = mailService.__getTestOutbox();
  const verifMail = [...outbox]
    .reverse()
    .find((m) => m.to === email.toLowerCase() && m.type === "email_verification");
  assert.ok(verifMail && verifMail.token, "Verification email token must be queued");

  const ver = await api("/api/auth/verify-email", {
    method: "POST",
    body: { token: verifMail.token },
  });
  assert.equal(ver.status, 200);
  assert.equal(ver.data.verified, true);

  return { name, email: email.toLowerCase(), password, userId: reg.data.user.id };
}

describe("R1: Registration, Password Policies, and Account Recovery", () => {
  before(async () => {
    await mongoose.connect(MONGO_URI);
    const app = createApp();
    await new Promise((resolve) => {
      server = app.listen(0, "127.0.0.1", resolve);
    });
    const addr = server.address();
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  beforeEach(() => {
    mailService.__clearTestOutbox();
    __resetRateLimitStore();
  });

  after(async () => {
    if (mongoose.connection.readyState === 1) {
      await mongoose.connection.dropDatabase();
      await mongoose.disconnect();
    }
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it("enforces email verification gate on registration, blocks unverified login, and validates/consumes tokens once", async () => {
    const email = uniqueEmail("verifygate");
    const password = "Crimson!Vault91";

    const reg = await api("/api/auth/register", {
      method: "POST",
      body: { name: "Verify Gate", email, password },
    });

    assert.equal(reg.status, 201);
    assert.equal(reg.data.requiresVerification, true);
    assert.equal(reg.data.user.isEmailVerified, false);
    assert.equal(reg.data.token, undefined);
    assert.equal(
      reg.setCookies.some((c) => c.startsWith("ai_auth_token=")),
      false,
      "Registration must not set an auth session cookie before verification"
    );

    // Unverified login must be rejected with 403 EMAIL_NOT_VERIFIED and logged
    const unverifiedLogin = await api("/api/auth/login", {
      method: "POST",
      body: { email, password },
    });
    assert.equal(unverifiedLogin.status, 403);
    assert.equal(unverifiedLogin.data.code, "EMAIL_NOT_VERIFIED");
    assert.equal(unverifiedLogin.data.token, undefined);

    const blockedLog = await LoginHistory.findOne({
      userId: reg.data.user.id,
      status: "blocked_unverified",
    });
    assert.ok(blockedLog, "Unverified login attempt must be recorded in LoginHistory");

    // Invalid and tampered verification tokens must be rejected
    const invalidRes = await api("/api/auth/verify-email", {
      method: "POST",
      body: { token: "nonexistent-tampered-token-123456" },
    });
    assert.equal(invalidRes.status, 400);
    assert.equal(invalidRes.data.code, "INVALID_OR_EXPIRED_TOKEN");

    // Valid token from test outbox verifies once and rejects reuse
    const outbox = mailService.__getTestOutbox();
    const mail = outbox.find(
      (m) => m.to === email && m.type === "email_verification"
    );
    assert.ok(mail && mail.token);
    assert.ok(mail.link.includes("/verify-email?token="));

    const dbToken = await SecurityToken.findOne({
      userId: reg.data.user.id,
      type: "email_verification",
    });
    assert.ok(dbToken);
    assert.notEqual(dbToken.tokenHash, mail.token);
    assert.equal(dbToken.tokenHash, hashToken(mail.token));

    const verifyOk = await api("/api/auth/verify-email", {
      method: "POST",
      body: { token: mail.token },
    });
    assert.equal(verifyOk.status, 200);
    assert.equal(verifyOk.data.verified, true);

    const reuseRes = await api("/api/auth/verify-email", {
      method: "POST",
      body: { token: mail.token },
    });
    assert.equal(reuseRes.status, 400);
    assert.equal(reuseRes.data.code, "INVALID_OR_EXPIRED_TOKEN");

    // Verified user can now sign in and access protected route
    const loginRes = await api("/api/auth/login", {
      method: "POST",
      body: { email, password },
    });
    assert.equal(loginRes.status, 200);
    assert.ok(loginRes.data.token);
    assert.equal(loginRes.data.user.isEmailVerified, true);

    const meRes = await api("/api/auth/me", { token: loginRes.data.token });
    assert.equal(meRes.status, 200);
    assert.equal(meRes.data.user.email, email);
  });

  it("rejects expired verification tokens and enforces duplicate email 409", async () => {
    const email = uniqueEmail("expiredverif");
    const password = "Cobalt!Shield92";

    const reg = await api("/api/auth/register", {
      method: "POST",
      body: { name: "Expired Verif", email, password },
    });
    assert.equal(reg.status, 201);

    // Duplicate email must return 409
    const dup = await api("/api/auth/register", {
      method: "POST",
      body: { name: "Expired Verif", email, password },
    });
    assert.equal(dup.status, 409);
    assert.equal(dup.data.code, "EMAIL_IN_USE");

    const mail = mailService
      .__getTestOutbox()
      .find((m) => m.to === email && m.type === "email_verification");
    assert.ok(mail && mail.token);

    // Backdate token expiration in DB
    await SecurityToken.updateOne(
      { tokenHash: hashToken(mail.token) },
      { $set: { expiresAt: new Date(Date.now() - 60_000) } }
    );

    const expiredRes = await api("/api/auth/verify-email", {
      method: "POST",
      body: { token: mail.token },
    });
    assert.equal(expiredRes.status, 400);
    assert.equal(expiredRes.data.code, "INVALID_OR_EXPIRED_TOKEN");
  });

  it("resend-verification issues fresh token, invalidates prior unused tokens, and preserves anti-enumeration", async () => {
    const email = uniqueEmail("resend");
    await api("/api/auth/register", {
      method: "POST",
      body: { name: "Resend User", email, password: "Amber!Beacon93" },
    });

    const firstToken = mailService
      .__getTestOutbox()
      .find((m) => m.to === email && m.type === "email_verification").token;
    mailService.__clearTestOutbox();

    // Non-existent account returns generic 200 without sending email
    const unknownRes = await api("/api/auth/resend-verification", {
      method: "POST",
      body: { email: uniqueEmail("nobody") },
    });
    assert.equal(unknownRes.status, 200);
    assert.equal(mailService.__getTestOutbox().length, 0);

    // Existing unverified account gets a fresh token; old token is invalidated
    const resendRes = await api("/api/auth/resend-verification", {
      method: "POST",
      body: { email },
    });
    assert.equal(resendRes.status, 200);

    const secondToken = mailService
      .__getTestOutbox()
      .find((m) => m.to === email && m.type === "email_verification")?.token;
    assert.ok(secondToken);
    assert.notEqual(secondToken, firstToken);

    const oldAttempt = await api("/api/auth/verify-email", {
      method: "POST",
      body: { token: firstToken },
    });
    assert.equal(oldAttempt.status, 400);
    assert.equal(oldAttempt.data.code, "INVALID_OR_EXPIRED_TOKEN");

    const newAttempt = await api("/api/auth/verify-email", {
      method: "POST",
      body: { token: secondToken },
    });
    assert.equal(newAttempt.status, 200);
    assert.equal(newAttempt.data.verified, true);

    // Resend for already-verified account still returns 200 and sends no email
    mailService.__clearTestOutbox();
    const afterVerifyResend = await api("/api/auth/resend-verification", {
      method: "POST",
      body: { email },
    });
    assert.equal(afterVerifyResend.status, 200);
    assert.equal(mailService.__getTestOutbox().length, 0);
  });

  it("rejects weak passwords across all policy rules and safely hashes passwords starting with hash prefixes", async () => {
    const weakCases = [
      { label: "too short", name: "Test User", email: uniqueEmail("w1"), password: "Ab1!short" },
      { label: "missing uppercase", name: "Test User", email: uniqueEmail("w2"), password: "lowercase123!" },
      { label: "missing lowercase", name: "Test User", email: uniqueEmail("w3"), password: "UPPERCASE123!" },
      { label: "missing digit", name: "Test User", email: uniqueEmail("w4"), password: "NoDigitsHere!" },
      { label: "missing special", name: "Test User", email: uniqueEmail("w5"), password: "NoSpecialChar12" },
      { label: "contains whitespace", name: "Test User", email: uniqueEmail("w6"), password: "Has Space123!" },
      { label: "contains email local-part", name: "Other Name", email: "alicesmith@example.com", password: "AliceSmith!99" },
      { label: "contains user name", name: "Jordan Blake", email: uniqueEmail("w8"), password: "JordanStrong!99" },
      { label: "denylisted common password", name: "Test User", email: uniqueEmail("w9"), password: "Password123!" },
      { label: "denylisted admin password", name: "Test User", email: uniqueEmail("w10"), password: "Admin@1234" },
    ];

    for (const tc of weakCases) {
      const res = await api("/api/auth/register", {
        method: "POST",
        body: { name: tc.name, email: tc.email, password: tc.password },
      });
      assert.equal(res.status, 400, `Expected 400 for weak case: ${tc.label}`);
      assert.equal(res.data.code, "WEAK_PASSWORD", `Expected WEAK_PASSWORD for: ${tc.label}`);
      assert.ok(Array.isArray(res.data.errors) && res.data.errors.length > 0);
    }

    // Passwords starting with hash prefixes ($2a$, scrypt$) must STILL be hashed safely with scrypt
    for (const prefixPwd of ["$2a$10$ValidSecret!99", "scrypt$16384$Valid!99"]) {
      const user = await registerAndVerifyUser({
        name: "Prefix Guard",
        email: uniqueEmail("prefix"),
        password: prefixPwd,
      });

      const dbUser = await User.findById(user.userId);
      assert.notEqual(dbUser.password, prefixPwd);
      assert.ok(
        dbUser.password.startsWith("scrypt$16384$8$1$"),
        "Password starting with $2a$/scrypt$ must be hashed into scrypt$16384$8$1$"
      );
      assert.equal(await verifyPassword(prefixPwd, dbUser.password), true);

      const loginRes = await api("/api/auth/login", {
        method: "POST",
        body: { email: user.email, password: prefixPwd },
      });
      assert.equal(loginRes.status, 200);
    }
  });

  it("enforces password update policies: wrong current password alert, strength, last-5 history, and session revocation", async () => {
    const initialPwd = "AlphaRotate!101";
    const account = await registerAndVerifyUser({
      name: "Policy Updater",
      email: uniqueEmail("pwdupdate"),
      password: initialPwd,
    });

    const login1 = await api("/api/auth/login", {
      method: "POST",
      body: { email: account.email, password: initialPwd },
    });
    assert.equal(login1.status, 200);
    const token1 = login1.data.token;

    // 1. Wrong currentPassword -> 401 INVALID_CURRENT_PASSWORD + SUSPICIOUS_PASSWORD_CHANGE alert
    const badCurrent = await api("/api/auth/password", {
      method: "PUT",
      token: token1,
      body: { currentPassword: "WrongCurrent!999", newPassword: "NextValid!202" },
    });
    assert.equal(badCurrent.status, 401);
    assert.equal(badCurrent.data.code, "INVALID_CURRENT_PASSWORD");

    const suspAlert = await SecurityAlert.findOne({
      userId: account.userId,
      type: "SUSPICIOUS_PASSWORD_CHANGE",
    });
    assert.ok(suspAlert, "Wrong current password must create SUSPICIOUS_PASSWORD_CHANGE alert");

    // 2. Weak newPassword -> 400 WEAK_PASSWORD
    const weakUpdate = await api("/api/auth/password", {
      method: "PUT",
      token: token1,
      body: { currentPassword: initialPwd, newPassword: "weak" },
    });
    assert.equal(weakUpdate.status, 400);
    assert.equal(weakUpdate.data.code, "WEAK_PASSWORD");

    // 3. Reusing current password -> 400 PASSWORD_REUSED
    const reuseCurrent = await api("/api/auth/password", {
      method: "PUT",
      token: token1,
      body: { currentPassword: initialPwd, newPassword: initialPwd },
    });
    assert.equal(reuseCurrent.status, 400);
    assert.equal(reuseCurrent.data.code, "PASSWORD_REUSED");

    // 4. Successful update revokes active sessions and emits PASSWORD_CHANGED alert
    const pwd2 = "BetaRotate!202";
    const okUpdate = await api("/api/auth/password", {
      method: "PUT",
      token: token1,
      body: { currentPassword: initialPwd, newPassword: pwd2 },
    });
    assert.equal(okUpdate.status, 200);
    assert.equal(okUpdate.data.requiresReauth, true);

    const changedAlert = await SecurityAlert.findOne({
      userId: account.userId,
      type: "PASSWORD_CHANGED",
    });
    assert.ok(changedAlert, "Successful password change must create PASSWORD_CHANGED alert");

    const oldMe = await api("/api/auth/me", { token: token1 });
    assert.equal(oldMe.status, 401);
    assert.equal(oldMe.data.code, "SESSION_REVOKED");

    const dbSessions = await Session.find({ userId: account.userId });
    assert.ok(dbSessions.every((s) => s.isActive === false && s.revokedReason === "password_changed"));

    // 5. Rotate 4 more times so history has 5 prior passwords + 1 current; verify all 5 historical are blocked
    let currentPwd = pwd2;
    const historyPwds = [initialPwd];
    for (const nextPwd of [
      "GammaRotate!303",
      "DeltaRotate!404",
      "EpsilonRot!505",
      "ZetaRotate!606",
    ]) {
      const lg = await api("/api/auth/login", {
        method: "POST",
        body: { email: account.email, password: currentPwd },
      });
      assert.equal(lg.status, 200);
      const upd = await api("/api/auth/password", {
        method: "PUT",
        token: lg.data.token,
        body: { currentPassword: currentPwd, newPassword: nextPwd },
      });
      assert.equal(upd.status, 200);
      historyPwds.push(currentPwd);
      currentPwd = nextPwd;
    }

    const lgLatest = await api("/api/auth/login", {
      method: "POST",
      body: { email: account.email, password: currentPwd },
    });
    assert.equal(lgLatest.status, 200);

    // Every one of the last 5 passwords in history must be blocked
    for (const oldPwd of historyPwds.slice(-5)) {
      const reusedRes = await api("/api/auth/password", {
        method: "PUT",
        token: lgLatest.data.token,
        body: { currentPassword: currentPwd, newPassword: oldPwd },
      });
      assert.equal(reusedRes.status, 400);
      assert.equal(reusedRes.data.code, "PASSWORD_REUSED");
    }
  });

  it("supports time-limited single-use password reset, clears lockout, revokes sessions, and rejects expired/reused tokens", async () => {
    const pwd1 = "Emerald!Origin111";
    const account = await registerAndVerifyUser({
      name: "Recovery Tester",
      email: uniqueEmail("recov"),
      password: pwd1,
    });

    // Sign in to create an active session and simulate lockout state
    const loginRes = await api("/api/auth/login", {
      method: "POST",
      body: { email: account.email, password: pwd1 },
    });
    assert.equal(loginRes.status, 200);
    const activeToken = loginRes.data.token;

    await User.updateOne(
      { _id: account.userId },
      {
        $set: {
          failedLoginAttempts: 5,
          lockoutUntil: new Date(Date.now() + 10 * 60 * 1000),
        },
      }
    );

    mailService.__clearTestOutbox();

    // Anti-enumeration on unknown email
    const unknownForgot = await api("/api/auth/forgot-password", {
      method: "POST",
      body: { email: uniqueEmail("missing") },
    });
    assert.equal(unknownForgot.status, 200);
    assert.equal(mailService.__getTestOutbox().length, 0);

    // Request reset for existing user
    const forgotRes = await api("/api/auth/forgot-password", {
      method: "POST",
      body: { email: account.email },
    });
    assert.equal(forgotRes.status, 200);

    const resetMail = mailService
      .__getTestOutbox()
      .find((m) => m.to === account.email && m.type === "password_reset");
    assert.ok(resetMail && resetMail.token);
    assert.ok(resetMail.link.includes("/reset-password?token="));

    const tokenDoc = await SecurityToken.findOne({
      tokenHash: hashToken(resetMail.token),
      type: "password_reset",
    });
    assert.ok(tokenDoc);
    const ttlMs = tokenDoc.expiresAt.getTime() - tokenDoc.createdAt.getTime();
    assert.equal(ttlMs, 15 * 60 * 1000, "Reset token TTL must be 15 minutes");

    // Weak or reused password must fail WITHOUT consuming token
    const weakReset = await api("/api/auth/reset-password", {
      method: "POST",
      body: { token: resetMail.token, newPassword: "short" },
    });
    assert.equal(weakReset.status, 400);
    assert.equal(weakReset.data.code, "WEAK_PASSWORD");

    const reusedReset = await api("/api/auth/reset-password", {
      method: "POST",
      body: { token: resetMail.token, newPassword: pwd1 },
    });
    assert.equal(reusedReset.status, 400);
    assert.equal(reusedReset.data.code, "PASSWORD_REUSED");

    // Valid reset succeeds once
    const pwd2 = "Sapphire!Fresh222";
    const okReset = await api("/api/auth/reset-password", {
      method: "POST",
      body: { token: resetMail.token, newPassword: pwd2 },
    });
    assert.equal(okReset.status, 200);

    // Reusing consumed token is rejected
    const replayReset = await api("/api/auth/reset-password", {
      method: "POST",
      body: { token: resetMail.token, newPassword: "Sapphire!Third333" },
    });
    assert.equal(replayReset.status, 400);
    assert.equal(replayReset.data.code, "INVALID_OR_EXPIRED_TOKEN");

    // Lockout cleared, old session revoked, PASSWORD_RESET alert recorded
    const updatedUser = await User.findById(account.userId);
    assert.equal(updatedUser.failedLoginAttempts, 0);
    assert.equal(updatedUser.lockoutUntil, null);

    const revokedCheck = await api("/api/auth/me", { token: activeToken });
    assert.equal(revokedCheck.status, 401);
    assert.equal(revokedCheck.data.code, "SESSION_REVOKED");

    const resetAlert = await SecurityAlert.findOne({
      userId: account.userId,
      type: "PASSWORD_RESET",
    });
    assert.ok(resetAlert);

    // Expired reset token is rejected
    mailService.__clearTestOutbox();
    await api("/api/auth/forgot-password", {
      method: "POST",
      body: { email: account.email },
    });
    const secondResetMail = mailService
      .__getTestOutbox()
      .find((m) => m.to === account.email && m.type === "password_reset");
    assert.ok(secondResetMail && secondResetMail.token);

    await SecurityToken.updateOne(
      { tokenHash: hashToken(secondResetMail.token) },
      { $set: { expiresAt: new Date(Date.now() - 1000) } }
    );

    const expiredReset = await api("/api/auth/reset-password", {
      method: "POST",
      body: { token: secondResetMail.token, newPassword: "Diamond!Fourth444" },
    });
    assert.equal(expiredReset.status, 400);
    assert.equal(expiredReset.data.code, "INVALID_OR_EXPIRED_TOKEN");

    // Login works with pwd2
    const postResetLogin = await api("/api/auth/login", {
      method: "POST",
      body: { email: account.email, password: pwd2 },
    });
    assert.equal(postResetLogin.status, 200);
  });
});
