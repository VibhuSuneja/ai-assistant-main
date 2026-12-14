"use client";

import { useContext, type ReactNode } from "react";
import { AuthContext } from "@/context/Authcontext";
import type { StoredUser } from "@/lib/auth";
import {
  hasAllPermissions,
  hasAnyPermission,
  hasPermission,
} from "@/lib/rbac";

interface PermissionGateProps {
  permission?: string;
  anyOf?: string[];
  allOf?: string[];
  fallback?: ReactNode;
  userOverride?: StoredUser | null;
  children: ReactNode;
}

export function PermissionGate({
  permission,
  anyOf,
  allOf,
  fallback = null,
  userOverride,
  children,
}: PermissionGateProps) {
  const authCtx = useContext(AuthContext);
  const subject =
    userOverride !== undefined ? userOverride : (authCtx?.user ?? null);

  let allowed = !!subject;
  if (allowed && permission) {
    allowed = hasPermission(subject, permission);
  }
  if (allowed && anyOf) {
    allowed = hasAnyPermission(subject, anyOf);
  }
  if (allowed && allOf) {
    allowed = hasAllPermissions(subject, allOf);
  }

  return <>{allowed ? children : fallback}</>;
}
