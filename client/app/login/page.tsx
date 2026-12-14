"use client";

import axios from "axios";
import axiosInstance from "@/lib/axios";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/hooks/useAuth";
import {
  AlertTriangle,
  Eye,
  EyeOff,
  Lock,
  MailCheck,
  ShieldCheck,
} from "lucide-react";
import Link from "next/link";
import React, { useState } from "react";

interface ApiErrorPayload {
  code?: string;
  message?: string;
  attemptsRemaining?: number;
  lockedUntil?: string;
  retryAfterSeconds?: number;
}

export default function LoginPage() {
  const [formData, setFormData] = useState({
    email: "",
    password: "",
  });
  const { login, isLoading } = useAuth();
  const [showPassword, setShowPassword] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [lockedUntil, setLockedUntil] = useState<string | null>(null);
  const [retryAfterSeconds, setRetryAfterSeconds] = useState<number | null>(
    null
  );
  const [attemptsRemaining, setAttemptsRemaining] = useState<number | null>(
    null
  );

  const [resending, setResending] = useState(false);
  const [resendMessage, setResendMessage] = useState("");
  const [resendError, setResendError] = useState("");

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg("");
    setErrorCode(null);
    setLockedUntil(null);
    setRetryAfterSeconds(null);
    setAttemptsRemaining(null);
    setResendMessage("");
    setResendError("");

    try {
      await login(formData.email.trim(), formData.password);
    } catch (err: unknown) {
      if (axios.isAxiosError<ApiErrorPayload>(err)) {
        const data = err.response?.data;
        const code = data?.code || null;
        setErrorCode(code);
        setLockedUntil(data?.lockedUntil || null);
        setRetryAfterSeconds(
          typeof data?.retryAfterSeconds === "number"
            ? data.retryAfterSeconds
            : null
        );
        setAttemptsRemaining(
          typeof data?.attemptsRemaining === "number"
            ? data.attemptsRemaining
            : null
        );
        setErrorMsg(
          data?.message || "Invalid email or password. Please try again."
        );
      } else {
        setErrorMsg("Unable to sign in right now. Please try again.");
      }
    }
  };

  const handleResendVerification = async () => {
    if (!formData.email.trim()) {
      setResendError("Enter your email address above first.");
      return;
    }
    setResending(true);
    setResendMessage("");
    setResendError("");
    try {
      const { data } = await axiosInstance.post<{ message?: string }>(
        "/api/auth/resend-verification",
        { email: formData.email.trim() }
      );
      setResendMessage(
        data?.message ||
          "If an unverified account exists, a new verification email has been sent."
      );
    } catch (err: unknown) {
      if (axios.isAxiosError<ApiErrorPayload>(err)) {
        setResendError(
          err.response?.data?.message ||
            "Could not resend verification email. Please try again later."
        );
      } else {
        setResendError("Could not resend verification email.");
      }
    } finally {
      setResending(false);
    }
  };

  const formattedLockoutTime = lockedUntil
    ? new Date(lockedUntil).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      })
    : null;

  return (
    <div className="min-h-[calc(100vh-4rem)] flex items-center justify-center bg-gradient-to-br from-background to-secondary px-4 py-8">
      <div className="w-full max-w-md min-w-0">
        {/* Logo */}
        <div className="flex justify-center mb-6 sm:mb-8">
          <div className="w-12 h-12 bg-gradient-to-br from-primary to-accent rounded-xl flex items-center justify-center shadow-md">
            <span className="text-white font-bold text-lg">AI</span>
          </div>
        </div>

        <Card className="p-6 sm:p-8 border border-border/50 shadow-lg">
          <div className="mb-6 sm:mb-8">
            <h1 className="text-2xl sm:text-3xl font-bold text-foreground mb-2 text-center">
              Welcome Back
            </h1>
            <p className="text-center text-sm text-muted-foreground">
              Sign in to continue your interview practice
            </p>
          </div>

          {errorMsg && (
            <div
              role="alert"
              className={`mb-6 p-4 rounded-xl text-sm border space-y-2.5 ${
                errorCode === "EMAIL_NOT_VERIFIED"
                  ? "bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30"
                  : "bg-destructive/10 text-destructive border-destructive/20"
              }`}
            >
              <div className="flex items-start gap-2.5">
                {errorCode === "ACCOUNT_LOCKED" ? (
                  <Lock className="w-4 h-4 mt-0.5 flex-shrink-0" />
                ) : errorCode === "EMAIL_NOT_VERIFIED" ? (
                  <MailCheck className="w-4 h-4 mt-0.5 flex-shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 mt-0.5 flex-shrink-0" />
                )}
                <div className="min-w-0 space-y-1">
                  <p className="font-medium break-words">{errorMsg}</p>

                  {errorCode === "INVALID_CREDENTIALS" &&
                    attemptsRemaining !== null && (
                      <p className="text-xs opacity-90">
                        {attemptsRemaining} attempt
                        {attemptsRemaining === 1 ? "" : "s"} remaining before
                        temporary account lockout.
                      </p>
                    )}

                  {errorCode === "ACCOUNT_LOCKED" && (
                    <p className="text-xs opacity-90">
                      {formattedLockoutTime
                        ? `Locked until ${formattedLockoutTime}. `
                        : ""}
                      {retryAfterSeconds !== null
                        ? `Try again in about ${Math.max(1, Math.ceil(retryAfterSeconds / 60))} minute(s), or reset your password.`
                        : "Wait for the lockout period to expire or reset your password."}
                    </p>
                  )}

                  {errorCode === "RATE_LIMITED" &&
                    retryAfterSeconds !== null && (
                      <p className="text-xs opacity-90">
                        Please wait {retryAfterSeconds} second(s) before trying
                        again.
                      </p>
                    )}
                </div>
              </div>

              {errorCode === "EMAIL_NOT_VERIFIED" && (
                <div className="pt-1 flex flex-col sm:flex-row gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={resending}
                    onClick={handleResendVerification}
                    className="h-9 rounded-lg border-amber-500/40 bg-background/60 hover:bg-amber-500/15 text-xs font-semibold"
                  >
                    {resending ? "Sending..." : "Resend Verification Email"}
                  </Button>
                  <Link
                    href={`/verify-email${
                      formData.email.trim()
                        ? `?email=${encodeURIComponent(formData.email.trim())}`
                        : ""
                    }`}
                    className="inline-flex items-center justify-center h-9 px-3 rounded-lg text-xs font-semibold underline hover:opacity-80"
                  >
                    Enter token manually
                  </Link>
                </div>
              )}
            </div>
          )}

          {resendMessage && (
            <div className="mb-6 p-3.5 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 rounded-xl text-xs border border-emerald-500/25">
              {resendMessage}
            </div>
          )}

          {resendError && (
            <div className="mb-6 p-3.5 bg-destructive/10 text-destructive rounded-xl text-xs border border-destructive/20">
              {resendError}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <label
                htmlFor="email"
                className="block text-sm font-semibold mb-2 text-foreground"
              >
                Email Address
              </label>
              <Input
                type="email"
                id="email"
                name="email"
                autoComplete="email"
                value={formData.email}
                onChange={handleChange}
                placeholder="you@example.com"
                required
                className="h-10 rounded-lg"
              />
            </div>

            <div>
              <div className="flex items-center justify-between gap-2 mb-2">
                <label
                  htmlFor="password"
                  className="block text-sm font-semibold text-foreground"
                >
                  Password
                </label>
                <Link
                  href="/forgot-password"
                  className="text-xs font-medium text-primary hover:underline"
                >
                  Forgot password?
                </Link>
              </div>
              <div className="relative">
                <Input
                  type={showPassword ? "text" : "password"}
                  id="password"
                  name="password"
                  autoComplete="current-password"
                  value={formData.password}
                  onChange={handleChange}
                  placeholder="••••••••••"
                  required
                  className="h-10 rounded-lg pr-10"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center rounded-md text-muted-foreground hover:text-foreground"
                >
                  {showPassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            <Button
              type="submit"
              disabled={isLoading}
              className="w-full h-11 bg-gradient-to-r from-primary to-accent hover:opacity-90 text-white font-semibold rounded-full mt-2"
            >
              {isLoading ? "Signing In..." : "Sign In"}
            </Button>
          </form>

          <div className="mt-6 text-center text-sm">
            <span className="text-muted-foreground">
              Don&apos;t have an account?{" "}
            </span>
            <Link
              href="/register"
              className="text-primary font-semibold hover:underline"
            >
              Create one
            </Link>
          </div>

          <div className="mt-6 rounded-lg border border-border/70 bg-muted/40 p-3.5 text-xs text-muted-foreground space-y-2.5">
            <p className="font-semibold text-foreground">
              Demo Credentials (click to autofill)
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-auto py-2 px-3 flex flex-col items-start text-left"
                onClick={() =>
                  setFormData({
                    email: "student1@demo.com",
                    password: "DemoPassword123!",
                  })
                }
              >
                <span className="font-semibold text-foreground">
                  Fill Student
                </span>
                <span className="font-mono text-[11px] text-muted-foreground break-all">
                  student1@demo.com
                </span>
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-auto py-2 px-3 flex flex-col items-start text-left"
                onClick={() =>
                  setFormData({
                    email: "mentor1@demo.com",
                    password: "DemoPassword123!",
                  })
                }
              >
                <span className="font-semibold text-foreground">
                  Fill Mentor
                </span>
                <span className="font-mono text-[11px] text-muted-foreground break-all">
                  mentor1@demo.com
                </span>
              </Button>
            </div>
          </div>
        </Card>

        <p className="flex items-center justify-center gap-1.5 text-center text-xs text-muted-foreground mt-6">
          <ShieldCheck className="w-3.5 h-3.5 text-primary" />
          Protected by single-device session &amp; lockout security
        </p>
      </div>
    </div>
  );
}
