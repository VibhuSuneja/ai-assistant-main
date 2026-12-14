import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AuthContext, type AuthContextValue } from "@/context/Authcontext";
import type { StoredUser } from "@/lib/auth";
import {
  BUILT_IN_ROLE_PERMISSIONS,
  PERMISSIONS,
  hasAllPermissions,
  hasAnyPermission,
  hasPermission,
} from "@/lib/rbac";
import { ProtectedRoute } from "@/components/rbac/ProtectedRoute";
import { UnauthorizedView } from "@/components/rbac/UnauthorizedView";
import { PermissionGate } from "@/components/rbac/PermissionGate";
import { Navbar } from "@/components/Navbar";
import { MentorDashboard } from "@/components/mentor/MentorDashboard";
import { AdminDashboard } from "@/components/admin/AdminDashboard";
import { ReadinessPanel } from "@/components/ReadinessPanel";
import DashboardPage from "@/app/dashboard/page";

interface StateTracker {
  count: number;
  overrides: Record<number, unknown>;
}

const globalWithTestState = globalThis as typeof globalThis & {
  __RBAC_TEST_STATE_OVERRIDES__?: StateTracker | null;
  __TEST_PATHNAME__?: string;
};

function withStateOverrides<T>(
  overrides: Record<number, unknown>,
  fn: () => T
): T {
  globalWithTestState.__RBAC_TEST_STATE_OVERRIDES__ = {
    count: 0,
    overrides,
  };
  try {
    return fn();
  } finally {
    globalWithTestState.__RBAC_TEST_STATE_OVERRIDES__ = null;
  }
}

function makeAuthValue(
  user: StoredUser | null,
  overrides: Partial<AuthContextValue> = {}
): AuthContextValue {
  return {
    user,
    token: user ? "test-jwt-token" : null,
    isLoading: false,
    isLoggedIn: Boolean(user),
    login: async () => {},
    register: async () => ({
      requiresVerification: true,
      email: user?.email || "",
      message: "ok",
    }),
    logout: async () => {},
    clearLocalSession: () => {},
    refreshUser: async () => {},
    hasPermission: (perm: string) => hasPermission(user, perm),
    hasAnyPermission: (perms: string[]) => hasAnyPermission(user, perms),
    hasAllPermissions: (perms: string[]) => hasAllPermissions(user, perms),
    ...overrides,
  };
}

function renderWithAuth(
  user: StoredUser | null,
  element: ReactNode,
  authOverrides: Partial<AuthContextValue> = {}
): string {
  const value = makeAuthValue(user, authOverrides);
  return renderToStaticMarkup(
    <AuthContext.Provider value={value}>{element}</AuthContext.Provider>
  );
}

const studentUser: StoredUser = {
  id: "u-student-1",
  name: "Alice Student",
  email: "alice@example.com",
  role: "student",
  roleDisplayName: "Student",
  permissions: [...BUILT_IN_ROLE_PERMISSIONS.student],
};

const mentorUser: StoredUser = {
  id: "u-mentor-1",
  name: "Bob Mentor",
  email: "bob@example.com",
  role: "mentor",
  roleDisplayName: "Mentor",
  permissions: [
    ...BUILT_IN_ROLE_PERMISSIONS.student,
    ...BUILT_IN_ROLE_PERMISSIONS.mentor,
  ],
};

const adminUser: StoredUser = {
  id: "u-admin-1",
  name: "Carol Admin",
  email: "carol@example.com",
  role: "admin",
  roleDisplayName: "Administrator",
  permissions: Object.values(PERMISSIONS),
};

const customCoordinatorUser: StoredUser = {
  id: "u-coord-1",
  name: "Dana Coordinator",
  email: "dana@example.com",
  role: "placement_coordinator",
  roleDisplayName: "Placement Coordinator",
  permissions: [
    PERMISSIONS.MENTOR_STUDENTS_READ,
    PERMISSIONS.ADMIN_ACTIVITY_READ,
    "placement:drives:manage",
  ],
};

describe("UI RBAC Component Rendering & Access Control", () => {
  it("ProtectedRoute renders 403 UnauthorizedView when lacking permission and renders children when permitted", () => {
    const deniedHtml = renderWithAuth(
      studentUser,
      <ProtectedRoute anyOfPermissions={[PERMISSIONS.ADMIN_USERS_READ]}>
        <div>SECRET_ADMIN_PANEL</div>
      </ProtectedRoute>
    );
    assert.ok(deniedHtml.includes("403 — Access Denied"));
    assert.ok(deniedHtml.includes("Student"));
    assert.ok(deniedHtml.includes("Back to Dashboard"));
    assert.equal(deniedHtml.includes("SECRET_ADMIN_PANEL"), false);

    const allowedHtml = renderWithAuth(
      adminUser,
      <ProtectedRoute anyOfPermissions={[PERMISSIONS.ADMIN_USERS_READ]}>
        <div>SECRET_ADMIN_PANEL</div>
      </ProtectedRoute>
    );
    assert.ok(allowedHtml.includes("SECRET_ADMIN_PANEL"));
    assert.equal(allowedHtml.includes("403 — Access Denied"), false);

    const customAllowedHtml = renderWithAuth(
      customCoordinatorUser,
      <ProtectedRoute
        requiredPermissions={[
          PERMISSIONS.MENTOR_STUDENTS_READ,
          "placement:drives:manage",
        ]}
      >
        <div>COORDINATOR_CONTENT</div>
      </ProtectedRoute>
    );
    assert.ok(customAllowedHtml.includes("COORDINATOR_CONTENT"));

    const unauthHtml = renderWithAuth(
      null,
      <ProtectedRoute requiredPermissions={[PERMISSIONS.INTERVIEWS_READ]}>
        <div>PRIVATE_CONTENT</div>
      </ProtectedRoute>
    );
    assert.equal(unauthHtml, "");

    const loadingHtml = renderWithAuth(
      null,
      <ProtectedRoute requiredPermissions={[PERMISSIONS.INTERVIEWS_READ]}>
        <div>PRIVATE_CONTENT</div>
      </ProtectedRoute>,
      { isLoading: true }
    );
    assert.ok(loadingHtml.includes("Verifying access"));
    assert.equal(loadingHtml.includes("PRIVATE_CONTENT"), false);
  });

  it("UnauthorizedView displays role badge and role-appropriate back route", () => {
    const mentorDenied = renderWithAuth(mentorUser, <UnauthorizedView />);
    assert.ok(mentorDenied.includes("403 — Access Denied"));
    assert.ok(mentorDenied.includes("Mentor"));
    assert.ok(mentorDenied.includes('href="/mentor"'));
    assert.ok(mentorDenied.includes("Back to Mentor Hub"));

    const adminDenied = renderWithAuth(adminUser, <UnauthorizedView />);
    assert.ok(adminDenied.includes("Administrator"));
    assert.ok(adminDenied.includes('href="/admin"'));
    assert.ok(adminDenied.includes("Back to Admin Console"));

    const noPermDenied = renderWithAuth(
      { ...studentUser, role: "guest", roleDisplayName: "Guest", permissions: [] },
      <UnauthorizedView />
    );
    assert.ok(noPermDenied.includes("Guest"));
    assert.ok(noPermDenied.includes('href="/security"'));
  });

  it("PermissionGate enforces single, anyOf, allOf, fallback, and fail-closed empty permissions", () => {
    const allowed = renderWithAuth(
      mentorUser,
      <PermissionGate
        permission={PERMISSIONS.MENTOR_FEEDBACK_WRITE}
        fallback={<span>READ_ONLY_FALLBACK</span>}
      >
        <button type="button">Write Feedback</button>
      </PermissionGate>
    );
    assert.ok(allowed.includes("Write Feedback"));
    assert.equal(allowed.includes("READ_ONLY_FALLBACK"), false);

    const denied = renderWithAuth(
      studentUser,
      <PermissionGate
        permission={PERMISSIONS.MENTOR_FEEDBACK_WRITE}
        fallback={<span>READ_ONLY_FALLBACK</span>}
      >
        <button type="button">Write Feedback</button>
      </PermissionGate>
    );
    assert.equal(denied.includes("Write Feedback"), false);
    assert.ok(denied.includes("READ_ONLY_FALLBACK"));

    const failClosed = renderWithAuth(
      { ...adminUser, permissions: [] },
      <PermissionGate anyOf={[PERMISSIONS.ADMIN_USERS_READ]}>
        <span>SHOULD_NOT_SHOW</span>
      </PermissionGate>
    );
    assert.equal(failClosed, "");

    const allOfPassed = renderWithAuth(
      customCoordinatorUser,
      <PermissionGate
        allOf={[PERMISSIONS.MENTOR_STUDENTS_READ, "placement:drives:manage"]}
      >
        <span>CUSTOM_PERM_GRANTED</span>
      </PermissionGate>
    );
    assert.ok(allOfPassed.includes("CUSTOM_PERM_GRANTED"));
  });

  it("Navbar renders role-specific navigation links and role badges per role", () => {
    globalWithTestState.__TEST_PATHNAME__ = "/dashboard";

    const unauthNav = renderWithAuth(null, <Navbar />);
    assert.ok(unauthNav.includes("Features"));
    assert.ok(unauthNav.includes("Login"));
    assert.ok(unauthNav.includes("Get Started"));
    assert.equal(unauthNav.includes("Admin Console"), false);
    assert.equal(unauthNav.includes("Mentor Hub"), false);

    const studentNav = renderWithAuth(studentUser, <Navbar />);
    assert.ok(studentNav.includes("Dashboard"));
    assert.ok(studentNav.includes("Practice"));
    assert.ok(studentNav.includes("Arena"));
    assert.ok(studentNav.includes("My Sessions"));
    assert.ok(studentNav.includes("Security"));
    assert.ok(studentNav.includes("Student"));
    assert.equal(studentNav.includes("Mentor Hub"), false);
    assert.equal(studentNav.includes("Admin Console"), false);

    const mentorNav = renderWithAuth(mentorUser, <Navbar />);
    assert.ok(mentorNav.includes("Mentor Hub"));
    assert.ok(mentorNav.includes("Mentor"));
    assert.equal(mentorNav.includes("Admin Console"), false);

    const adminNav = renderWithAuth(adminUser, <Navbar />);
    assert.ok(adminNav.includes("Admin Console"));
    assert.ok(adminNav.includes("Mentor Hub"));
    assert.ok(adminNav.includes("Administrator"));

    const customNav = renderWithAuth(customCoordinatorUser, <Navbar />);
    assert.ok(customNav.includes("Mentor Hub"));
    assert.ok(customNav.includes("Admin Console"));
    assert.ok(customNav.includes("Security"));
    assert.ok(customNav.includes("Placement Coordinator"));
    assert.equal(customNav.includes("Practice"), false);
    assert.equal(customNav.includes("Arena"), false);
  });

  it("MentorDashboard hides feedback creation/edit/delete controls for read-only custom role", () => {
    const sampleStudent = {
      _id: "stu-1",
      id: "stu-1",
      name: "Jordan Learner",
      email: "jordan@example.com",
      role: "student",
      isActive: true,
      isEmailVerified: true,
      createdAt: "2026-12-10T00:00:00.000Z",
      stats: {
        completedInterviews: 2,
        averageInterviewScore: 84,
        lastInterviewAt: "2026-12-12T00:00:00.000Z",
        readinessScore: 76,
        readinessCategory: "High Potential Candidate",
        candidateTrack: "fresher",
        feedbackCount: 1,
        latestFeedbackAt: "2026-12-12T00:00:00.000Z",
      },
    };

    const samplePerformance = {
      student: {
        id: "stu-1",
        name: "Jordan Learner",
        email: "jordan@example.com",
        role: "student",
        isActive: true,
      },
      summary: {
        completedInterviews: 2,
        averageInterviewScore: 84,
        latestReadinessScore: 76,
        latestReadinessCategory: "High Potential Candidate",
        arenaPoints: 180,
        arenaRank: "Silver",
        feedbackCount: 1,
      },
      interviews: [
        {
          _id: "inv-1",
          id: "inv-1",
          domain: "Backend Engineering",
          company: "General",
          score: 84,
          duration: 15,
          createdAt: "2026-12-11T00:00:00.000Z",
        },
      ],
      readinessProfile: null,
      arenaProfile: {
        totalPoints: 180,
        rankTier: "Silver",
        currentStreak: 3,
        stats: { totalCompleted: 4, averageScore: 88, bestScore: 95 },
      },
      feedback: [
        {
          _id: "fb-1",
          studentId: "stu-1",
          mentorId: { _id: "u-mentor-1", name: "Bob Mentor", email: "bob@example.com" },
          interviewId: {
            _id: "inv-1",
            domain: "Backend Engineering",
            company: "General",
            score: 84,
            createdAt: "2026-12-11T00:00:00.000Z",
          },
          rating: 5,
          comment: "Great system design clarity.",
          createdAt: "2026-12-10T00:00:00.000Z",
        },
      ],
    };

    const stateOverrides = {
      3: 1,
      4: [sampleStudent],
      7: "stu-1",
      8: samplePerformance,
    };

    const fullMentorHtml = withStateOverrides(stateOverrides, () =>
      renderWithAuth(mentorUser, <MentorDashboard />)
    );
    assert.equal(fullMentorHtml.includes("undefined%"), false);
    assert.ok(fullMentorHtml.includes("Student Roster (1)"));
    assert.ok(fullMentorHtml.includes("Jordan Learner"));
    assert.ok(fullMentorHtml.includes("84%"));
    assert.ok(fullMentorHtml.includes("76%"));
    assert.ok(fullMentorHtml.includes("Silver"));
    assert.ok(fullMentorHtml.includes("Add Coaching Feedback"));
    assert.ok(fullMentorHtml.includes("Submit Feedback"));
    assert.ok(fullMentorHtml.includes("Feedback History (1)"));
    assert.ok(fullMentorHtml.includes("Edit"));
    assert.ok(fullMentorHtml.includes("Delete"));

    const readOnlyStudentsRole: StoredUser = {
      ...customCoordinatorUser,
      permissions: [PERMISSIONS.MENTOR_STUDENTS_READ],
    };
    const readOnlyHtml = withStateOverrides(stateOverrides, () =>
      renderWithAuth(readOnlyStudentsRole, <MentorDashboard />)
    );
    assert.equal(readOnlyHtml.includes("undefined%"), false);
    assert.ok(readOnlyHtml.includes("Student Roster (1)"));
    assert.ok(readOnlyHtml.includes("Jordan Learner"));
    assert.ok(readOnlyHtml.includes("84%"));
    assert.ok(readOnlyHtml.includes("76%"));
    assert.ok(readOnlyHtml.includes("Interview Breakdown (1)"));
    assert.equal(readOnlyHtml.includes("Add Coaching Feedback"), false);
    assert.equal(readOnlyHtml.includes("Submit Feedback"), false);
    assert.equal(readOnlyHtml.includes("Feedback History"), false);
    assert.equal(readOnlyHtml.includes(">Edit<"), false);
    assert.equal(readOnlyHtml.includes(">Delete<"), false);

    const feedbackReadOnlyRole: StoredUser = {
      ...customCoordinatorUser,
      permissions: [PERMISSIONS.MENTOR_FEEDBACK_READ],
    };
    const standaloneFeedbackHtml = withStateOverrides(
      {
        11: [
          {
            _id: "fb-standalone",
            studentId: { name: "Jordan Learner" },
            rating: 4,
            comment: "Standalone coaching review.",
            createdAt: "2026-12-10T00:00:00.000Z",
          },
        ],
      },
      () => renderWithAuth(feedbackReadOnlyRole, <MentorDashboard />)
    );
    assert.ok(standaloneFeedbackHtml.includes("Submitted Mentor Feedback"));
    assert.ok(standaloneFeedbackHtml.includes("Standalone coaching review."));
    assert.equal(standaloneFeedbackHtml.includes("Student Roster"), false);
    assert.equal(standaloneFeedbackHtml.includes("Add Coaching Feedback"), false);
  });

  it("AdminDashboard restricts tabs and write controls to granted permissions only", () => {
    const targetUserRow = {
      id: "u-target-1",
      name: "Target Student",
      email: "target@example.com",
      role: "student",
      isActive: true,
      isEmailVerified: true,
    };

    // 1. Users tab: full admin vs read-only admin:users:read
    const fullAdminUsersHtml = withStateOverrides(
      { 1: [targetUserRow], 2: 1 },
      () => renderWithAuth(adminUser, <AdminDashboard />)
    );
    assert.ok(fullAdminUsersHtml.includes("Users"));
    assert.ok(fullAdminUsersHtml.includes("Roles &amp; Permissions"));
    assert.ok(fullAdminUsersHtml.includes("Activity Monitor"));
    assert.ok(fullAdminUsersHtml.includes("System Settings"));
    assert.ok(fullAdminUsersHtml.includes("Assign role for Target Student"));
    assert.ok(fullAdminUsersHtml.includes("Disable"));

    const readOnlyUsersRole: StoredUser = {
      id: "u-ro-users",
      name: "User Auditor",
      email: "ua@example.com",
      role: "user_auditor",
      permissions: [PERMISSIONS.ADMIN_USERS_READ],
    };
    const readOnlyUsersHtml = withStateOverrides(
      { 1: [targetUserRow], 2: 1 },
      () => renderWithAuth(readOnlyUsersRole, <AdminDashboard />)
    );
    assert.ok(readOnlyUsersHtml.includes("Target Student"));
    assert.equal(readOnlyUsersHtml.includes("Roles &amp; Permissions"), false);
    assert.equal(readOnlyUsersHtml.includes("Activity Monitor"), false);
    assert.equal(readOnlyUsersHtml.includes("System Settings"), false);
    assert.equal(
      readOnlyUsersHtml.includes("Assign role for Target Student"),
      false
    );
    assert.equal(readOnlyUsersHtml.includes(">Disable<"), false);

    // 2. Roles tab: full admin vs read-only admin:roles:read
    const sampleRole = {
      _id: "role-1",
      name: "custom_viewer",
      displayName: "Custom Viewer",
      description: "Read-only custom role",
      permissions: [PERMISSIONS.ADMIN_USERS_READ],
      isSystem: false,
      userCount: 0,
    };
    const samplePerm = {
      key: PERMISSIONS.ADMIN_USERS_READ,
      group: "admin",
      label: "Read Users",
    };

    const fullAdminRolesHtml = withStateOverrides(
      { 0: "roles", 11: [sampleRole], 12: [samplePerm] },
      () => renderWithAuth(adminUser, <AdminDashboard />)
    );
    assert.ok(fullAdminRolesHtml.includes("Configured Roles (1)"));
    assert.ok(fullAdminRolesHtml.includes("Create Custom Role"));
    assert.ok(fullAdminRolesHtml.includes("Register Custom Permission"));
    assert.ok(fullAdminRolesHtml.includes("Add Permission"));

    const readOnlyRolesUser: StoredUser = {
      id: "u-ro-roles",
      name: "Role Auditor",
      email: "ra@example.com",
      role: "role_auditor",
      permissions: [PERMISSIONS.ADMIN_ROLES_READ],
    };
    const readOnlyRolesHtml = withStateOverrides(
      { 0: "roles", 11: [sampleRole], 12: [samplePerm] },
      () => renderWithAuth(readOnlyRolesUser, <AdminDashboard />)
    );
    assert.ok(readOnlyRolesHtml.includes("Configured Roles (1)"));
    assert.ok(readOnlyRolesHtml.includes("Custom Viewer"));
    assert.equal(readOnlyRolesHtml.includes("Create Custom Role"), false);
    assert.equal(readOnlyRolesHtml.includes("Register Custom Permission"), false);
    assert.equal(readOnlyRolesHtml.includes("Add Permission"), false);

    // 3. Settings tab: full admin vs read-only admin:settings:read
    const sampleSettings = {
      platformName: "AI Interview Assistant",
      maintenanceMode: false,
      registrationEnabled: true,
      requireEmailVerification: true,
      defaultUserRole: "student",
      maxInterviewQuestions: 5,
      allowCustomRoles: true,
      auditRetentionDays: 90,
    };

    const fullAdminSettingsHtml = withStateOverrides(
      { 0: "settings", 36: sampleSettings },
      () => renderWithAuth(adminUser, <AdminDashboard />)
    );
    assert.ok(fullAdminSettingsHtml.includes("Platform System Settings"));
    assert.ok(fullAdminSettingsHtml.includes("Save Settings"));

    const readOnlySettingsUser: StoredUser = {
      id: "u-ro-settings",
      name: "Settings Auditor",
      email: "sa@example.com",
      role: "settings_auditor",
      permissions: [PERMISSIONS.ADMIN_SETTINGS_READ],
    };
    const readOnlySettingsHtml = withStateOverrides(
      { 0: "settings", 36: sampleSettings },
      () => renderWithAuth(readOnlySettingsUser, <AdminDashboard />)
    );
    assert.ok(readOnlySettingsHtml.includes("Platform System Settings"));
    assert.equal(readOnlySettingsHtml.includes("Save Settings"), false);
  });

  it("ReadinessPanel exposes evaluation & skill mutation controls only when readiness:write is granted", () => {
    const sampleProfile = {
      candidateTrack: "fresher",
      skillAssessments: [{ skill: "React", rating: 4 }],
      snapshots: [
        {
          _id: "snap-1",
          overallScore: 78,
          category: "Placement Ready",
          candidateTrack: "fresher",
          breakdown: {
            interviewScore: 80,
            resumeScore: 75,
            skillScore: 79,
          },
          weakTechnicalAreas: ["Distributed caching"],
          communicationGaps: ["Concise trade-off framing"],
          missingIndustrySkills: ["Kubernetes"],
          roadmap: {
            technologies: ["Redis"],
            projects: ["Rate Limiter"],
            certifications: ["AWS CCP"],
            interviewTopics: ["System Design"],
          },
          interviewsCount: 3,
          createdAt: "2026-12-10T00:00:00.000Z",
        },
      ],
    };

    const stateOverrides = {
      0: sampleProfile,
      1: "fresher",
      2: sampleProfile.skillAssessments,
      5: false,
    };

    const writerHtml = withStateOverrides(stateOverrides, () =>
      renderWithAuth(studentUser, <ReadinessPanel />)
    );
    assert.ok(writerHtml.includes("AI Placement Readiness Engine"));
    assert.ok(writerHtml.includes("Re-Evaluate Readiness"));
    assert.ok(writerHtml.includes("+ Add Skill"));
    assert.ok(writerHtml.includes('aria-label="Remove React"'));
    assert.ok(writerHtml.includes("78%"));

    const readOnlyReportsUser: StoredUser = {
      id: "u-reports-only",
      name: "Reports Viewer",
      email: "reports@example.com",
      role: "reports_viewer",
      permissions: [PERMISSIONS.REPORTS_READ],
    };
    const readerHtml = withStateOverrides(stateOverrides, () =>
      renderWithAuth(readOnlyReportsUser, <ReadinessPanel />)
    );
    assert.ok(readerHtml.includes("AI Placement Readiness Engine"));
    assert.ok(readerHtml.includes("78%"));
    assert.ok(readerHtml.includes("Placement Ready"));
    assert.equal(readerHtml.includes("Re-Evaluate Readiness"), false);
    assert.equal(readerHtml.includes("Evaluate Placement Readiness"), false);
    assert.equal(readerHtml.includes("+ Add Skill"), false);
    assert.equal(readerHtml.includes('aria-label="Remove React"'), false);
  });

  it("DashboardContent enforces partial-permission custom role gating for interviews:read-only vs reports:read-only", () => {
    const interviewsOnlyUser: StoredUser = {
      id: "u-int-only",
      name: "Interview Viewer",
      email: "iv@example.com",
      role: "interview_viewer",
      permissions: [PERMISSIONS.INTERVIEWS_READ],
    };

    const interviewsOnlyLoadedHtml = withStateOverrides(
      {
        0: [
          {
            id: "int-1",
            topic: "System Design",
            score: 88,
            duration: 20,
            date: "2026-12-10T00:00:00.000Z",
          },
        ],
        1: false,
      },
      () => renderWithAuth(interviewsOnlyUser, <DashboardPage />)
    );
    assert.ok(interviewsOnlyLoadedHtml.includes("Interview History"));
    assert.ok(interviewsOnlyLoadedHtml.includes("Total Sessions"));
    assert.ok(interviewsOnlyLoadedHtml.includes("Average Score"));
    assert.ok(interviewsOnlyLoadedHtml.includes("System Design"));
    assert.ok(interviewsOnlyLoadedHtml.includes("88%"));
    assert.equal(interviewsOnlyLoadedHtml.includes("Placement Readiness"), false);
    assert.equal(interviewsOnlyLoadedHtml.includes("Resume Analysis"), false);
    assert.equal(interviewsOnlyLoadedHtml.includes("New Interview"), false);
    assert.equal(interviewsOnlyLoadedHtml.includes("Start Interview"), false);
    assert.equal(interviewsOnlyLoadedHtml.includes(">Retake<"), false);

    // Also verify empty state omits Start Interview & Analyse Resume buttons
    const interviewsOnlyEmptyHtml = withStateOverrides({ 1: false }, () =>
      renderWithAuth(interviewsOnlyUser, <DashboardPage />)
    );
    assert.ok(interviewsOnlyEmptyHtml.includes("No sessions yet"));
    assert.equal(interviewsOnlyEmptyHtml.includes("Start Interview"), false);
    assert.equal(interviewsOnlyEmptyHtml.includes("Analyse Resume"), false);

    const reportsOnlyUser: StoredUser = {
      id: "u-rep-only",
      name: "Reports Viewer",
      email: "rv@example.com",
      role: "reports_viewer",
      permissions: [PERMISSIONS.REPORTS_READ],
    };

    // DashboardContent uses 11 useState hooks (0..10), then ReadinessPanel uses hooks 11..18 (loading is 16)
    const reportsOnlyHtml = withStateOverrides(
      {
        11: {
          candidateTrack: "fresher",
          skillAssessments: [{ skill: "TypeScript", rating: 4 }],
          snapshots: [],
        },
        12: "fresher",
        13: [{ skill: "TypeScript", rating: 4 }],
        16: false,
      },
      () => renderWithAuth(reportsOnlyUser, <DashboardPage />)
    );
    assert.ok(reportsOnlyHtml.includes("Placement Readiness"));
    assert.ok(reportsOnlyHtml.includes("AI Placement Readiness Engine"));
    assert.equal(reportsOnlyHtml.includes("Interview History"), false);
    assert.equal(reportsOnlyHtml.includes("Total Sessions"), false);
    assert.equal(reportsOnlyHtml.includes("Average Score"), false);
    assert.equal(reportsOnlyHtml.includes("Resume Analysis"), false);
    assert.equal(reportsOnlyHtml.includes("New Interview"), false);
    assert.equal(reportsOnlyHtml.includes("Start Interview"), false);
  });
});
