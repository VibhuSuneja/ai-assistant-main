process.env.NODE_ENV = "test";
process.env.JWT_SECRET =
  process.env.JWT_SECRET || "test-jwt-secret-challenger-rbac-2026";
process.env.DATA_ENCRYPTION_KEY =
  process.env.DATA_ENCRYPTION_KEY ||
  "1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcdef";
process.env.GROQ_API_KEY = process.env.GROQ_API_KEY || "test-groq-key";
process.env.CLIENT_URL = process.env.CLIENT_URL || "http://localhost:3000";

const { describe, it, before, beforeEach, after } = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");

const { createApp } = require("../src/app");
const mailService = require("../src/services/mailService");
const { __resetRateLimitStore } = require("../src/middleware/rateLimit");
const { ensureSystemRoles } = require("../src/services/rbacService");
const User = require("../src/models/User");

const MONGO_URI =
  process.env.TEST_MONGO_URI ||
  `mongodb://127.0.0.1:27017/ai_assistant_challenger_test_${process.pid}`;

let server;
let baseUrl;
let counter = 0;

function uniqueEmail(prefix = "challenger") {
  counter += 1;
  return `${prefix}.${process.pid}.${counter}@example.com`;
}

async function api(reqPath, { method = "GET", body, token } = {}) {
  const headers = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/124.0.0.0",
  };
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`${baseUrl}${reqPath}`, {
    method,
    headers,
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

async function createVerifiedAdmin(prefix = "adm") {
  const email = uniqueEmail(prefix);
  const password = "Str0ng!Guard#9921";
  const reg = await api("/api/auth/register", {
    method: "POST",
    body: { name: "Platform Operator", email, password },
  });
  assert.equal(reg.status, 201, `Register failed: ${JSON.stringify(reg.data)}`);

  const mail = [...mailService.__getTestOutbox()]
    .reverse()
    .find((m) => m.to === email.toLowerCase() && m.type === "email_verification");
  assert.ok(mail && mail.token);

  const ver = await api("/api/auth/verify-email", {
    method: "POST",
    body: { token: mail.token },
  });
  assert.equal(ver.status, 200);

  await ensureSystemRoles();
  await User.updateOne({ _id: reg.data.user.id }, { $set: { role: "admin" } });

  const login = await api("/api/auth/login", {
    method: "POST",
    body: { email: email.toLowerCase(), password },
  });
  assert.equal(login.status, 200);

  return {
    id: reg.data.user.id,
    email: email.toLowerCase(),
    password,
    token: login.data.token,
  };
}

describe("RBAC Challenger Regression Tests", () => {
  before(async () => {
    await mongoose.connect(MONGO_URI);
    await ensureSystemRoles();
    const app = createApp();
    await new Promise((resolve) => {
      server = app.listen(0, "127.0.0.1", resolve);
    });
    baseUrl = `http://127.0.0.1:${server.address().port}`;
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

  it("prevents concurrent demotion of the last two active admins from leaving zero active admins", async () => {
    await User.updateMany({ role: "admin" }, { $set: { role: "student" } });

    const admin1 = await createVerifiedAdmin("race_demote_1");
    const admin2 = await createVerifiedAdmin("race_demote_2");

    const beforeCount = await User.countDocuments({
      role: "admin",
      isActive: { $ne: false },
    });
    assert.equal(beforeCount, 2);

    const [res1, res2] = await Promise.all([
      api(`/api/admin/users/${admin2.id}/role`, {
        method: "PATCH",
        token: admin1.token,
        body: { role: "student" },
      }),
      api(`/api/admin/users/${admin1.id}/role`, {
        method: "PATCH",
        token: admin2.token,
        body: { role: "student" },
      }),
    ]);

    const afterCount = await User.countDocuments({
      role: "admin",
      isActive: { $ne: false },
    });

    assert.ok(
      afterCount >= 1,
      `Expected at least 1 active admin after concurrent demotion, got ${afterCount} (res1=${res1.status}/${res1.data?.code}, res2=${res2.status}/${res2.data?.code})`
    );
    const statuses = [res1.status, res2.status].sort();
    assert.deepEqual(statuses, [200, 400]);
  });

  it("prevents concurrent disabling of the last two active admins from leaving zero active admins", async () => {
    for (let round = 0; round < 3; round += 1) {
      await User.updateMany({ role: "admin" }, { $set: { role: "student" } });

      const admin1 = await createVerifiedAdmin(`race_dis_a_${round}`);
      const admin2 = await createVerifiedAdmin(`race_dis_b_${round}`);

      const [res1, res2] = await Promise.all([
        api(`/api/admin/users/${admin2.id}/status`, {
          method: "PATCH",
          token: admin1.token,
          body: { isActive: false },
        }),
        api(`/api/admin/users/${admin1.id}/status`, {
          method: "PATCH",
          token: admin2.token,
          body: { isActive: false },
        }),
      ]);

      const afterCount = await User.countDocuments({
        role: "admin",
        isActive: { $ne: false },
      });

      assert.ok(
        afterCount >= 1,
        `Round ${round}: Expected at least 1 active admin after concurrent disable, got ${afterCount} (res1=${res1.status}/${res1.data?.code}, res2=${res2.status}/${res2.data?.code})`
      );
      const statuses = [res1.status, res2.status].sort();
      assert.deepEqual(statuses, [200, 400]);
    }
  });

  it("rejects oversized custom permission keys beyond bounded length limits", async () => {
    const admin = await createVerifiedAdmin("perm_len");
    const oversizedKey = `custom:${"a".repeat(500)}`;

    const res = await api("/api/admin/permissions", {
      method: "POST",
      token: admin.token,
      body: {
        key: oversizedKey,
        group: "custom",
        label: "Oversized Permission Key",
      },
    });

    assert.equal(
      res.status,
      400,
      `Expected 400 VALIDATION_ERROR for ${oversizedKey.length}-char permission key, got ${res.status}`
    );
  });
});
