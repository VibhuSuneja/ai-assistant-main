"use client";

import InterviewContent from "@/components/InterviewContent";
import { ProtectedRoute } from "@/components/rbac/ProtectedRoute";
import { PERMISSIONS } from "@/lib/rbac";
import React, { Suspense } from "react";

export default function InterviewPage() {
  return (
    <ProtectedRoute requiredPermissions={[PERMISSIONS.INTERVIEWS_WRITE]}>
      <Suspense
        fallback={
          <div className="min-h-[calc(100vh-4rem)] flex items-center justify-center text-sm text-muted-foreground">
            Loading interview session…
          </div>
        }
      >
        <InterviewContent />
      </Suspense>
    </ProtectedRoute>
  );
}
