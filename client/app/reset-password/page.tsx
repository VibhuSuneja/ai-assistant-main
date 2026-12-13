"use client";

import axios from "axios";
import axiosInstance from "@/lib/axios";
import { PasswordStrengthMeter } from "@/components/PasswordStrengthMeter";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { validatePasswordStrength } from "@/lib/passwordPolicy";
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  ShieldCheck,
} from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import React, { Suspense, useEffect, useState } from "react";

interface ResetErrorPayload {
  code?: string;
  message?: string;
  errors?: string[];
}

function ResetPasswordContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryToken = searchParams.get("token") || "";

  const [token, setToken] = useState(queryToken);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [successMsg, setSuccessMsg] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [errorDetails, setErrorDetails] = useState<string[]>([]);

  useEffect(() => {
    if (!successMsg) return;
    const timer = setTimeout(() => {
      router.push("/login");
    }, 2000);
    return () => clearTimeout(timer);
  }, [successMsg, router]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg("");
    setErrorDetails([]);

    const cleanToken = token.trim();
    if (!cleanToken) {
      setErrorMsg("A valid password reset token is required.");
      return;
    }

    const policyCheck = validatePasswordStrength(newPassword);
    if (!policyCheck.valid) {
      setErrorMsg("Please meet all password strength requirements.");
      setErrorDetails(policyCheck.errors);
      return;
    }

    if (newPassword !== confirmPassword) {
      setErrorMsg("Passwords do not match.");
      return;
    }

    setSubmitting(true);
    try {
      const { data } = await axiosInstance.post<{ message?: string }>(
        "/api/auth/reset-password",
        { token: cleanToken, newPassword }
      );
      setSuccessMsg(
        data?.message || "Password reset successfully. Redirecting to sign in..."
      );
    } catch (err: unknown) {
      if (axios.isAxiosError<ResetErrorPayload>(err)) {
        const data = err.response?.data;
        setErrorMsg(
          data?.message || "Password reset link is invalid or has expired."
        );
        if (Array.isArray(data?.errors)) {
          setErrorDetails(data.errors);
        }
      } else {
        setErrorMsg("Unable to reset password right now. Please try again.");
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-[calc(100vh-4rem)] flex items-center justify-center bg-gradient-to-br from-background to-secondary px-4 py-8">
      <div className="w-full max-w-md min-w-0">
        <div className="flex justify-center mb-6 sm:mb-8">
          <div className="w-12 h-12 bg-gradient-to-br from-primary to-accent rounded-xl flex items-center justify-center shadow-md">
            <KeyRound className="w-6 h-6 text-white" />
          </div>
        </div>

        <Card className="p-6 sm:p-8 border border-border/50 shadow-lg space-y-6">
          <div className="text-center space-y-2">
            <h1 className="text-2xl sm:text-3xl font-bold text-foreground">
              Set New Password
            </h1>
            <p className="text-sm text-muted-foreground">
              Choose a strong password you haven&apos;t used recently.
            </p>
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="p-4 bg-destructive/10 text-destructive rounded-xl text-sm border border-destructive/20 space-y-1.5"
            >
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 mt-0.5 flex-shrink-0" />
                <p className="font-medium break-words">{errorMsg}</p>
              </div>
              {errorDetails.length > 0 && (
                <ul className="list-disc pl-6 text-xs space-y-0.5">
                  {errorDetails.map((detail) => (
                    <li key={detail} className="break-words">
                      {detail}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {successMsg ? (
            <div className="p-5 rounded-xl bg-emerald-500/10 border border-emerald-500/25 space-y-4 text-center">
              <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto" />
              <div className="space-y-1">
                <p className="text-base font-bold text-emerald-700 dark:text-emerald-300">
                  Password Reset Complete
                </p>
                <p className="text-xs text-muted-foreground break-words">
                  {successMsg}
                </p>
              </div>
              <Link href="/login" className="block">
                <Button className="w-full h-11 rounded-full bg-gradient-to-r from-primary to-accent text-white font-semibold">
                  Sign In Now →
                </Button>
              </Link>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-5">
              {!queryToken ? (
                <div>
                  <label
                    htmlFor="reset-token"
                    className="block text-sm font-semibold mb-2 text-foreground"
                  >
                    Reset Token
                  </label>
                  <Input
                    id="reset-token"
                    type="text"
                    value={token}
                    onChange={(e) => setToken(e.target.value)}
                    placeholder="Paste your reset token"
                    required
                    className="h-10 rounded-lg font-mono text-xs"
                  />
                </div>
              ) : (
                <div className="px-3 py-2 rounded-lg bg-primary/10 border border-primary/20 text-xs text-primary font-medium flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 flex-shrink-0" />
                  <span>Reset token detected from link</span>
                </div>
              )}

              <div className="space-y-3">
                <label
                  htmlFor="new-password"
                  className="block text-sm font-semibold text-foreground"
                >
                  New Password
                </label>
                <div className="relative">
                  <Input
                    id="new-password"
                    type={showNew ? "text" : "password"}
                    autoComplete="new-password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Create a strong new password"
                    required
                    className="h-10 rounded-lg pr-10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNew((prev) => !prev)}
                    aria-label={showNew ? "Hide password" : "Show password"}
                    className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center rounded-md text-muted-foreground hover:text-foreground"
                  >
                    {showNew ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>

                <PasswordStrengthMeter password={newPassword} />
              </div>

              <div>
                <label
                  htmlFor="confirm-password"
                  className="block text-sm font-semibold mb-2 text-foreground"
                >
                  Confirm New Password
                </label>
                <div className="relative">
                  <Input
                    id="confirm-password"
                    type={showConfirm ? "text" : "password"}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter your new password"
                    required
                    className="h-10 rounded-lg pr-10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirm((prev) => !prev)}
                    aria-label={
                      showConfirm ? "Hide confirm password" : "Show confirm password"
                    }
                    className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center rounded-md text-muted-foreground hover:text-foreground"
                  >
                    {showConfirm ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
                {confirmPassword && confirmPassword !== newPassword && (
                  <p className="text-xs text-destructive mt-1.5">
                    Passwords do not match.
                  </p>
                )}
              </div>

              <Button
                type="submit"
                disabled={submitting}
                className="w-full h-11 bg-gradient-to-r from-primary to-accent hover:opacity-90 text-white font-semibold rounded-full"
              >
                {submitting ? "Updating Password..." : "Reset Password"}
              </Button>
            </form>
          )}

          <div className="text-center text-sm">
            <Link
              href="/forgot-password"
              className="text-primary font-semibold hover:underline"
            >
              Request a new reset link
            </Link>
          </div>
        </Card>

        <p className="flex items-center justify-center gap-1.5 text-center text-xs text-muted-foreground mt-6">
          <ShieldCheck className="w-3.5 h-3.5 text-primary" />
          All active sessions are revoked after password reset
        </p>
      </div>
    </div>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-[calc(100vh-4rem)] flex items-center justify-center bg-background">
          <Loader2 className="w-8 h-8 text-primary animate-spin" />
        </div>
      }
    >
      <ResetPasswordContent />
    </Suspense>
  );
}
