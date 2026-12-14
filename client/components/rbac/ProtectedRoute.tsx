"use client";

import { useEffect, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/hooks/useAuth";
import { hasAllPermissions, hasAnyPermission } from "@/lib/rbac";
import { UnauthorizedView } from "@/components/rbac/UnauthorizedView";

interface ProtectedRouteProps {
  requiredPermissions?: string[];
  anyOfPermissions?: string[];
  children: ReactNode;
}

export function ProtectedRoute({
  requiredPermissions,
  anyOfPermissions,
  children,
}: ProtectedRouteProps) {
  const router = useRouter();
  const { user, isLoggedIn, isLoading } = useAuth();

  useEffect(() => {
    if (!isLoading && !isLoggedIn) {
      router.push("/login");
    }
  }, [isLoading, isLoggedIn, router]);

  if (isLoading) {
    return (
      <div className="min-h-[calc(100vh-4rem)] bg-background flex items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <div className="w-10 h-10 rounded-full border-4 border-primary border-t-transparent animate-spin" />
          <p className="text-sm text-muted-foreground">Verifying access…</p>
        </div>
      </div>
    );
  }

  if (!isLoggedIn || !user) {
    return null;
  }

  const meetsRequired =
    !requiredPermissions || hasAllPermissions(user, requiredPermissions);
  const meetsAnyOf =
    !anyOfPermissions || hasAnyPermission(user, anyOfPermissions);

  if (!meetsRequired || !meetsAnyOf) {
    return <UnauthorizedView user={user} />;
  }

  return <>{children}</>;
}
