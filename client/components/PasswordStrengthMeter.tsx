"use client";

import { useMemo } from "react";
import { CheckCircle2, Circle, ShieldAlert, ShieldCheck } from "lucide-react";
import { evaluatePasswordStrength } from "@/lib/passwordPolicy";
import { cn } from "@/lib/utils";

interface PasswordStrengthMeterProps {
  password: string;
  name?: string;
  email?: string;
  className?: string;
}

export function PasswordStrengthMeter({
  password,
  name,
  email,
  className,
}: PasswordStrengthMeterProps) {
  const evaluation = useMemo(
    () => evaluatePasswordStrength(password, { name, email }),
    [password, name, email]
  );

  const hasValue = password.length > 0;

  const barColor =
    evaluation.score <= 1
      ? "bg-destructive"
      : evaluation.score === 2
        ? "bg-amber-500"
        : evaluation.score === 3
          ? "bg-blue-500"
          : "bg-emerald-500";

  const labelColor = !hasValue
    ? "text-muted-foreground"
    : evaluation.score <= 1
      ? "text-destructive"
      : evaluation.score === 2
        ? "text-amber-600 dark:text-amber-400"
        : evaluation.score === 3
          ? "text-blue-600 dark:text-blue-400"
          : "text-emerald-600 dark:text-emerald-400";

  return (
    <div
      className={cn(
        "rounded-xl border border-border/60 bg-muted/30 p-3.5 space-y-3",
        className
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          {evaluation.valid ? (
            <ShieldCheck className="w-4 h-4 text-emerald-500 flex-shrink-0" />
          ) : (
            <ShieldAlert className="w-4 h-4 text-muted-foreground flex-shrink-0" />
          )}
          <span className="text-xs font-semibold text-foreground truncate">
            Password Strength
          </span>
        </div>
        <span className={cn("text-xs font-bold flex-shrink-0", labelColor)}>
          {hasValue ? evaluation.strengthLabel : "Enter a password"}
        </span>
      </div>

      {/* 4-segment strength meter */}
      <div
        className="grid grid-cols-4 gap-1.5"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={4}
        aria-valuenow={evaluation.score}
        aria-label="Password strength"
      >
        {[1, 2, 3, 4].map((segment) => {
          const active = hasValue && evaluation.score >= segment;
          return (
            <div
              key={segment}
              className={cn(
                "h-1.5 rounded-full transition-colors duration-200",
                active ? barColor : "bg-border"
              )}
            />
          );
        })}
      </div>

      {/* Live policy checklist */}
      <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-1.5">
        {evaluation.rules.map((rule) => {
          const passed = hasValue && rule.passed;
          return (
            <li
              key={rule.id}
              className={cn(
                "flex items-start gap-1.5 text-[11px] leading-snug min-w-0",
                passed
                  ? "text-emerald-600 dark:text-emerald-400 font-medium"
                  : "text-muted-foreground"
              )}
            >
              {passed ? (
                <CheckCircle2 className="w-3.5 h-3.5 mt-0.5 flex-shrink-0 text-emerald-500" />
              ) : (
                <Circle className="w-3.5 h-3.5 mt-0.5 flex-shrink-0 text-muted-foreground/60" />
              )}
              <span className="break-words">{rule.label}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
