process.env.NODE_ENV = "test";
process.env.JWT_SECRET =
  process.env.JWT_SECRET || "test-jwt-secret-enterprise-security-suite-2026";
process.env.DATA_ENCRYPTION_KEY =
  process.env.DATA_ENCRYPTION_KEY ||
  "fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210";
process.env.GROQ_API_KEY = process.env.GROQ_API_KEY || "test-groq-key";
process.env.CLIENT_URL = process.env.CLIENT_URL || "http://localhost:3000";

const { describe, it, before, beforeEach, after } = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");

const { createApp } = require("../src/app");
const mailService = require("../src/services/mailService");
const { __resetRateLimitStore } = require("../src/middleware/rateLimit");
const {
  decryptSensitive,
  hashToken,
} = require("../src/services/cryptoService");
const User = require("../src/models/User");
const Session = require("../src/models/Session");
const LoginHistory = require("../src/models/LoginHistory");
const SecurityAlert = require("../src/models/SecurityAlert");

const MONGO_URI =
  process.env.TEST_MONGO_URI ||
  `mongodb://127.0.0.1:27017/ai_assistant_test_security_${process.pid}`;

const UA_CHROME_WIN =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";
const UA_FIREFOX_MAC =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:125.0) Gecko/20100101 Firefox/125.0";
const UA_IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1";

let server;
let baseUrl;
let userCounter = 0;

function uniqueEmail(prefix = "sec") {
  userCounter += 1;
  return `${prefix}.${process.pid}.${userCounter}@example.com`;
}

function extractAuthCookie(setCookies = []) {
  const entry = setCookies.find((c) => c.startsWith("ai_auth_token="));
  return entry ? entry.split(";")[0] : null;
}

async function api(path, { method = "GET", body, token, cookie, headers = {} } = {}) {
  const reqHeaders = {
    "User-Agent": UA_CHROME_WIN,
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
    authCookie: extractAuthCookie(res.headers.getSetCookie()),
    data,
  };
}

async function createVerifiedAccount({
  name = "Security Tester",
  email = uniqueEmail("secuser"),
  password = "Enterprise!Pass99",
} = {}) {
  const reg = await api("/api/auth/register", {
    method: "POST",
    body: { name, email, password },
  });
  assert.equal(reg.status, 201);

  const mail = [...mailService.__getTestOutbox()]
    .reverse()
    .find((m) => m.to === email.toLowerCase() && m.type === "email_verification");
  assert.ok(mail && mail.token);

  const ver = await api("/api/auth/verify-email", {
    method: "POST",
    body: { token: mail.token },
  });
  assert.equal(ver.status, 200);

  return {
    userId: reg.data.user.id,
    name,
    email: email.toLowerCase(),
    password,
  };
}

describe("R2 & R3: Lockout, Sessions, History, Alerts, Crypto, Compatibility, and Rate Limiting", () => {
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

  it("triggers account lockout after MAX_FAILED_LOGIN_ATTEMPTS, blocks correct password during lockout, and recovers after expiry", async () => {
    const account = await createVerifiedAccount({ email: uniqueEmail("lockout") });

    // Attempts 1..4 fail with 401 INVALID_CREDENTIALS and decrementing attemptsRemaining
    for (let i = 1; i <= 4; i += 1) {
      const failRes = await api("/api/auth/login", {
        method: "POST",
        body: { email: account.email, password: "WrongPassword!123" },
        headers: { "X-Forwarded-For": "203.0.113.10" },
      });
      assert.equal(failRes.status, 401);
      assert.equal(failRes.data.code, "INVALID_CREDENTIALS");
      assert.equal(failRes.data.attemptsRemaining, 5 - i);
    }

    // Attempt 3 should have emitted FAILED_LOGIN_SPIKE
    const spikeAlert = await SecurityAlert.findOne({
      userId: account.userId,
      type: "FAILED_LOGIN_SPIKE",
    });
    assert.ok(spikeAlert, "3+ failed attempts must create FAILED_LOGIN_SPIKE alert");

    // Attempt 5 triggers 423 ACCOUNT_LOCKED + ACCOUNT_LOCKED alert + security alert email
    mailService.__clearTestOutbox();
    const lockRes = await api("/api/auth/login", {
      method: "POST",
      body: { email: account.email, password: "WrongPassword!123" },
      headers: { "X-Forwarded-For": "203.0.113.10" },
    });
    assert.equal(lockRes.status, 423);
    assert.equal(lockRes.data.code, "ACCOUNT_LOCKED");
    assert.ok(lockRes.data.lockedUntil);
    assert.ok(lockRes.data.retryAfterSeconds > 0);

    const lockedAlert = await SecurityAlert.findOne({
      userId: account.userId,
      type: "ACCOUNT_LOCKED",
    });
    assert.ok(lockedAlert);
    assert.equal(lockedAlert.severity, "high");

    const alertEmail = mailService
      .__getTestOutbox()
      .find((m) => m.to === account.email && m.type === "security_alert");
    assert.ok(alertEmail, "High-severity ACCOUNT_LOCKED alert must queue security alert email");

    // Even with the CORRECT password, login during lockout is blocked (423)
    const blockedCorrect = await api("/api/auth/login", {
      method: "POST",
      body: { email: account.email, password: account.password },
      headers: { "X-Forwarded-For": "203.0.113.10" },
    });
    assert.equal(blockedCorrect.status, 423);
    assert.equal(blockedCorrect.data.code, "ACCOUNT_LOCKED");
    assert.equal(blockedCorrect.data.token, undefined);

    const blockedHistory = await LoginHistory.findOne({
      userId: account.userId,
      status: "blocked_lockout",
    });
    assert.ok(blockedHistory);
    assert.equal(blockedHistory.isSuspicious, true);

    const lockedAttemptAlert = await SecurityAlert.findOne({
      userId: account.userId,
      type: "LOCKED_OUT_LOGIN_ATTEMPT",
    });
    assert.ok(lockedAttemptAlert);

    // Expire lockout in DB -> login succeeds and resets failedLoginAttempts
    await User.updateOne(
      { _id: account.userId },
      { $set: { lockoutUntil: new Date(Date.now() - 1000) } }
    );

    const recoveredLogin = await api("/api/auth/login", {
      method: "POST",
      body: { email: account.email, password: account.password },
      headers: { "X-Forwarded-For": "203.0.113.10" },
    });
    assert.equal(recoveredLogin.status, 200);
    assert.ok(recoveredLogin.data.token);

    const dbUser = await User.findById(account.userId);
    assert.equal(dbUser.failedLoginAttempts, 0);
    assert.equal(dbUser.lockoutUntil, null);
  });

  it("prevents duplicate multi-device sessions (single_device), handles concurrent login races, and enforces strict Bearer-vs-Cookie precedence", async () => {
    const account = await createVerifiedAccount({ email: uniqueEmail("multidev") });

    // Login from Device A (Chrome on Windows)
    const loginA = await api("/api/auth/login", {
      method: "POST",
      body: { email: account.email, password: account.password },
      headers: {
        "User-Agent": UA_CHROME_WIN,
        "X-Forwarded-For": "198.51.100.21",
      },
    });
    assert.equal(loginA.status, 200);
    const tokenA = loginA.data.token;
    const cookieA = loginA.authCookie;
    assert.ok(tokenA && cookieA);

    // Login from Device B (Firefox on macOS) supersedes Device A
    const loginB = await api("/api/auth/login", {
      method: "POST",
      body: { email: account.email, password: account.password },
      headers: {
        "User-Agent": UA_FIREFOX_MAC,
        "X-Forwarded-For": "198.51.100.55",
      },
    });
    assert.equal(loginB.status, 200);
    assert.equal(loginB.data.replacedPreviousSessions, 1);
    const tokenB = loginB.data.token;
    const cookieB = loginB.authCookie;

    // Device A's Bearer token AND Device A's cookie are both rejected with 401 SESSION_REVOKED
    const rejectedBearerA = await api("/api/auth/me", { token: tokenA });
    assert.equal(rejectedBearerA.status, 401);
    assert.equal(rejectedBearerA.data.code, "SESSION_REVOKED");

    const rejectedCookieA = await api("/api/auth/me", { cookie: cookieA });
    assert.equal(rejectedCookieA.status, 401);
    assert.equal(rejectedCookieA.data.code, "SESSION_REVOKED");

    // Strict Bearer-vs-Cookie precedence: revoked Bearer + valid CookieB MUST return 401 (never fall back to cookie)
    const precedenceRevokedBearer = await api("/api/auth/me", {
      token: tokenA,
      cookie: cookieB,
    });
    assert.equal(precedenceRevokedBearer.status, 401);
    assert.equal(precedenceRevokedBearer.data.code, "SESSION_REVOKED");

    // Malformed Authorization header + valid CookieB MUST return 401 INVALID_TOKEN
    const precedenceMalformedAuth = await api("/api/auth/me", {
      cookie: cookieB,
      headers: { Authorization: "Basic invalid-scheme" },
    });
    assert.equal(precedenceMalformedAuth.status, 401);
    assert.equal(precedenceMalformedAuth.data.code, "INVALID_TOKEN");

    // Valid CookieB with no Authorization header succeeds
    const validCookieOnly = await api("/api/auth/me", { cookie: cookieB });
    assert.equal(validCookieOnly.status, 200);
    assert.equal(validCookieOnly.data.user.email, account.email);

    // Alerts for duplicate session prevention & new device login
    const dupAlert = await SecurityAlert.findOne({
      userId: account.userId,
      type: "DUPLICATE_SESSION_PREVENTED",
    });
    const newDevAlert = await SecurityAlert.findOne({
      userId: account.userId,
      type: "NEW_DEVICE_LOGIN",
    });
    assert.ok(dupAlert);
    assert.ok(newDevAlert);

    // Concurrent login race check (repeated 3 times): at most 1 active session remains
    for (let round = 0; round < 3; round += 1) {
      const [r1, r2] = await Promise.all([
        api("/api/auth/login", {
          method: "POST",
          body: { email: account.email, password: account.password },
          headers: { "User-Agent": UA_CHROME_WIN },
        }),
        api("/api/auth/login", {
          method: "POST",
          body: { email: account.email, password: account.password },
          headers: { "User-Agent": UA_IPHONE },
        }),
      ]);
      assert.equal(r1.status, 200);
      assert.equal(r2.status, 200);

      const activeCount = await Session.countDocuments({
        userId: account.userId,
        isActive: true,
      });
      assert.equal(
        activeCount,
        1,
        `Concurrent login round ${round + 1} must leave exactly 1 active session`
      );
    }
  });

  it("manages active sessions (list, single revoke, cross-user isolation, revoke-all, logout) and emits SESSION_REVOKED", async () => {
    const alice = await createVerifiedAccount({ email: uniqueEmail("s_alice") });
    const bob = await createVerifiedAccount({ email: uniqueEmail("s_bob") });

    const bobLogin = await api("/api/auth/login", {
      method: "POST",
      body: { email: bob.email, password: bob.password },
      headers: { "User-Agent": UA_FIREFOX_MAC },
    });
    assert.equal(bobLogin.status, 200);
    const bobSessionId = bobLogin.data.session.id;

    // Alice logs in twice so she has 1 active + 1 revoked session
    await api("/api/auth/login", {
      method: "POST",
      body: { email: alice.email, password: alice.password },
      headers: { "User-Agent": UA_CHROME_WIN },
    });
    const aliceLogin2 = await api("/api/auth/login", {
      method: "POST",
      body: { email: alice.email, password: alice.password },
      headers: { "User-Agent": UA_IPHONE },
    });
    assert.equal(aliceLogin2.status, 200);
    const aliceToken = aliceLogin2.data.token;
    const aliceSessionId = aliceLogin2.data.session.id;

    // Active-only listing
    const activeList = await api("/api/auth/sessions", { token: aliceToken });
    assert.equal(activeList.status, 200);
    assert.equal(activeList.data.policy, "single_device");
    assert.equal(activeList.data.sessions.length, 1);
    assert.equal(activeList.data.sessions[0].isCurrent, true);
    assert.equal(activeList.data.sessions[0].deviceInfo.deviceType, "mobile");

    // Include revoked listing
    const allList = await api("/api/auth/sessions?includeRevoked=true", {
      token: aliceToken,
    });
    assert.equal(allList.status, 200);
    assert.equal(allList.data.sessions.length, 2);

    // Cross-user revocation must return 404
    const crossRevoke = await api(`/api/auth/sessions/${bobSessionId}`, {
      method: "DELETE",
      token: aliceToken,
    });
    assert.equal(crossRevoke.status, 404);

    // Single session revocation rejects subsequent requests and emits SESSION_REVOKED
    const revokeRes = await api(`/api/auth/sessions/${aliceSessionId}`, {
      method: "DELETE",
      token: aliceToken,
    });
    assert.equal(revokeRes.status, 200);
    assert.equal(revokeRes.data.revokedCurrent, true);

    const afterRevokeMe = await api("/api/auth/me", { token: aliceToken });
    assert.equal(afterRevokeMe.status, 401);
    assert.equal(afterRevokeMe.data.code, "SESSION_REVOKED");

    const revokedAlert = await SecurityAlert.findOne({
      userId: alice.userId,
      type: "SESSION_REVOKED",
    });
    assert.ok(revokedAlert);

    // Login again and test revoke-all (includeCurrent: true)
    const aliceLogin3 = await api("/api/auth/login", {
      method: "POST",
      body: { email: alice.email, password: alice.password },
      headers: { "User-Agent": UA_CHROME_WIN },
    });
    const revokeAllRes = await api("/api/auth/sessions/revoke-all", {
      method: "POST",
      token: aliceLogin3.data.token,
      body: { includeCurrent: true },
    });
    assert.equal(revokeAllRes.status, 200);
    assert.equal(revokeAllRes.data.revokedCount, 1);

    const afterRevokeAll = await api("/api/auth/me", {
      token: aliceLogin3.data.token,
    });
    assert.equal(afterRevokeAll.status, 401);

    // Login again and test logout
    const aliceLogin4 = await api("/api/auth/login", {
      method: "POST",
      body: { email: alice.email, password: alice.password },
      headers: { "User-Agent": UA_CHROME_WIN },
    });
    const logoutRes = await api("/api/auth/logout", {
      method: "POST",
      token: aliceLogin4.data.token,
    });
    assert.equal(logoutRes.status, 200);
    const afterLogout = await api("/api/auth/me", { token: aliceLogin4.data.token });
    assert.equal(afterLogout.status, 401);
  });

  it("records login history with timestamps, device info, masked IP, and supports security alert acknowledgement", async () => {
    // 1. Register unverified user and record blocked_unverified
    const email = uniqueEmail("histalert");
    const password = "Titanium!Vault99";
    const reg = await api("/api/auth/register", {
      method: "POST",
      body: { name: "History Tester", email, password },
    });
    assert.equal(reg.status, 201);
    const userId = reg.data.user.id;

    await api("/api/auth/login", {
      method: "POST",
      body: { email, password },
      headers: { "User-Agent": UA_CHROME_WIN, "X-Forwarded-For": "203.0.113.77" },
    });

    // Verify account
    const mail = mailService
      .__getTestOutbox()
      .find((m) => m.to === email && m.type === "email_verification");
    await api("/api/auth/verify-email", {
      method: "POST",
      body: { token: mail.token },
    });

    // 2. Three failed attempts (triggers FAILED_LOGIN_SPIKE)
    for (let i = 0; i < 3; i += 1) {
      await api("/api/auth/login", {
        method: "POST",
        body: { email, password: "Wrong!Password99" },
        headers: { "User-Agent": UA_FIREFOX_MAC, "X-Forwarded-For": "203.0.113.88" },
      });
    }

    // 3. Successful login on Chrome Windows, then new device iPhone (creates NEW_DEVICE_LOGIN + DUPLICATE_SESSION_PREVENTED)
    await api("/api/auth/login", {
      method: "POST",
      body: { email, password },
      headers: { "User-Agent": UA_CHROME_WIN, "X-Forwarded-For": "203.0.113.77" },
    });

    const loginMobile = await api("/api/auth/login", {
      method: "POST",
      body: { email, password },
      headers: { "User-Agent": UA_IPHONE, "X-Forwarded-For": "198.51.100.44" },
    });
    assert.equal(loginMobile.status, 200);
    const token = loginMobile.data.token;

    // Verify login history entries & pagination
    const histPage1 = await api("/api/auth/login-history?limit=3&page=1", {
      token,
    });
    assert.equal(histPage1.status, 200);
    assert.equal(histPage1.data.history.length, 3);
    assert.equal(histPage1.data.pagination.total, 6);

    const histAll = await api("/api/auth/login-history?limit=20&page=1", {
      token,
    });
    assert.equal(histAll.status, 200);
    const statuses = new Set(histAll.data.history.map((h) => h.status));
    assert.ok(statuses.has("success"));
    assert.ok(statuses.has("failed"));
    assert.ok(statuses.has("blocked_unverified"));

    for (const entry of histAll.data.history) {
      assert.ok(entry.createdAt && !Number.isNaN(Date.parse(entry.createdAt)));
      assert.ok(entry.deviceInfo && entry.deviceInfo.browser && entry.deviceInfo.os);
      assert.ok(entry.deviceInfo.deviceType && entry.deviceInfo.deviceLabel);
      assert.ok(entry.ipDisplay && entry.ipDisplay.endsWith(".xxx"));
    }

    // Security alerts listing & acknowledgement
    const alertsRes = await api("/api/auth/security-alerts?unreadOnly=true", {
      token,
    });
    assert.equal(alertsRes.status, 200);
    assert.ok(alertsRes.data.alerts.length >= 3);
    assert.equal(alertsRes.data.unreadCount, alertsRes.data.alerts.length);

    const firstAlertId = alertsRes.data.alerts[0].id;
    const ackOne = await api(
      `/api/auth/security-alerts/${firstAlertId}/acknowledge`,
      { method: "PATCH", token }
    );
    assert.equal(ackOne.status, 200);
    assert.equal(ackOne.data.alert.acknowledged, true);
    assert.ok(ackOne.data.alert.acknowledgedAt);

    // Cross-user alert acknowledge returns 404
    const otherUser = await createVerifiedAccount({ email: uniqueEmail("otheralert") });
    const otherLogin = await api("/api/auth/login", {
      method: "POST",
      body: { email: otherUser.email, password: otherUser.password },
    });
    const crossAck = await api(
      `/api/auth/security-alerts/${firstAlertId}/acknowledge`,
      { method: "PATCH", token: otherLogin.data.token }
    );
    assert.equal(crossAck.status, 404);

    // Acknowledge all remaining unread alerts
    const ackAll = await api("/api/auth/security-alerts/acknowledge-all", {
      method: "POST",
      token,
    });
    assert.equal(ackAll.status, 200);
    assert.ok(ackAll.data.updatedCount >= 2);

    const unreadAfter = await api("/api/auth/security-alerts?unreadOnly=true", {
      token,
    });
    assert.equal(unreadAfter.status, 200);
    assert.equal(unreadAfter.data.unreadCount, 0);
    assert.equal(unreadAfter.data.alerts.length, 0);
  });

  it("enforces cryptographic storage at rest, response sanitization, secure headers/cookies, NoSQL injection guards, and protected route compatibility", async () => {
    const sharedPwd = "SharedCrypt!991";
    const u1 = await createVerifiedAccount({
      email: uniqueEmail("crypt1"),
      password: sharedPwd,
    });
    const u2 = await createVerifiedAccount({
      email: uniqueEmail("crypt2"),
      password: sharedPwd,
    });

    // Per-user salted scrypt hashes
    const [dbU1, dbU2] = await Promise.all([
      User.findById(u1.userId),
      User.findById(u2.userId),
    ]);
    assert.ok(dbU1.password.startsWith("scrypt$16384$8$1$"));
    assert.ok(dbU2.password.startsWith("scrypt$16384$8$1$"));
    assert.notEqual(
      dbU1.password,
      dbU2.password,
      "Identical passwords must produce distinct per-user salted scrypt hashes"
    );

    // User.toJSON() never leaks sensitive fields
    const serialized = dbU1.toJSON();
    assert.equal(serialized.password, undefined);
    assert.equal(serialized.passwordHistory, undefined);

    // Login and verify cookies, headers, AES-256-GCM telemetry encryption, and SHA-256 token hashing
    const clientIp = "203.0.113.199";
    const loginRes = await api("/api/auth/login", {
      method: "POST",
      body: { email: u1.email, password: sharedPwd },
      headers: {
        "User-Agent": UA_CHROME_WIN,
        "X-Forwarded-For": clientIp,
      },
    });
    assert.equal(loginRes.status, 200);

    // Security headers
    assert.equal(loginRes.headers.get("x-content-type-options"), "nosniff");
    assert.equal(loginRes.headers.get("x-frame-options"), "DENY");
    assert.equal(
      loginRes.headers.get("referrer-policy"),
      "strict-origin-when-cross-origin"
    );
    assert.ok(loginRes.headers.get("permissions-policy"));
    assert.equal(loginRes.headers.get("x-dns-prefetch-control"), "off");
    assert.equal(loginRes.headers.get("x-powered-by"), null);

    // Cookie flags
    const setCookieHeader = loginRes.setCookies.find((c) =>
      c.startsWith("ai_auth_token=")
    );
    assert.ok(setCookieHeader);
    assert.match(setCookieHeader, /HttpOnly/i);
    assert.match(setCookieHeader, /Path=\//i);
    assert.match(setCookieHeader, /SameSite=Lax/i);

    // Session & LoginHistory at-rest encryption and token hashing
    const sessionDoc = await Session.findById(loginRes.data.session.id);
    assert.ok(sessionDoc);
    assert.match(sessionDoc.tokenHash, /^[0-9a-f]{64}$/);
    assert.notEqual(sessionDoc.tokenHash, loginRes.data.token);
    assert.notEqual(sessionDoc.tokenHash, hashToken(loginRes.data.token));
    assert.ok(sessionDoc.ipEncrypted.startsWith("v1:"));
    assert.ok(sessionDoc.userAgentEncrypted.startsWith("v1:"));
    assert.ok(!sessionDoc.ipEncrypted.includes(clientIp));
    assert.ok(!sessionDoc.userAgentEncrypted.includes("Chrome"));
    assert.equal(decryptSensitive(sessionDoc.ipEncrypted), clientIp);
    assert.equal(decryptSensitive(sessionDoc.userAgentEncrypted), UA_CHROME_WIN);
    assert.equal(sessionDoc.ipDisplay, "203.0.113.xxx");

    const historyDoc = await LoginHistory.findOne({ sessionId: sessionDoc._id });
    assert.ok(historyDoc.ipEncrypted.startsWith("v1:"));
    assert.equal(decryptSensitive(historyDoc.ipEncrypted), clientIp);

    // /api/auth/me never leaks sensitive fields
    const meRes = await api("/api/auth/me", { token: loginRes.data.token });
    assert.equal(meRes.status, 200);
    assert.equal(meRes.data.user.password, undefined);
    assert.equal(meRes.data.user.passwordHistory, undefined);

    // NoSQL operator injection rejection
    const nosqlLogin = await api("/api/auth/login", {
      method: "POST",
      body: { email: { $ne: null }, password: { $gt: "" } },
    });
    assert.equal(nosqlLogin.status, 400);
    assert.equal(nosqlLogin.data.code, "VALIDATION_ERROR");

    const nosqlReg = await api("/api/auth/register", {
      method: "POST",
      body: { name: { $ne: "" }, email: "ok@example.com", password: "Valid!Pass12" },
    });
    assert.equal(nosqlReg.status, 400);
    assert.equal(nosqlReg.data.code, "VALIDATION_ERROR");

    // Existing protected route compatibility: /api/interviews/companies & /api/arena/challenges
    const companiesUnauth = await api("/api/interviews/companies");
    assert.equal(companiesUnauth.status, 401);

    const companiesAuth = await api("/api/interviews/companies", {
      token: loginRes.data.token,
    });
    assert.equal(companiesAuth.status, 200);
    assert.ok(Array.isArray(companiesAuth.data.companies));

    const prevGroqKey = process.env.GROQ_API_KEY;
    delete process.env.GROQ_API_KEY;
    try {
      const arenaUnauth = await api("/api/arena/challenges");
      assert.equal(arenaUnauth.status, 401);

      const arenaAuth = await api("/api/arena/challenges", {
        token: loginRes.data.token,
      });
      assert.equal(arenaAuth.status, 200);
      assert.ok(Array.isArray(arenaAuth.data.challenges));
    } finally {
      if (prevGroqKey !== undefined) {
        process.env.GROQ_API_KEY = prevGroqKey;
      }
    }
  });

  it("enforces auth rate limiting with 429 RATE_LIMITED and Retry-After header", async () => {
    const prevMax = process.env.AUTH_RATE_LIMIT_MAX;
    const prevWin = process.env.AUTH_RATE_LIMIT_WINDOW_MS;
    process.env.AUTH_RATE_LIMIT_MAX = "3";
    process.env.AUTH_RATE_LIMIT_WINDOW_MS = "60000";
    __resetRateLimitStore();

    try {
      const rateIp = "198.51.100.250";
      for (let i = 0; i < 3; i += 1) {
        const res = await api("/api/auth/forgot-password", {
          method: "POST",
          body: { email: uniqueEmail("ratelimit") },
          headers: { "X-Forwarded-For": rateIp },
        });
        assert.equal(res.status, 200);
      }

      const blocked = await api("/api/auth/forgot-password", {
        method: "POST",
        body: { email: uniqueEmail("ratelimit") },
        headers: { "X-Forwarded-For": rateIp },
      });
      assert.equal(blocked.status, 429);
      assert.equal(blocked.data.code, "RATE_LIMITED");
      assert.ok(Number(blocked.headers.get("retry-after")) >= 1);
      assert.ok(blocked.data.retryAfterSeconds >= 1);
    } finally {
      if (prevMax === undefined) delete process.env.AUTH_RATE_LIMIT_MAX;
      else process.env.AUTH_RATE_LIMIT_MAX = prevMax;

      if (prevWin === undefined) delete process.env.AUTH_RATE_LIMIT_WINDOW_MS;
      else process.env.AUTH_RATE_LIMIT_WINDOW_MS = prevWin;

      __resetRateLimitStore();
    }
  });
});
