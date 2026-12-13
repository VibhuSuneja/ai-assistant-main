"use client";

import axios from "axios";
import axiosInstance from "@/lib/axios";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { AlertTriangle, CheckCircle2, KeyRound, ShieldCheck } from "lucide-react";
import Link from "next/link";
import React, { useState } from "react";

interface ForgotPasswordResponse {
  message?: string;
}

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submittedMessage, setSubmittedMessage] = useState("");
  const [errorMsg, setErrorMsg] = useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setErrorMsg("");
    setSubmittedMessage("");

    try {
      const { data } = await axiosInstance.post<ForgotPasswordResponse>(
        "/api/auth/forgot-password",
        { email: email.trim() }
      );
      setSubmittedMessage(
        data?.message ||
          "If an account with that email exists, a password reset link has been sent."
      );
    } catch (err: unknown) {
      if (axios.isAxiosError<ForgotPasswordResponse>(err)) {
        setErrorMsg(
          err.response?.data?.message ||
            "Unable to process password reset request right now."
        );
      } else {
        setErrorMsg("Unable to process password reset request right now.");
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
              Reset Password
            </h1>
            <p className="text-sm text-muted-foreground">
              Enter your account email and we&apos;ll send a time-limited reset
              link.
            </p>
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="p-4 bg-destructive/10 text-destructive rounded-xl text-sm border border-destructive/20 flex items-start gap-2.5"
            >
              <AlertTriangle className="w-4 h-4 mt-0.5 flex-shrink-0" />
              <p className="break-words">{errorMsg}</p>
            </div>
          )}

          {submittedMessage ? (
            <div className="p-5 rounded-xl bg-emerald-500/10 border border-emerald-500/25 space-y-4 text-center">
              <CheckCircle2 className="w-9 h-9 text-emerald-500 mx-auto" />
              <div className="space-y-1.5">
                <p className="text-sm font-bold text-emerald-700 dark:text-emerald-300">
                  Check Your Inbox
                </p>
                <p className="text-xs text-muted-foreground break-words">
                  {submittedMessage}
                </p>
              </div>
              <div className="flex flex-col sm:flex-row gap-2 pt-1">
                <Link href="/reset-password" className="flex-1">
                  <Button
                    variant="outline"
                    className="w-full h-10 rounded-full text-xs font-semibold"
                  >
                    Have a reset token?
                  </Button>
                </Link>
                <Link href="/login" className="flex-1">
                  <Button className="w-full h-10 rounded-full bg-gradient-to-r from-primary to-accent text-white text-xs font-semibold">
                    Back to Sign In
                  </Button>
                </Link>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-5">
              <div>
                <label
                  htmlFor="forgot-email"
                  className="block text-sm font-semibold mb-2 text-foreground"
                >
                  Email Address
                </label>
                <Input
                  id="forgot-email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  required
                  className="h-10 rounded-lg"
                />
              </div>

              <Button
                type="submit"
                disabled={submitting}
                className="w-full h-11 bg-gradient-to-r from-primary to-accent hover:opacity-90 text-white font-semibold rounded-full"
              >
                {submitting ? "Sending Reset Link..." : "Send Reset Link"}
              </Button>
            </form>
          )}

          <div className="text-center text-sm">
            <span className="text-muted-foreground">Remembered it? </span>
            <Link
              href="/login"
              className="text-primary font-semibold hover:underline"
            >
              Sign in
            </Link>
          </div>
        </Card>

        <p className="flex items-center justify-center gap-1.5 text-center text-xs text-muted-foreground mt-6">
          <ShieldCheck className="w-3.5 h-3.5 text-primary" />
          Reset tokens expire in 15 minutes and can only be used once
        </p>
      </div>
    </div>
  );
}
