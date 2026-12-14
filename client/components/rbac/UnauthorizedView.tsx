"use client";

import Link from "next/link";
import { useContext } from "react";
import { ShieldAlert, ArrowLeft, Home } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { AuthContext } from "@/context/Authcontext";
import type { StoredUser } from "@/lib/auth";
import { getDefaultLandingRoute } from "@/lib/rbac";

interface UnauthorizedViewProps {
  user?: StoredUser | null;
  title?: string;
  message?: string;
}

export function UnauthorizedView({
  user: userProp,
  title = "403 — Access Denied",
  message = "You do not have permission to view this page or perform this action. Contact an administrator if you believe this is an error.",
}: UnauthorizedViewProps) {
  const authCtx = useContext(AuthContext);
  const activeUser = userProp !== undefined ? userProp : (authCtx?.user ?? null);

  const roleLabel =
    activeUser?.roleDisplayName || activeUser?.role || "Unassigned";
  const landingRoute = activeUser ? getDefaultLandingRoute(activeUser) : "/login";
  const landingLabel =
    landingRoute === "/admin"
      ? "Back to Admin Console"
      : landingRoute === "/mentor"
        ? "Back to Mentor Hub"
        : landingRoute === "/dashboard"
          ? "Back to Dashboard"
          : landingRoute === "/security"
            ? "Go to Security Center"
            : "Go to Login";

  return (
    <div className="min-h-[calc(100vh-4rem)] bg-background flex items-center justify-center px-4 py-10">
      <Card className="w-full max-w-lg p-6 sm:p-8 border border-destructive/30 shadow-lg text-center space-y-6">
        <div className="mx-auto w-14 h-14 rounded-2xl bg-destructive/10 border border-destructive/20 flex items-center justify-center">
          <ShieldAlert className="w-7 h-7 text-destructive" />
        </div>

        <div className="space-y-2">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-muted border border-border/60 text-xs font-medium text-muted-foreground">
            <span>Current Role:</span>
            <span className="font-semibold text-foreground capitalize">
              {roleLabel}
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-black text-foreground tracking-tight">
            {title}
          </h1>
          <p className="text-sm text-muted-foreground leading-relaxed">
            {message}
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3 pt-2">
          <Link href={landingRoute} className="w-full sm:w-auto">
            <Button className="w-full sm:w-auto rounded-full bg-gradient-to-r from-primary to-accent text-white font-semibold px-6">
              <ArrowLeft className="w-4 h-4 mr-2" />
              {landingLabel}
            </Button>
          </Link>
          <Link href="/" className="w-full sm:w-auto">
            <Button
              variant="outline"
              className="w-full sm:w-auto rounded-full px-6"
            >
              <Home className="w-4 h-4 mr-2" />
              Home
            </Button>
          </Link>
        </div>
      </Card>
    </div>
  );
}
