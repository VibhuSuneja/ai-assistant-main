process.env.NODE_ENV = "test";
process.env.JWT_SECRET =
  process.env.JWT_SECRET || "test-jwt-secret-enterprise-rbac-suite-2026";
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
const {
  PERMISSIONS,
  DEFAULT_ROLE_DEFINITIONS,
} = require("../src/config/rbac");
const {
  ensureSystemRoles,
  resolveRoleDefinition,
  resolveUserAuthorization,
} = require("../src/services/rbacService");
const { logActivity } = require("../src/services/activityService");
const User = require("../src/models/User");
const Role = require("../src/models/Role");
const Session = require("../src/models/Session");
const ActivityLog = require("../src/models/ActivityLog");
const SystemSetting = require("../src/models/SystemSetting");

const MONGO_URI =
  process.env.TEST_MONGO_URI ||
  `mongodb://127.0.0.1:27017/ai_assistant_test_rbac_${process.pid}`;

let server;
let baseUrl;
let userCounter = 0;

function uniqueEmail(prefix = "rbac") {
  userCounter += 1;
  return `${prefix}.${process.pid}.${userCounter}@example.com`;
}

async function api(path, { method = "GET", body, token, headers = {} } = {}) {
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

  return { status: res.status, headers: res.headers, data };
}

async function createAccountWithRole({
  name = "RBAC User",
  email = uniqueEmail("user"),
  password = "StrongRbac!Pass91",
  role = "student",
} = {}) {
  const reg = await api("/api/auth/register", {
    method: "POST",
    body: { name, email, password },
  });
  assert.equal(reg.status, 201, `Register failed: ${JSON.stringify(reg.data)}`);

  const mail = [...mailService.__getTestOutbox()]
    .reverse()
    .find((m) => m.to === email.toLowerCase() && m.type === "email_verification");
  assert.ok(mail && mail.token, "Verification token must be queued");

  const ver = await api("/api/auth/verify-email", {
    method: "POST",
    body: { token: mail.token },
  });
  assert.equal(ver.status, 200);

  if (role !== "student") {
    await ensureSystemRoles();
    await User.updateOne({ _id: reg.data.user.id }, { $set: { role } });
  }

  const loginRes = await api("/api/auth/login", {
    method: "POST",
    body: { email: email.toLowerCase(), password },
  });
  assert.equal(loginRes.status, 200, `Login failed: ${JSON.stringify(loginRes.data)}`);

  return {
    id: reg.data.user.id,
    name,
    email: email.toLowerCase(),
    password,
    role: loginRes.data.user.role,
    permissions: loginRes.data.user.permissions,
    token: loginRes.data.token,
  };
}

describe("M4: Enterprise RBAC Acceptance, Enforcement, Extensibility & Security", () => {
  before(async () => {
    await mongoose.connect(MONGO_URI);
    await ensureSystemRoles();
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

  describe("1. Role Resolution & Dynamic Extensibility", () => {
    it("resolves distinct capability-aligned permission sets for student, mentor, admin, and fails closed on unknown/inactive roles", async () => {
      const studentDef = await resolveRoleDefinition("student");
      const mentorDef = await resolveRoleDefinition("mentor");
      const adminDef = await resolveRoleDefinition("admin");

      assert.equal(studentDef.name, "student");
      assert.equal(studentDef.isSystem, true);
      assert.deepEqual(
        [...studentDef.permissions].sort(),
        [...DEFAULT_ROLE_DEFINITIONS.student.permissions].sort()
      );
      assert.equal(studentDef.permissions.includes(PERMISSIONS.MENTOR_STUDENTS_READ), false);
      assert.equal(studentDef.permissions.includes(PERMISSIONS.ADMIN_USERS_READ), false);

      assert.equal(mentorDef.name, "mentor");
      assert.ok(mentorDef.permissions.includes(PERMISSIONS.MENTOR_STUDENTS_READ));
      assert.ok(mentorDef.permissions.includes(PERMISSIONS.MENTOR_FEEDBACK_READ));
      assert.ok(mentorDef.permissions.includes(PERMISSIONS.MENTOR_FEEDBACK_WRITE));
      assert.equal(mentorDef.permissions.includes(PERMISSIONS.ADMIN_USERS_READ), false);

      assert.equal(adminDef.name, "admin");
      assert.ok(adminDef.permissions.includes(PERMISSIONS.ADMIN_USERS_WRITE));
      assert.ok(adminDef.permissions.includes(PERMISSIONS.ADMIN_ROLES_WRITE));
      assert.ok(adminDef.permissions.includes(PERMISSIONS.ADMIN_SETTINGS_WRITE));
      assert.ok(adminDef.permissions.includes(PERMISSIONS.ADMIN_ACTIVITY_READ));

      const studentAuthz = await resolveUserAuthorization({ role: "student" });
      const mentorAuthz = await resolveUserAuthorization({ role: "mentor" });
      const adminAuthz = await resolveUserAuthorization({ role: "admin" });
      assert.ok(studentAuthz.permissionSet instanceof Set);
      assert.ok(mentorAuthz.permissionSet.size > studentAuthz.permissionSet.size);
      assert.ok(adminAuthz.permissionSet.size >= mentorAuthz.permissionSet.size);

      const unknownDef = await resolveRoleDefinition("nonexistent_role");
      assert.equal(unknownDef.isActive, false);
      assert.deepEqual(unknownDef.permissions, []);

      const unknownAuthz = await resolveUserAuthorization({ role: "nonexistent_role" });
      assert.deepEqual(unknownAuthz.permissions, []);
      assert.equal(unknownAuthz.permissionSet.size, 0);
    });

    it("creates a custom permission & custom role, assigns it to a user, and enforces exact permissions without core code changes", async () => {
      const admin = await createAccountWithRole({
        name: "Ext Admin",
        email: uniqueEmail("ext_admin"),
        role: "admin",
      });
      const targetUser = await createAccountWithRole({
        name: "Coordinator Candidate",
        email: uniqueEmail("coord"),
        role: "student",
      });
      const sampleStudent = await createAccountWithRole({
        name: "Sample Student",
        email: uniqueEmail("sample_stu"),
        role: "student",
      });

      const customPermKey = "placement:drives:manage";
      const badPerm = await api("/api/admin/permissions", {
        method: "POST",
        token: admin.token,
        body: { key: "invalid key format" },
      });
      assert.equal(badPerm.status, 400);

      const createPerm = await api("/api/admin/permissions", {
        method: "POST",
        token: admin.token,
        body: {
          key: customPermKey,
          group: "placement",
          label: "Manage Placement Drives",
          description: "Allows managing campus placement drives.",
        },
      });
      assert.equal(createPerm.status, 201);
      assert.equal(createPerm.data.permission.key, customPermKey);

      const dupPerm = await api("/api/admin/permissions", {
        method: "POST",
        token: admin.token,
        body: { key: customPermKey },
      });
      assert.equal(dupPerm.status, 409);
      assert.equal(dupPerm.data.code, "PERMISSION_EXISTS");

      const customPermissions = [
        PERMISSIONS.MENTOR_STUDENTS_READ,
        PERMISSIONS.ADMIN_ACTIVITY_READ,
        customPermKey,
      ];
      const createRole = await api("/api/admin/roles", {
        method: "POST",
        token: admin.token,
        body: {
          name: "placement_coordinator",
          displayName: "Placement Coordinator",
          description: "Read-only student visibility and audit log access.",
          permissions: customPermissions,
        },
      });
      assert.equal(createRole.status, 201);
      assert.equal(createRole.data.role.name, "placement_coordinator");
      assert.deepEqual(
        [...createRole.data.role.permissions].sort(),
        [...customPermissions].sort()
      );

      const assignRole = await api(`/api/admin/users/${targetUser.id}/role`, {
        method: "PATCH",
        token: admin.token,
        body: { role: "placement_coordinator" },
      });
      assert.equal(assignRole.status, 200);
      assert.equal(assignRole.data.user.role, "placement_coordinator");

      // User's existing token resolves updated role dynamically on each request via protect()
      const meRes = await api("/api/auth/me", { token: targetUser.token });
      assert.equal(meRes.status, 200);
      assert.equal(meRes.data.user.role, "placement_coordinator");
      assert.equal(meRes.data.user.roleDisplayName, "Placement Coordinator");
      assert.ok(meRes.data.user.permissions.includes(customPermKey));

      // Permitted endpoints succeed with 200
      const allowedCases = [
        { method: "GET", path: "/api/mentor/students" },
        { method: "GET", path: `/api/mentor/students/${sampleStudent.id}/performance` },
        { method: "GET", path: "/api/admin/activity" },
      ];
      for (const tc of allowedCases) {
        const res = await api(tc.path, { method: tc.method, token: targetUser.token });
        assert.equal(res.status, 200, `Expected 200 on ${tc.method} ${tc.path}, got ${res.status}`);
      }

      // Ungranted mentor, admin, and student endpoints fail with 403 FORBIDDEN
      const deniedCases = [
        { method: "POST", path: "/api/mentor/feedback", body: { studentId: targetUser.id, rating: 5, comment: "Nice" } },
        { method: "GET", path: "/api/mentor/feedback" },
        { method: "GET", path: "/api/admin/users" },
        { method: "GET", path: "/api/admin/roles" },
        { method: "GET", path: "/api/admin/settings" },
        { method: "GET", path: "/api/interviews/companies" },
        { method: "GET", path: "/api/readiness" },
        { method: "GET", path: "/api/arena/challenges" },
      ];
      for (const tc of deniedCases) {
        const res = await api(tc.path, {
          method: tc.method,
          token: targetUser.token,
          body: tc.body,
        });
        assert.equal(res.status, 403, `Expected 403 on ${tc.method} ${tc.path}, got ${res.status}`);
        assert.equal(res.data.code, "FORBIDDEN");
      }
    });
  });

  describe("2. Backend API Enforcement Matrix & Mentor Ownership", () => {
    it("enforces 401/403/200-201 across student, mentor, and admin endpoints plus mentor feedback ownership", async () => {
      const student = await createAccountWithRole({
        name: "Matrix Student",
        email: uniqueEmail("m_student"),
        role: "student",
      });
      const mentorA = await createAccountWithRole({
        name: "Mentor Alpha",
        email: uniqueEmail("m_mentor_a"),
        role: "mentor",
      });
      const mentorB = await createAccountWithRole({
        name: "Mentor Beta",
        email: uniqueEmail("m_mentor_b"),
        role: "mentor",
      });
      const admin = await createAccountWithRole({
        name: "Matrix Admin",
        email: uniqueEmail("m_admin"),
        role: "admin",
      });

      // Restricted custom role (only admin:activity:read) used to verify 403 on student routes
      // because default mentor/admin roles inherit student permissions in DEFAULT_ROLE_DEFINITIONS.
      const auditOnlyRole = await api("/api/admin/roles", {
        method: "POST",
        token: admin.token,
        body: {
          name: "audit_viewer",
          displayName: "Audit Viewer",
          permissions: [PERMISSIONS.ADMIN_ACTIVITY_READ],
        },
      });
      assert.equal(auditOnlyRole.status, 201);

      const auditViewer = await createAccountWithRole({
        name: "Audit Viewer User",
        email: uniqueEmail("m_auditor"),
        role: "audit_viewer",
      });

      // A. Student endpoints (401 unauth, 403 auditViewer, 200/400-controller-pass student)
      const studentEndpoints = [
        { method: "GET", path: "/api/interviews/companies", okStatus: 200 },
        { method: "POST", path: "/api/interviews/start", body: {}, okStatus: 400 },
        { method: "GET", path: "/api/interviews", okStatus: 200 },
        { method: "GET", path: "/api/readiness", okStatus: 200 },
        {
          method: "PUT",
          path: "/api/readiness/profile",
          body: { candidateTrack: "fresher", skillAssessments: [{ skill: "TypeScript", rating: 4 }] },
          okStatus: 200,
        },
        { method: "GET", path: "/api/arena/challenges", okStatus: 200 },
        { method: "GET", path: "/api/mentor/feedback/received", okStatus: 200 },
      ];

      for (const ep of studentEndpoints) {
        const unauth = await api(ep.path, { method: ep.method, body: ep.body });
        assert.equal(unauth.status, 401, `Expected 401 on ${ep.method} ${ep.path}`);

        const forbidden = await api(ep.path, {
          method: ep.method,
          body: ep.body,
          token: auditViewer.token,
        });
        assert.equal(forbidden.status, 403, `Expected 403 on ${ep.method} ${ep.path}`);
        assert.equal(forbidden.data.code, "FORBIDDEN");

        const allowed = await api(ep.path, {
          method: ep.method,
          body: ep.body,
          token: student.token,
        });
        assert.equal(
          allowed.status,
          ep.okStatus,
          `Expected ${ep.okStatus} on ${ep.method} ${ep.path}, got ${allowed.status}`
        );
      }

      // B. Mentor endpoints (401 unauth, 403 student, 200/201 mentor)
      const mentorReadCases = [
        { method: "GET", path: "/api/mentor/students" },
        { method: "GET", path: `/api/mentor/students/${student.id}/performance` },
        { method: "GET", path: "/api/mentor/feedback" },
      ];
      for (const ep of mentorReadCases) {
        assert.equal((await api(ep.path, { method: ep.method })).status, 401);
        const stuRes = await api(ep.path, { method: ep.method, token: student.token });
        assert.equal(stuRes.status, 403);
        assert.equal(stuRes.data.code, "FORBIDDEN");
        const menRes = await api(ep.path, { method: ep.method, token: mentorA.token });
        assert.equal(menRes.status, 200);
      }

      // Feedback CRUD + ownership
      assert.equal(
        (await api("/api/mentor/feedback", { method: "POST", body: {} })).status,
        401
      );
      assert.equal(
        (
          await api("/api/mentor/feedback", {
            method: "POST",
            token: student.token,
            body: { studentId: student.id, rating: 5, comment: "Self note" },
          })
        ).status,
        403
      );

      const createdFb = await api("/api/mentor/feedback", {
        method: "POST",
        token: mentorA.token,
        body: {
          studentId: student.id,
          rating: 4,
          comment: "Strong problem decomposition; keep practicing edge cases.",
          strengths: ["Decomposition"],
          improvements: ["Edge cases"],
          actionItems: ["Solve 2 medium problems"],
        },
      });
      assert.equal(createdFb.status, 201);
      const feedbackId = createdFb.data.feedback._id;
      assert.ok(feedbackId);

      // Student receives Mentor A's feedback
      const received = await api("/api/mentor/feedback/received", { token: student.token });
      assert.equal(received.status, 200);
      assert.ok(received.data.feedback.some((f) => String(f._id) === String(feedbackId)));

      // Mentor B cannot PATCH or DELETE Mentor A's feedback (ownership check)
      const mentorBPatch = await api(`/api/mentor/feedback/${feedbackId}`, {
        method: "PATCH",
        token: mentorB.token,
        body: { comment: "Hijacked edit" },
      });
      assert.equal(mentorBPatch.status, 403);
      assert.equal(mentorBPatch.data.code, "FORBIDDEN");

      const mentorBDelete = await api(`/api/mentor/feedback/${feedbackId}`, {
        method: "DELETE",
        token: mentorB.token,
      });
      assert.equal(mentorBDelete.status, 403);
      assert.equal(mentorBDelete.data.code, "FORBIDDEN");

      // Mentor A can PATCH and DELETE own feedback
      const mentorAPatch = await api(`/api/mentor/feedback/${feedbackId}`, {
        method: "PATCH",
        token: mentorA.token,
        body: { rating: 5, comment: "Updated coaching review." },
      });
      assert.equal(mentorAPatch.status, 200);
      assert.equal(mentorAPatch.data.feedback.rating, 5);

      const mentorADelete = await api(`/api/mentor/feedback/${feedbackId}`, {
        method: "DELETE",
        token: mentorA.token,
      });
      assert.equal(mentorADelete.status, 200);

      // C. Admin endpoints (401 unauth, 403 mentor/student, 200/201 admin)
      const tempPermKey = "reports:export:csv";
      const adminCases = [
        { method: "GET", path: "/api/admin/users", okStatus: 200 },
        {
          method: "PATCH",
          path: `/api/admin/users/${student.id}/role`,
          body: { role: "student" },
          okStatus: 200,
        },
        {
          method: "PATCH",
          path: `/api/admin/users/${student.id}/status`,
          body: { isActive: true },
          okStatus: 200,
        },
        { method: "GET", path: "/api/admin/permissions", okStatus: 200 },
        {
          method: "POST",
          path: "/api/admin/permissions",
          body: { key: tempPermKey, group: "reports", label: "Export CSV" },
          okStatus: 201,
        },
        { method: "GET", path: "/api/admin/roles", okStatus: 200 },
        { method: "GET", path: "/api/admin/activity", okStatus: 200 },
        { method: "GET", path: "/api/admin/settings", okStatus: 200 },
        {
          method: "PUT",
          path: "/api/admin/settings",
          body: { platformName: "AI Interview Assistant Pro" },
          okStatus: 200,
        },
      ];

      for (const ep of adminCases) {
        const unauth = await api(ep.path, { method: ep.method, body: ep.body });
        assert.equal(unauth.status, 401, `Expected 401 on ${ep.method} ${ep.path}`);

        for (const nonAdmin of [student, mentorA]) {
          const denied = await api(ep.path, {
            method: ep.method,
            body: ep.body,
            token: nonAdmin.token,
          });
          assert.equal(
            denied.status,
            403,
            `Expected 403 for ${nonAdmin.role} on ${ep.method} ${ep.path}`
          );
          assert.equal(denied.data.code, "FORBIDDEN");
        }

        const ok = await api(ep.path, {
          method: ep.method,
          body: ep.body,
          token: admin.token,
        });
        assert.equal(
          ok.status,
          ep.okStatus,
          `Expected ${ep.okStatus} for admin on ${ep.method} ${ep.path}, got ${ok.status}`
        );
      }

      // Admin role POST / PATCH / DELETE lifecycle
      const roleCreate = await api("/api/admin/roles", {
        method: "POST",
        token: admin.token,
        body: {
          name: "temp_reviewer",
          displayName: "Temp Reviewer",
          permissions: [tempPermKey],
        },
      });
      assert.equal(roleCreate.status, 201);
      const tempRoleId = roleCreate.data.role._id;

      assert.equal(
        (
          await api(`/api/admin/roles/${tempRoleId}`, {
            method: "PATCH",
            token: mentorA.token,
            body: { displayName: "Blocked" },
          })
        ).status,
        403
      );
      assert.equal(
        (
          await api(`/api/admin/roles/${tempRoleId}`, {
            method: "PATCH",
            token: admin.token,
            body: { displayName: "Temp Reviewer Updated" },
          })
        ).status,
        200
      );
      assert.equal(
        (
          await api(`/api/admin/roles/${tempRoleId}`, {
            method: "DELETE",
            token: student.token,
          })
        ).status,
        403
      );
      assert.equal(
        (
          await api(`/api/admin/roles/${tempRoleId}`, {
            method: "DELETE",
            token: admin.token,
          })
        ).status,
        200
      );
    });
  });

  describe("3. Security, Governance, Maintenance Mode & Audit Log Invariants", () => {
    it("blocks self-registration privilege escalation and logs PRIVILEGE_ESCALATION_ATTEMPT", async () => {
      const escalationPayloads = [
        { email: uniqueEmail("esc_admin"), role: "admin" },
        { email: uniqueEmail("esc_mentor"), role: "mentor" },
        { email: uniqueEmail("esc_perms"), permissions: ["admin:users:write"] },
      ];

      for (const payload of escalationPayloads) {
        const res = await api("/api/auth/register", {
          method: "POST",
          body: {
            name: "Escalation Attacker",
            password: "StrongPassword!999",
            ...payload,
          },
        });
        assert.equal(res.status, 403);
        assert.equal(res.data.code, "ROLE_ASSIGNMENT_FORBIDDEN");

        const log = await ActivityLog.findOne({
          actorEmail: payload.email.toLowerCase(),
          action: "PRIVILEGE_ESCALATION_ATTEMPT",
          status: "denied",
        }).lean();
        assert.ok(log, `PRIVILEGE_ESCALATION_ATTEMPT must be logged for ${payload.email}`);
      }
    });

    it("enforces disabled account login (403 with valid password, 401 with wrong password) and revokes active sessions", async () => {
      const admin = await createAccountWithRole({
        name: "Status Admin",
        email: uniqueEmail("status_admin"),
        role: "admin",
      });
      const victim = await createAccountWithRole({
        name: "Disabled Target",
        email: uniqueEmail("disabled_user"),
        role: "student",
      });

      const disableRes = await api(`/api/admin/users/${victim.id}/status`, {
        method: "PATCH",
        token: admin.token,
        body: { isActive: false },
      });
      assert.equal(disableRes.status, 200);
      assert.equal(disableRes.data.user.isActive, false);

      // Existing session was revoked immediately
      const activeSessions = await Session.countDocuments({
        userId: victim.id,
        isActive: true,
      });
      assert.equal(activeSessions, 0);

      const postDisableMe = await api("/api/auth/me", { token: victim.token });
      assert.equal(postDisableMe.status, 401);
      assert.equal(postDisableMe.data.code, "SESSION_REVOKED");

      // Wrong password must still return 401 INVALID_CREDENTIALS (prevents enumeration)
      const wrongPwdLogin = await api("/api/auth/login", {
        method: "POST",
        body: { email: victim.email, password: "WrongPassword!123" },
      });
      assert.equal(wrongPwdLogin.status, 401);
      assert.equal(wrongPwdLogin.data.code, "INVALID_CREDENTIALS");

      // Valid password returns 403 ACCOUNT_DISABLED
      const validPwdLogin = await api("/api/auth/login", {
        method: "POST",
        body: { email: victim.email, password: victim.password },
      });
      assert.equal(validPwdLogin.status, 403);
      assert.equal(validPwdLogin.data.code, "ACCOUNT_DISABLED");
    });

    it("protects last active admin, self-disable, system roles, and in-use custom roles", async () => {
      // Ensure exactly 1 active admin exists for LAST_ADMIN_PROTECTED test
      await User.updateMany(
        { role: "admin" },
        { $set: { role: "student" } }
      );
      const soleAdmin = await createAccountWithRole({
        name: "Sole Admin",
        email: uniqueEmail("sole_admin"),
        role: "admin",
      });

      // Cannot disable self
      const selfDisable = await api(`/api/admin/users/${soleAdmin.id}/status`, {
        method: "PATCH",
        token: soleAdmin.token,
        body: { isActive: false },
      });
      assert.equal(selfDisable.status, 400);
      assert.equal(selfDisable.data.code, "CANNOT_DISABLE_SELF");

      // Cannot demote the sole active admin
      const demoteSole = await api(`/api/admin/users/${soleAdmin.id}/role`, {
        method: "PATCH",
        token: soleAdmin.token,
        body: { role: "student" },
      });
      assert.equal(demoteSole.status, 400);
      assert.equal(demoteSole.data.code, "LAST_ADMIN_PROTECTED");

      const secondAdmin = await createAccountWithRole({
        name: "Second Admin",
        email: uniqueEmail("second_admin"),
        role: "admin",
      });

      // Custom role with admin:users:write can attempt to disable sole remaining active admin -> LAST_ADMIN_PROTECTED
      const userManagerRole = await api("/api/admin/roles", {
        method: "POST",
        token: soleAdmin.token,
        body: {
          name: "user_manager_custom",
          displayName: "User Manager",
          permissions: [PERMISSIONS.ADMIN_USERS_READ, PERMISSIONS.ADMIN_USERS_WRITE],
        },
      });
      assert.equal(userManagerRole.status, 201);

      const demoteSecond = await api(`/api/admin/users/${secondAdmin.id}/role`, {
        method: "PATCH",
        token: soleAdmin.token,
        body: { role: "user_manager_custom" },
      });
      assert.equal(demoteSecond.status, 200);

      const disableLastAdmin = await api(`/api/admin/users/${soleAdmin.id}/status`, {
        method: "PATCH",
        token: secondAdmin.token,
        body: { isActive: false },
      });
      assert.equal(disableLastAdmin.status, 400);
      assert.equal(disableLastAdmin.data.code, "LAST_ADMIN_PROTECTED");

      // System role protections
      const adminRoleDoc = await Role.findOne({ name: "admin" }).lean();
      const mentorRoleDoc = await Role.findOne({ name: "mentor" }).lean();

      const delSystem = await api(`/api/admin/roles/${mentorRoleDoc._id}`, {
        method: "DELETE",
        token: soleAdmin.token,
      });
      assert.equal(delSystem.status, 400);
      assert.equal(delSystem.data.code, "SYSTEM_ROLE_PROTECTED");

      const deactivateSystem = await api(`/api/admin/roles/${mentorRoleDoc._id}`, {
        method: "PATCH",
        token: soleAdmin.token,
        body: { isActive: false },
      });
      assert.equal(deactivateSystem.status, 400);
      assert.equal(deactivateSystem.data.code, "SYSTEM_ROLE_PROTECTED");

      const renameSystem = await api(`/api/admin/roles/${mentorRoleDoc._id}`, {
        method: "PATCH",
        token: soleAdmin.token,
        body: { name: "coach" },
      });
      assert.equal(renameSystem.status, 400);
      assert.equal(renameSystem.data.code, "SYSTEM_ROLE_PROTECTED");

      const stripCoreAdmin = await api(`/api/admin/roles/${adminRoleDoc._id}`, {
        method: "PATCH",
        token: soleAdmin.token,
        body: { permissions: [PERMISSIONS.ADMIN_USERS_READ] },
      });
      assert.equal(stripCoreAdmin.status, 400);
      assert.equal(stripCoreAdmin.data.code, "SYSTEM_ROLE_PROTECTED");

      // ROLE_IN_USE (409) when deleting or renaming a custom role assigned to a user
      const customRoleId = userManagerRole.data.role._id;
      const deleteInUse = await api(`/api/admin/roles/${customRoleId}`, {
        method: "DELETE",
        token: soleAdmin.token,
      });
      assert.equal(deleteInUse.status, 409);
      assert.equal(deleteInUse.data.code, "ROLE_IN_USE");

      const renameInUse = await api(`/api/admin/roles/${customRoleId}`, {
        method: "PATCH",
        token: soleAdmin.token,
        body: { name: "renamed_user_manager" },
      });
      assert.equal(renameInUse.status, 409);
      assert.equal(renameInUse.data.code, "ROLE_IN_USE");
    });

    it("enforces maintenanceMode (503 on student/mentor routes, bypass for admin & admin:settings:write) and sanitized ActivityLog", async () => {
      const admin = await createAccountWithRole({
        name: "Maint Admin",
        email: uniqueEmail("maint_admin"),
        role: "admin",
      });
      const student = await createAccountWithRole({
        name: "Maint Student",
        email: uniqueEmail("maint_student"),
        role: "student",
      });
      const mentor = await createAccountWithRole({
        name: "Maint Mentor",
        email: uniqueEmail("maint_mentor"),
        role: "mentor",
      });

      const settingsBypassRole = await api("/api/admin/roles", {
        method: "POST",
        token: admin.token,
        body: {
          name: "ops_maintainer",
          displayName: "Ops Maintainer",
          permissions: [
            PERMISSIONS.ADMIN_SETTINGS_WRITE,
            PERMISSIONS.INTERVIEWS_READ,
          ],
        },
      });
      assert.equal(settingsBypassRole.status, 201);

      const opsUser = await createAccountWithRole({
        name: "Ops User",
        email: uniqueEmail("maint_ops"),
        role: "ops_maintainer",
      });

      try {
        const enableMaint = await api("/api/admin/settings", {
          method: "PUT",
          token: admin.token,
          body: { maintenanceMode: true },
        });
        assert.equal(enableMaint.status, 200);
        assert.equal(enableMaint.data.settings.maintenanceMode, true);

        // Student and mentor routes return 503 MAINTENANCE_MODE
        const stuCompanies = await api("/api/interviews/companies", {
          token: student.token,
        });
        assert.equal(stuCompanies.status, 503);
        assert.equal(stuCompanies.data.code, "MAINTENANCE_MODE");

        const stuReadiness = await api("/api/readiness", {
          token: student.token,
        });
        assert.equal(stuReadiness.status, 503);
        assert.equal(stuReadiness.data.code, "MAINTENANCE_MODE");

        const menStudents = await api("/api/mentor/students", {
          token: mentor.token,
        });
        assert.equal(menStudents.status, 503);
        assert.equal(menStudents.data.code, "MAINTENANCE_MODE");

        // Admin routes & admin:settings:write bypass still succeed
        const adminUsers = await api("/api/admin/users", { token: admin.token });
        assert.equal(adminUsers.status, 200);

        const opsBypass = await api("/api/interviews/companies", {
          token: opsUser.token,
        });
        assert.equal(opsBypass.status, 200);
      } finally {
        await SystemSetting.updateOne(
          { key: "platform_settings" },
          { $set: { maintenanceMode: false } }
        );
      }

      // Trigger an explicit UNAUTHORIZED_ACCESS denial and verify ActivityLog recording & sensitive key redaction
      const deniedRes = await api("/api/admin/users", { token: student.token });
      assert.equal(deniedRes.status, 403);

      const deniedLog = await ActivityLog.findOne({
        actorId: student.id,
        action: "UNAUTHORIZED_ACCESS",
        status: "denied",
      }).lean();
      assert.ok(deniedLog, "UNAUTHORIZED_ACCESS denial must be logged");
      assert.equal(deniedLog.details.method, "GET");
      assert.ok(deniedLog.details.missingPermissions.includes(PERMISSIONS.ADMIN_USERS_READ));

      // Verify ActivityLog redaction of sensitive keys
      const createdRedacted = await logActivity({
        actorId: admin.id,
        actorEmail: admin.email,
        actorRole: "admin",
        action: "SENSITIVE_REDACTION_CHECK",
        resourceType: "security",
        status: "success",
        details: {
          password: "plain-secret-password",
          token: "raw-jwt-token-value",
          jti: "secret-jti-id",
          nested: {
            clientSecret: "super-secret-value",
            safeField: "visible-value",
          },
        },
      });
      assert.ok(createdRedacted);
      assert.equal(createdRedacted.details.password, "[REDACTED]");
      assert.equal(createdRedacted.details.token, "[REDACTED]");
      assert.equal(createdRedacted.details.jti, "[REDACTED]");
      assert.equal(createdRedacted.details.nested.clientSecret, "[REDACTED]");
      assert.equal(createdRedacted.details.nested.safeField, "visible-value");

      const activityRes = await api("/api/admin/activity?limit=50", {
        token: admin.token,
      });
      assert.equal(activityRes.status, 200);
      const serializedLogs = JSON.stringify(activityRes.data.logs);
      assert.equal(serializedLogs.includes("plain-secret-password"), false);
      assert.equal(serializedLogs.includes("raw-jwt-token-value"), false);
      assert.equal(serializedLogs.includes("secret-jti-id"), false);
      assert.equal(serializedLogs.includes("super-secret-value"), false);
    });
  });
});
