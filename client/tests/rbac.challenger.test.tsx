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
import { MentorDashboard } from "@/components/mentor/MentorDashboard";

interface StateTracker {
  count: number;
  overrides: Record<number, unknown>;
}

const globalWithTestState = globalThis as typeof globalThis & {
  __RBAC_TEST_STATE_OVERRIDES__?: StateTracker | null;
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

function renderWithAuth(
  user: StoredUser | null,
  element: ReactNode,
  overrides: Partial<AuthContextValue> = {}
): string {
  const value: AuthContextValue = {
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
  return renderToStaticMarkup(
    <AuthContext.Provider value={value}>{element}</AuthContext.Provider>
  );
}

describe("Client RBAC Challenger Regression Tests", () => {
  it("ProtectedRoute never mounts or invokes unauthorized child components", () => {
    let childInvocationCount = 0;
    function SpyChild() {
      childInvocationCount += 1;
      return <div>RESTRICTED_CHILD_CONTENT</div>;
    }

    const deniedUsers: Array<StoredUser | null> = [
      null,
      {
        id: "u1",
        name: "Revoked Admin",
        email: "revoked@example.com",
        role: "admin",
        permissions: [],
      },
      {
        id: "u2",
        name: "Unknown Role",
        email: "unk@example.com",
        role: "unknown_custom",
        permissions: undefined,
      },
      {
        id: "u3",
        name: "Student",
        email: "stu@example.com",
        role: "student",
        permissions: [...BUILT_IN_ROLE_PERMISSIONS.student],
      },
    ];

    for (const subject of deniedUsers) {
      childInvocationCount = 0;
      const html = renderWithAuth(
        subject,
        <ProtectedRoute anyOfPermissions={[PERMISSIONS.ADMIN_USERS_READ]}>
          <SpyChild />
        </ProtectedRoute>
      );
      assert.equal(childInvocationCount, 0);
      assert.equal(html.includes("RESTRICTED_CHILD_CONTENT"), false);
    }
  });

  it("MentorDashboard renders real backend /api/mentor/students and /performance payload shapes without undefined%", () => {
    const mentorUser: StoredUser = {
      id: "m-1",
      name: "Bob Mentor",
      email: "bob@example.com",
      role: "mentor",
      permissions: [
        ...BUILT_IN_ROLE_PERMISSIONS.student,
        ...BUILT_IN_ROLE_PERMISSIONS.mentor,
      ],
    };

    // Exact response shapes returned by server/src/controllers/mentorcontroller.js
    const apiStudentItem = {
      _id: "stu-1",
      id: "stu-1",
      name: "Jordan Learner",
      email: "jordan@example.com",
      role: "student",
      isActive: true,
      isEmailVerified: true,
      createdAt: "2026-12-10T00:00:00.000Z",
      stats: {
        completedInterviews: 3,
        averageInterviewScore: 84,
        lastInterviewAt: "2026-12-12T00:00:00.000Z",
        readinessScore: 76,
        readinessCategory: "High Potential Candidate",
        candidateTrack: "fresher",
        feedbackCount: 2,
        latestFeedbackAt: "2026-12-12T00:00:00.000Z",
      },
    };

    const apiPerformanceResponse = {
      student: {
        id: "stu-1",
        name: "Jordan Learner",
        email: "jordan@example.com",
        role: "student",
        isActive: true,
      },
      summary: {
        completedInterviews: 3,
        averageInterviewScore: 84,
        latestReadinessScore: 76,
        latestReadinessCategory: "High Potential Candidate",
        arenaPoints: 120,
        arenaRank: "Silver",
        feedbackCount: 2,
      },
      interviews: [],
      readinessProfile: null,
      arenaProfile: null,
      feedback: [],
    };

    const html = withStateOverrides(
      {
        3: 1,
        4: [apiStudentItem],
        7: "stu-1",
        8: apiPerformanceResponse,
      },
      () => renderWithAuth(mentorUser, <MentorDashboard />)
    );

    assert.equal(
      html.includes("undefined%"),
      false,
      "MentorDashboard rendered literal 'undefined%' when given the backend API response shape"
    );
    assert.ok(html.includes("84%"), "Expected average interview score 84% to render");
    assert.ok(html.includes("76%"), "Expected readiness score 76% to render");
  });
});
