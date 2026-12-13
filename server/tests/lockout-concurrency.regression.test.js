process.env.NODE_ENV = "test";
process.env.JWT_SECRET =
  process.env.JWT_SECRET || "test-jwt-secret-enterprise-auth-suite-2026";
process.env.DATA_ENCRYPTION_KEY =
  process.env.DATA_ENCRYPTION_KEY ||
  "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
process.env.GROQ_API_KEY = process.env.GROQ_API_KEY || "test-groq-key";
process.env.MAX_FAILED_LOGIN_ATTEMPTS = "5";
process.env.AUTH_RATE_LIMIT_MAX = "100";

const { describe, it, before, beforeEach, after } = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");

const { createApp } = require("../src/app");
const mailService = require("../src/services/mailService");
const { __resetRateLimitStore } = require("../src/middleware/rateLimit");
const User = require("../src/models/User");

const MONGO_URI =
  process.env.TEST_MONGO_URI ||
  `mongodb://127.0.0.1:27017/ai_assistant_test_lockout_reg_${process.pid}`;

let server;
let baseUrl;

async function api(path, { method = "GET", body } = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: body !== undefined ? { "Content-Type": "application/json" } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { status: res.status, data };
}

describe("Regression: Parallel failed login lockout counter atomicity", () => {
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

  it("counts all 5 concurrent failed login attempts atomically and locks the account", async () => {
    const email = `lockout.test.${process.pid}@example.com`;
    const password = "StrongK9#AuthPass!";

    const reg = await api("/api/auth/register", {
      method: "POST",
      body: { name: "Challenger Account", email, password },
    });
    assert.equal(reg.status, 201);

    const verifMail = mailService
      .__getTestOutbox()
      .find((m) => m.to === email && m.type === "email_verification");
    assert.ok(verifMail && verifMail.token);

    const ver = await api("/api/auth/verify-email", {
      method: "POST",
      body: { token: verifMail.token },
    });
    assert.equal(ver.status, 200);

    const responses = await Promise.all(
      Array.from({ length: 5 }, () =>
        api("/api/auth/login", {
          method: "POST",
          body: { email, password: "WrongPassword!999" },
        })
      )
    );

    const updatedUser = await User.findOne({ email });
    assert.ok(updatedUser);
    assert.ok(
      updatedUser.failedLoginAttempts >= 5,
      `Expected failedLoginAttempts >= 5 after 5 concurrent failures, got ${updatedUser.failedLoginAttempts}`
    );
    assert.ok(
      updatedUser.lockoutUntil && updatedUser.lockoutUntil > new Date(),
      "Expected account to be locked after 5 concurrent failed logins"
    );
    assert.ok(
      responses.some((r) => r.status === 423 && r.data?.code === "ACCOUNT_LOCKED"),
      "Expected at least one 423 ACCOUNT_LOCKED response when hitting threshold concurrently"
    );
  });
});
