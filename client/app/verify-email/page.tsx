"use client";

import axios from "axios";
import axiosInstance from "@/lib/axios";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  MailCheck,
  ShieldCheck,
} from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import React, { Suspense, useCallback, useEffect, useRef, useState } from "react";

interface ApiMessagePayload {
  message?: string;
  verified?: boolean;
}

function VerifyEmailContent() {
  const searchParams = useSearchParams();
  const queryToken = searchParams.get("token") || "";
  const queryEmail = searchParams.get("email") || "";

  const [manualToken, setManualToken] = useState(queryToken);
  const [resendEmail, setResendEmail] = useState(queryEmail);
  const [status, setStatus] = useState<
    "idle" | "verifying" | "verified" | "error"
  >(queryToken ? "verifying" : "idle");
  const [message, setMessage] = useState(
    queryToken ? "Verifying your email address..." : ""
  );

  const [resending, setResending] = useState(false);
  const [resendStatus, setResendStatus] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const attemptedTokenRef = useRef<string | null>(null);

  const submitVerification = useCallback(async (tokenToVerify: string) => {
    const cleanToken = tokenToVerify.trim();
    if (!cleanToken) {
      setStatus("error");
      setMessage("Please enter a valid verification token.");
      return;
    }

    setStatus("verifying");
    setMessage("Verifying your email address...");

    try {
      const { data } = await axiosInstance.post<ApiMessagePayload>(
        "/api/auth/verify-email",
        { token: cleanToken }
      );
      setStatus("verified");
      setMessage(
        data?.message ||
          "Your email has been verified! You can now sign in to your account."
      );
    } catch (err: unknown) {
      setStatus("error");
      if (axios.isAxiosError<ApiMessagePayload>(err)) {
        setMessage(
          err.response?.data?.message ||
            "Verification link is invalid or has expired."
        );
      } else {
        setMessage("Unable to verify email right now. Please try again.");
      }
    }
  }, []);

  useEffect(() => {
    if (!queryToken || attemptedTokenRef.current === queryToken) return;
    attemptedTokenRef.current = queryToken;
    const timer = setTimeout(() => {
      void submitVerification(queryToken);
    }, 0);
    return () => clearTimeout(timer);
  }, [queryToken, submitVerification]);

  const handleManualVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitVerification(manualToken);
  };

  const handleResend = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = resendEmail.trim();
    if (!cleanEmail) {
      setResendStatus({
        type: "error",
        text: "Please enter your email address.",
      });
      return;
    }

    setResending(true);
    setResendStatus(null);
    try {
      const { data } = await axiosInstance.post<ApiMessagePayload>(
        "/api/auth/resend-verification",
        { email: cleanEmail }
      );
      setResendStatus({
        type: "success",
        text:
          data?.message ||
          "If an unverified account exists for this email, a new verification link has been sent.",
      });
    } catch (err: unknown) {
      if (axios.isAxiosError<ApiMessagePayload>(err)) {
        setResendStatus({
          type: "error",
          text:
            err.response?.data?.message ||
            "Could not resend verification email. Please try again later.",
        });
      } else {
        setResendStatus({
          type: "error",
          text: "Could not resend verification email.",
        });
      }
    } finally {
      setResending(false);
    }
  };

  return (
    <div className="min-h-[calc(100vh-4rem)] flex items-center justify-center bg-gradient-to-br from-background to-secondary px-4 py-8">
      <div className="w-full max-w-md min-w-0">
        <div className="flex justify-center mb-6 sm:mb-8">
          <div className="w-12 h-12 bg-gradient-to-br from-primary to-accent rounded-xl flex items-center justify-center shadow-md">
            <MailCheck className="w-6 h-6 text-white" />
          </div>
        </div>

        <Card className="p-6 sm:p-8 border border-border/50 shadow-lg space-y-6">
          <div className="text-center space-y-2">
            <h1 className="text-2xl sm:text-3xl font-bold text-foreground">
              Verify Your Email
            </h1>
            <p className="text-sm text-muted-foreground break-words">
              {queryEmail
                ? `We sent a verification link to ${queryEmail}. Confirm your email to unlock sign-in.`
                : "Confirm your email address using the link or token sent to your inbox."}
            </p>
          </div>

          {status === "verifying" && (
            <div className="p-5 rounded-xl bg-primary/5 border border-primary/20 flex flex-col items-center gap-3 text-center">
              <Loader2 className="w-7 h-7 text-primary animate-spin" />
              <p className="text-sm font-medium text-foreground">{message}</p>
            </div>
          )}

          {status === "verified" && (
            <div className="p-5 rounded-xl bg-emerald-500/10 border border-emerald-500/25 space-y-4 text-center">
              <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto" />
              <div className="space-y-1">
                <p className="text-base font-bold text-emerald-700 dark:text-emerald-300">
                  Email Verified
                </p>
                <p className="text-xs text-muted-foreground break-words">
                  {message}
                </p>
              </div>
              <Link href="/login" className="block">
                <Button className="w-full h-11 rounded-full bg-gradient-to-r from-primary to-accent text-white font-semibold">
                  Continue to Sign In →
                </Button>
              </Link>
            </div>
          )}

          {status === "error" && (
            <div
              role="alert"
              className="p-4 rounded-xl bg-destructive/10 border border-destructive/20 text-destructive text-sm flex items-start gap-2.5"
            >
              <AlertTriangle className="w-4 h-4 mt-0.5 flex-shrink-0" />
              <p className="break-words">{message}</p>
            </div>
          )}

          {status !== "verified" && (
            <>
              <form onSubmit={handleManualVerify} className="space-y-3">
                <label
                  htmlFor="verification-token"
                  className="block text-sm font-semibold text-foreground"
                >
                  Verification Token
                </label>
                <Input
                  id="verification-token"
                  type="text"
                  value={manualToken}
                  onChange={(e) => setManualToken(e.target.value)}
                  placeholder="Paste verification token from your email"
                  className="h-10 rounded-lg font-mono text-xs"
                />
                <Button
                  type="submit"
                  disabled={status === "verifying" || !manualToken.trim()}
                  className="w-full h-10 rounded-full bg-gradient-to-r from-primary to-accent hover:opacity-90 text-white font-semibold"
                >
                  {status === "verifying" ? "Verifying..." : "Verify Email"}
                </Button>
              </form>

              <div className="h-px bg-border/60" />

              <form onSubmit={handleResend} className="space-y-3">
                <p className="text-xs font-semibold text-foreground">
                  Need a new verification link?
                </p>
                <div className="flex flex-col sm:flex-row gap-2">
                  <Input
                    type="email"
                    value={resendEmail}
                    onChange={(e) => setResendEmail(e.target.value)}
                    placeholder="you@example.com"
                    required
                    className="h-10 rounded-lg flex-1 min-w-0"
                  />
                  <Button
                    type="submit"
                    variant="outline"
                    disabled={resending}
                    className="h-10 rounded-lg whitespace-nowrap"
                  >
                    {resending ? "Sending..." : "Resend Email"}
                  </Button>
                </div>
                {resendStatus && (
                  <p
                    className={`text-xs rounded-lg p-2.5 border break-words ${
                      resendStatus.type === "success"
                        ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25"
                        : "bg-destructive/10 text-destructive border-destructive/20"
                    }`}
                  >
                    {resendStatus.text}
                  </p>
                )}
              </form>
            </>
          )}

          <div className="text-center text-sm pt-1">
            <Link
              href="/login"
              className="text-primary font-semibold hover:underline"
            >
              Back to Sign In
            </Link>
          </div>
        </Card>

        <p className="flex items-center justify-center gap-1.5 text-center text-xs text-muted-foreground mt-6">
          <ShieldCheck className="w-3.5 h-3.5 text-primary" />
          Verification links are single-use and expire after 24 hours
        </p>
      </div>
    </div>
  );
}

export default function VerifyEmailPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-[calc(100vh-4rem)] flex items-center justify-center bg-background">
          <Loader2 className="w-8 h-8 text-primary animate-spin" />
        </div>
      }
    >
      <VerifyEmailContent />
    </Suspense>
  );
}
