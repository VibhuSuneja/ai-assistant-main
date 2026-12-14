"use client";

import axios from "axios";
import { PasswordStrengthMeter } from "@/components/PasswordStrengthMeter";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/hooks/useAuth";
import { validatePasswordStrength } from "@/lib/passwordPolicy";
import { AlertTriangle, Eye, EyeOff, ShieldCheck } from "lucide-react";
import Link from "next/link";
import React, { useState } from "react";

interface RegisterErrorPayload {
  code?: string;
  message?: string;
  errors?: string[];
}

export default function RegisterPage() {
  const [formData, setFormData] = useState({
    name: "",
    email: "",
    password: "",
  });
  const { register, isLoading } = useAuth();
  const [showPassword, setShowPassword] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [errorDetails, setErrorDetails] = useState<string[]>([]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg("");
    setErrorDetails([]);

    const trimmedName = formData.name.trim();
    const trimmedEmail = formData.email.trim();

    const policyCheck = validatePasswordStrength(formData.password, {
      name: trimmedName,
      email: trimmedEmail,
    });

    if (!policyCheck.valid) {
      setErrorMsg("Please meet all password security requirements.");
      setErrorDetails(policyCheck.errors);
      return;
    }

    try {
      await register(trimmedName, trimmedEmail, formData.password);
    } catch (err: unknown) {
      if (axios.isAxiosError<RegisterErrorPayload>(err)) {
        const data = err.response?.data;
        setErrorMsg(
          data?.message || "Failed to create account. Please try again."
        );
        if (Array.isArray(data?.errors)) {
          setErrorDetails(data.errors);
        }
      } else {
        setErrorMsg("Failed to create account. Please try again.");
      }
    }
  };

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
              Get Started
            </h1>
            <p className="text-center text-sm text-muted-foreground">
              Create your verified account to begin practicing
            </p>
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="mb-6 p-4 bg-destructive/10 text-destructive rounded-xl text-sm border border-destructive/20 space-y-1.5"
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

          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <label
                htmlFor="name"
                className="block text-sm font-semibold mb-2 text-foreground"
              >
                Full Name
              </label>
              <Input
                type="text"
                id="name"
                name="name"
                autoComplete="name"
                value={formData.name}
                onChange={handleChange}
                placeholder="John Doe"
                required
                className="h-10 rounded-lg"
              />
            </div>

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

            <div className="space-y-3">
              <label
                htmlFor="password"
                className="block text-sm font-semibold text-foreground"
              >
                Password
              </label>
              <div className="relative">
                <Input
                  type={showPassword ? "text" : "password"}
                  id="password"
                  name="password"
                  autoComplete="new-password"
                  value={formData.password}
                  onChange={handleChange}
                  placeholder="Create a strong password"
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

              <PasswordStrengthMeter
                password={formData.password}
                name={formData.name}
                email={formData.email}
              />
            </div>

            <Button
              type="submit"
              disabled={isLoading}
              className="w-full h-11 bg-gradient-to-r from-primary to-accent hover:opacity-90 text-white font-semibold rounded-full mt-2"
            >
              {isLoading ? "Creating Account..." : "Sign Up"}
            </Button>
          </form>

          <div className="mt-6 text-center text-sm">
            <span className="text-muted-foreground">
              Already have an account?{" "}
            </span>
            <Link
              href="/login"
              className="text-primary font-semibold hover:underline"
            >
              Sign in
            </Link>
          </div>

          <div className="mt-6 rounded-lg border border-border/70 bg-muted/40 p-3.5 text-xs text-muted-foreground space-y-2">
            <p className="font-semibold text-foreground">
              Demo Credentials (for testing on Sign In)
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div className="rounded bg-background/70 p-2 border border-border/50">
                <p className="font-medium text-foreground">Student</p>
                <p className="font-mono break-all">student1@demo.com</p>
                <p className="font-mono break-all">student2@demo.com</p>
              </div>
              <div className="rounded bg-background/70 p-2 border border-border/50">
                <p className="font-medium text-foreground">Mentor</p>
                <p className="font-mono break-all">mentor1@demo.com</p>
                <p className="font-mono break-all">mentor2@demo.com</p>
              </div>
            </div>
            <p>
              Password for all demo accounts:{" "}
              <code className="rounded bg-background px-1.5 py-0.5 font-mono text-foreground border border-border/50">
                DemoPassword123!
              </code>
            </p>
            <p className="text-[11px]">
              Note: Public sign-up creates Student accounts only. Mentor and
              Administrator roles are assigned by an Administrator.
            </p>
          </div>
        </Card>

        <p className="flex items-center justify-center gap-1.5 text-center text-xs text-muted-foreground mt-6">
          <ShieldCheck className="w-3.5 h-3.5 text-primary" />
          Email verification required before first sign-in
        </p>
      </div>
    </div>
  );
}
