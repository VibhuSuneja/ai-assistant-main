import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  BUILT_IN_ROLE_PERMISSIONS,
  PERMISSIONS,
  PUBLIC_NAV_ITEMS,
  canAccessRoute,
  getDefaultLandingRoute,
  getEffectivePermissions,
  getNavItemsForUser,
  hasAllPermissions,
  hasAnyPermission,
  hasPermission,
  type RbacSubject,
} from "@/lib/rbac";

const studentUser: RbacSubject = {
  role: "student",
  permissions: [...BUILT_IN_ROLE_PERMISSIONS.student],
};

const mentorUser: RbacSubject = {
  role: "mentor",
  permissions: [
    ...BUILT_IN_ROLE_PERMISSIONS.student,
    ...BUILT_IN_ROLE_PERMISSIONS.mentor,
  ],
};

const adminUser: RbacSubject = {
  role: "admin",
  permissions: Object.values(PERMISSIONS),
};

const customCoordinator: RbacSubject = {
  role: "placement_coordinator",
  permissions: [
    PERMISSIONS.MENTOR_STUDENTS_READ,
    PERMISSIONS.ADMIN_ACTIVITY_READ,
    "placement:drives:manage",
  ],
};

describe("Client RBAC Utilities (lib/rbac.ts)", () => {
  it("resolves effective permissions and fails closed on empty permissions[], unknown roles, or null subjects", () => {
    assert.deepEqual(getEffectivePermissions(null), []);
    assert.deepEqual(getEffectivePermissions(undefined), []);

    // Fail-closed: explicit empty permissions array overrides role fallback
    assert.deepEqual(
      getEffectivePermissions({ role: "admin", permissions: [] }),
      []
    );
    assert.equal(
      hasPermission({ role: "admin", permissions: [] }, PERMISSIONS.ADMIN_USERS_READ),
      false
    );

    // Fallback for legacy stored user objects without permissions array
    assert.deepEqual(
      getEffectivePermissions({ role: "student" }),
      BUILT_IN_ROLE_PERMISSIONS.student
    );
    assert.deepEqual(
      getEffectivePermissions({ role: "mentor" }),
      BUILT_IN_ROLE_PERMISSIONS.mentor
    );
    assert.deepEqual(
      getEffectivePermissions({ role: "admin" }),
      BUILT_IN_ROLE_PERMISSIONS.admin
    );

    // Unknown role without permissions fails closed
    assert.deepEqual(getEffectivePermissions({ role: "unknown_role" }), []);

    // Custom role permissions are preserved
    assert.deepEqual(
      getEffectivePermissions(customCoordinator),
      customCoordinator.permissions
    );
  });

  it("evaluates hasPermission, hasAnyPermission, and hasAllPermissions accurately", () => {
    assert.equal(hasPermission(studentUser, PERMISSIONS.INTERVIEWS_READ), true);
    assert.equal(hasPermission(studentUser, PERMISSIONS.MENTOR_STUDENTS_READ), false);
    assert.equal(hasPermission(null, PERMISSIONS.INTERVIEWS_READ), false);
    assert.equal(hasPermission(studentUser, ""), false);

    assert.equal(
      hasAnyPermission(customCoordinator, [
        PERMISSIONS.ADMIN_USERS_READ,
        PERMISSIONS.ADMIN_ACTIVITY_READ,
      ]),
      true
    );
    assert.equal(
      hasAnyPermission(customCoordinator, [
        PERMISSIONS.ADMIN_USERS_READ,
        PERMISSIONS.ADMIN_SETTINGS_WRITE,
      ]),
      false
    );
    assert.equal(hasAnyPermission(studentUser, []), true);
    assert.equal(hasAnyPermission(null, []), false);

    assert.equal(
      hasAllPermissions(customCoordinator, [
        PERMISSIONS.MENTOR_STUDENTS_READ,
        "placement:drives:manage",
      ]),
      true
    );
    assert.equal(
      hasAllPermissions(customCoordinator, [
        PERMISSIONS.MENTOR_STUDENTS_READ,
        PERMISSIONS.MENTOR_FEEDBACK_WRITE,
      ]),
      false
    );
    assert.equal(hasAllPermissions(studentUser, []), true);
    assert.equal(hasAllPermissions(null, []), false);
  });

  it("enforces canAccessRoute across student, mentor, admin, custom role, and unauthenticated users", () => {
    const matrix: Array<{
      user: RbacSubject;
      allowed: string[];
      denied: string[];
    }> = [
      {
        user: null,
        allowed: [],
        denied: ["/", "/dashboard", "/practice", "/mentor", "/admin", "/security"],
      },
      {
        user: studentUser,
        allowed: [
          "/dashboard",
          "/practice",
          "/interview",
          "/history",
          "/history?tab=recent",
          "/arena/",
          "/security",
        ],
        denied: ["/mentor", "/mentor/students", "/admin", "/admin/users"],
      },
      {
        user: mentorUser,
        allowed: ["/dashboard", "/practice", "/mentor", "/mentor/students/1", "/security"],
        denied: ["/admin", "/admin/settings"],
      },
      {
        user: adminUser,
        allowed: ["/dashboard", "/practice", "/arena", "/mentor", "/admin", "/security"],
        denied: [],
      },
      {
        user: customCoordinator,
        allowed: ["/mentor", "/admin", "/security"],
        denied: ["/dashboard", "/practice", "/interview", "/history", "/arena"],
      },
    ];

    for (const row of matrix) {
      for (const path of row.allowed) {
        assert.equal(
          canAccessRoute(row.user, path),
          true,
          `Expected ${row.user?.role ?? "anon"} to access ${path}`
        );
      }
      for (const path of row.denied) {
        assert.equal(
          canAccessRoute(row.user, path),
          false,
          `Expected ${row.user?.role ?? "anon"} to be denied ${path}`
        );
      }
    }
  });

  it("computes dynamic navigation links and default landing routes per role", () => {
    assert.deepEqual(getNavItemsForUser(null), PUBLIC_NAV_ITEMS);
    assert.equal(getDefaultLandingRoute(null), "/");

    const studentHrefs = getNavItemsForUser(studentUser).map((i) => i.href);
    assert.deepEqual(studentHrefs, [
      "/dashboard",
      "/practice",
      "/arena",
      "/history",
      "/security",
    ]);
    assert.equal(getDefaultLandingRoute(studentUser), "/dashboard");

    const mentorHrefs = getNavItemsForUser(mentorUser).map((i) => i.href);
    assert.ok(mentorHrefs.includes("/mentor"));
    assert.equal(mentorHrefs.includes("/admin"), false);
    assert.equal(getDefaultLandingRoute(mentorUser), "/mentor");

    const adminHrefs = getNavItemsForUser(adminUser).map((i) => i.href);
    assert.ok(adminHrefs.includes("/admin"));
    assert.ok(adminHrefs.includes("/mentor"));
    assert.equal(getDefaultLandingRoute(adminUser), "/admin");

    const customHrefs = getNavItemsForUser(customCoordinator).map((i) => i.href);
    assert.deepEqual(customHrefs, ["/mentor", "/admin", "/security"]);
    assert.equal(getDefaultLandingRoute(customCoordinator), "/admin");

    const readOnlyMentor: RbacSubject = {
      role: "mentor_viewer",
      permissions: [PERMISSIONS.MENTOR_STUDENTS_READ],
    };
    assert.equal(getDefaultLandingRoute(readOnlyMentor), "/mentor");

    const minimalUser: RbacSubject = {
      role: "auditor_custom",
      permissions: ["custom:only"],
    };
    assert.deepEqual(
      getNavItemsForUser(minimalUser).map((i) => i.href),
      ["/security"]
    );
    assert.equal(getDefaultLandingRoute(minimalUser), "/security");
  });
});
