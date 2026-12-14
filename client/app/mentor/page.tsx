"use client";

import { MentorDashboard } from "@/components/mentor/MentorDashboard";
import { ProtectedRoute } from "@/components/rbac/ProtectedRoute";
import { PERMISSIONS } from "@/lib/rbac";

export default function MentorPage() {
  return (
    <ProtectedRoute
      anyOfPermissions={[
        PERMISSIONS.MENTOR_STUDENTS_READ,
        PERMISSIONS.MENTOR_FEEDBACK_READ,
      ]}
    >
      <MentorDashboard />
    </ProtectedRoute>
  );
}
