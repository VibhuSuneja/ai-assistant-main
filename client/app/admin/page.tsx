"use client";

import { AdminDashboard } from "@/components/admin/AdminDashboard";
import { ProtectedRoute } from "@/components/rbac/ProtectedRoute";
import { PERMISSIONS } from "@/lib/rbac";

export default function AdminPage() {
  return (
    <ProtectedRoute
      anyOfPermissions={[
        PERMISSIONS.ADMIN_USERS_READ,
        PERMISSIONS.ADMIN_ROLES_READ,
        PERMISSIONS.ADMIN_ACTIVITY_READ,
        PERMISSIONS.ADMIN_SETTINGS_READ,
      ]}
    >
      <AdminDashboard />
    </ProtectedRoute>
  );
}
