"use client";

import axios from "axios";
import { PasswordStrengthMeter } from "@/components/PasswordStrengthMeter";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/hooks/useAuth";
import { StoredUser } from "@/lib/auth";
import axiosInstance from "@/lib/axios";
import {
  PASSWORD_HISTORY_LIMIT,
  validatePasswordStrength,
} from "@/lib/passwordPolicy";
import {
  AlertOctagon,
  AlertTriangle,
  Bell,
  CheckCheck,
  CheckCircle2,
  Eye,
  EyeOff,
  History,
  KeyRound,
  Laptop,
  Loader2,
  Lock,
  Monitor,
  RefreshCw,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Tablet,
  Terminal,
  Trash2,
} from "lucide-react";
import { useRouter } from "next/navigation";
import React, { useCallback, useEffect, useState } from "react";

type SecurityTab = "password" | "sessions" | "history" | "alerts";

interface DeviceInfo {
  browser?: string;
  os?: string;
  deviceType?: string;
  deviceLabel?: string;
}

interface SessionItem {
  id?: string;
  _id?: string;
  deviceInfo?: DeviceInfo;
  ipDisplay?: string;
  isActive: boolean;
  isCurrent?: boolean;
  createdAt: string;
  lastActiveAt?: string;
  expiresAt?: string;
  revokedAt?: string | null;
  revokedReason?: string | null;
}

interface LoginHistoryItem {
  id?: string;
  _id?: string;
  status: "success" | "failed" | "blocked_lockout" | "blocked_unverified";
  failureReason?: string | null;
  deviceInfo?: DeviceInfo;
  ipDisplay?: string;
  isSuspicious?: boolean;
  createdAt: string;
}

interface SecurityAlertItem {
  id?: string;
  _id?: string;
  type: string;
  severity: "low" | "medium" | "high" | "critical";
  title: string;
  message: string;
  metadata?: {
    deviceLabel?: string;
    ipDisplay?: string;
    browser?: string;
    os?: string;
  };
  acknowledged: boolean;
  acknowledgedAt?: string | null;
  createdAt: string;
}

interface ApiErrorBody {
  code?: string;
  message?: string;
  errors?: string[];
}

function formatDateTime(value?: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function getDeviceIcon(deviceType?: string) {
  switch (deviceType) {
    case "mobile":
      return <Smartphone className="w-5 h-5 text-primary" />;
    case "tablet":
      return <Tablet className="w-5 h-5 text-primary" />;
    case "api":
      return <Terminal className="w-5 h-5 text-primary" />;
    case "desktop":
      return <Monitor className="w-5 h-5 text-primary" />;
    default:
      return <Laptop className="w-5 h-5 text-primary" />;
  }
}

function getLoginStatusBadge(status: LoginHistoryItem["status"]) {
  switch (status) {
    case "success":
      return {
        label: "Success",
        cls: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25",
      };
    case "blocked_lockout":
      return {
        label: "Blocked (Lockout)",
        cls: "bg-destructive/10 text-destructive border-destructive/25",
      };
    case "blocked_unverified":
      return {
        label: "Blocked (Unverified)",
        cls: "bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/25",
      };
    default:
      return {
        label: "Failed",
        cls: "bg-orange-500/10 text-orange-700 dark:text-orange-300 border-orange-500/25",
      };
  }
}

function getSeverityStyle(severity: SecurityAlertItem["severity"]) {
  switch (severity) {
    case "critical":
      return {
        badge:
          "bg-red-600/15 text-red-700 dark:text-red-300 border-red-500/30",
        card: "border-red-500/30 bg-red-500/[0.03]",
        icon: <AlertOctagon className="w-5 h-5 text-red-500 flex-shrink-0" />,
      };
    case "high":
      return {
        badge:
          "bg-destructive/15 text-destructive border-destructive/30",
        card: "border-destructive/30 bg-destructive/[0.03]",
        icon: (
          <ShieldAlert className="w-5 h-5 text-destructive flex-shrink-0" />
        ),
      };
    case "medium":
      return {
        badge:
          "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30",
        card: "border-amber-500/30 bg-amber-500/[0.03]",
        icon: (
          <AlertTriangle className="w-5 h-5 text-amber-500 flex-shrink-0" />
        ),
      };
    default:
      return {
        badge: "bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-500/30",
        card: "border-border/60",
        icon: <Bell className="w-5 h-5 text-blue-500 flex-shrink-0" />,
      };
  }
}

export default function SecurityCenterPage() {
  const router = useRouter();
  const { isLoggedIn, isLoading: authLoading, user, clearLocalSession } =
    useAuth();

  const [activeTab, setActiveTab] = useState<SecurityTab>("password");
  const [profile, setProfile] = useState<StoredUser | null>(null);
  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [sessionPolicy, setSessionPolicy] = useState("single_device");
  const [includeRevoked, setIncludeRevoked] = useState(true);

  const [history, setHistory] = useState<LoginHistoryItem[]>([]);
  const [historyPage, setHistoryPage] = useState(1);
  const [historyTotal, setHistoryTotal] = useState(0);
  const historyLimit = 20;

  const [alerts, setAlerts] = useState<SecurityAlertItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [unreadOnly, setUnreadOnly] = useState(false);

  const [loadingData, setLoadingData] = useState(true);
  const [actionBusy, setActionBusy] = useState<string | null>(null);
  const [feedbackBanner, setFeedbackBanner] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  // Password form state
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showCurrentPw, setShowCurrentPw] = useState(false);
  const [showNewPw, setShowNewPw] = useState(false);
  const [showConfirmPw, setShowConfirmPw] = useState(false);
  const [pwSubmitting, setPwSubmitting] = useState(false);
  const [pwError, setPwError] = useState("");
  const [pwErrorDetails, setPwErrorDetails] = useState<string[]>([]);
  const [pwSuccess, setPwSuccess] = useState("");

  useEffect(() => {
    if (!authLoading && !isLoggedIn) {
      router.push("/login");
    }
  }, [authLoading, isLoggedIn, router]);

  const fetchSessions = useCallback(async (withRevoked: boolean) => {
    const { data } = await axiosInstance.get<{
      sessions: SessionItem[];
      policy?: string;
    }>(`/api/auth/sessions?includeRevoked=${withRevoked ? "true" : "false"}`);
    setSessions(data.sessions || []);
    if (data.policy) setSessionPolicy(data.policy);
  }, []);

  const fetchHistory = useCallback(async (page: number) => {
    const { data } = await axiosInstance.get<{
      history: LoginHistoryItem[];
      pagination?: { page: number; limit: number; total: number };
    }>(`/api/auth/login-history?limit=${historyLimit}&page=${page}`);
    setHistory(data.history || []);
    setHistoryTotal(data.pagination?.total ?? (data.history?.length || 0));
  }, []);

  const fetchAlerts = useCallback(async (onlyUnread: boolean) => {
    const { data } = await axiosInstance.get<{
      alerts: SecurityAlertItem[];
      unreadCount?: number;
    }>(
      `/api/auth/security-alerts?unreadOnly=${onlyUnread ? "true" : "false"}`
    );
    setAlerts(data.alerts || []);
    setUnreadCount(
      typeof data.unreadCount === "number"
        ? data.unreadCount
        : (data.alerts || []).filter((a) => !a.acknowledged).length
    );
  }, []);

  const loadAllSecurityData = useCallback(async () => {
    await Promise.resolve();
    setLoadingData(true);
    try {
      const [meRes] = await Promise.all([
        axiosInstance.get<{ user: StoredUser }>("/api/auth/me"),
        fetchSessions(includeRevoked),
        fetchHistory(historyPage),
        fetchAlerts(unreadOnly),
      ]);
      if (meRes.data?.user) {
        setProfile(meRes.data.user);
      }
    } catch {
      // 401 handled globally by axios interceptor if session expired
    } finally {
      setLoadingData(false);
    }
  }, [fetchSessions, fetchHistory, fetchAlerts, includeRevoked, historyPage, unreadOnly]);

  useEffect(() => {
    if (!isLoggedIn) return;
    let cancelled = false;
    (async () => {
      await Promise.resolve();
      if (cancelled) return;
      await loadAllSecurityData();
    })();
    return () => {
      cancelled = true;
    };
  }, [isLoggedIn, loadAllSecurityData]);

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwError("");
    setPwErrorDetails([]);
    setPwSuccess("");

    if (!currentPassword) {
      setPwError("Please enter your current password.");
      return;
    }

    const activeUser = profile || user;
    const policy = validatePasswordStrength(newPassword, {
      name: activeUser?.name,
      email: activeUser?.email,
    });

    if (!policy.valid) {
      setPwError("New password does not meet security policy requirements.");
      setPwErrorDetails(policy.errors);
      return;
    }

    if (newPassword !== confirmPassword) {
      setPwError("New password and confirmation do not match.");
      return;
    }

    setPwSubmitting(true);
    try {
      const { data } = await axiosInstance.put<{
        message?: string;
        requiresReauth?: boolean;
      }>("/api/auth/password", {
        currentPassword,
        newPassword,
      });

      setPwSuccess(
        data?.message ||
          "Password updated successfully. Redirecting to sign in..."
      );
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");

      setTimeout(() => {
        clearLocalSession("/login");
      }, 1500);
    } catch (err: unknown) {
      if (axios.isAxiosError<ApiErrorBody>(err)) {
        const data = err.response?.data;
        setPwError(
          data?.message || "Failed to update password. Please try again."
        );
        if (Array.isArray(data?.errors)) {
          setPwErrorDetails(data.errors);
        }
      } else {
        setPwError("Failed to update password. Please try again.");
      }
    } finally {
      setPwSubmitting(false);
    }
  };

  const handleRevokeSession = async (sessionId: string) => {
    setActionBusy(`revoke-${sessionId}`);
    setFeedbackBanner(null);
    try {
      const { data } = await axiosInstance.delete<{
        message?: string;
        revokedCurrent?: boolean;
      }>(`/api/auth/sessions/${encodeURIComponent(sessionId)}`);

      if (data?.revokedCurrent) {
        clearLocalSession("/login");
        return;
      }

      setFeedbackBanner({
        type: "success",
        text: data?.message || "Session revoked.",
      });
      await Promise.all([
        fetchSessions(includeRevoked),
        fetchAlerts(unreadOnly),
      ]);
    } catch (err: unknown) {
      const msg = axios.isAxiosError<ApiErrorBody>(err)
        ? err.response?.data?.message || "Failed to revoke session."
        : "Failed to revoke session.";
      setFeedbackBanner({ type: "error", text: msg });
    } finally {
      setActionBusy(null);
    }
  };

  const handleRevokeAllSessions = async (includeCurrent: boolean) => {
    setActionBusy(includeCurrent ? "revoke-all-current" : "revoke-all-others");
    setFeedbackBanner(null);
    try {
      const { data } = await axiosInstance.post<{
        message?: string;
        revokedCount?: number;
      }>("/api/auth/sessions/revoke-all", { includeCurrent });

      if (includeCurrent) {
        clearLocalSession("/login");
        return;
      }

      setFeedbackBanner({
        type: "success",
        text:
          data?.message ||
          `Revoked ${data?.revokedCount ?? 0} other session(s).`,
      });
      await Promise.all([
        fetchSessions(includeRevoked),
        fetchAlerts(unreadOnly),
      ]);
    } catch (err: unknown) {
      const msg = axios.isAxiosError<ApiErrorBody>(err)
        ? err.response?.data?.message || "Failed to revoke sessions."
        : "Failed to revoke sessions.";
      setFeedbackBanner({ type: "error", text: msg });
    } finally {
      setActionBusy(null);
    }
  };

  const handleAcknowledgeAlert = async (alertId: string) => {
    setActionBusy(`ack-${alertId}`);
    setFeedbackBanner(null);
    try {
      await axiosInstance.patch(
        `/api/auth/security-alerts/${encodeURIComponent(alertId)}/acknowledge`
      );
      await fetchAlerts(unreadOnly);
    } catch (err: unknown) {
      const msg = axios.isAxiosError<ApiErrorBody>(err)
        ? err.response?.data?.message || "Failed to acknowledge alert."
        : "Failed to acknowledge alert.";
      setFeedbackBanner({ type: "error", text: msg });
    } finally {
      setActionBusy(null);
    }
  };

  const handleAcknowledgeAll = async () => {
    setActionBusy("ack-all");
    setFeedbackBanner(null);
    try {
      const { data } = await axiosInstance.post<{ updatedCount?: number }>(
        "/api/auth/security-alerts/acknowledge-all"
      );
      setFeedbackBanner({
        type: "success",
        text: `Acknowledged ${data?.updatedCount ?? 0} security alert(s).`,
      });
      await fetchAlerts(unreadOnly);
    } catch (err: unknown) {
      const msg = axios.isAxiosError<ApiErrorBody>(err)
        ? err.response?.data?.message || "Failed to acknowledge alerts."
        : "Failed to acknowledge alerts.";
      setFeedbackBanner({ type: "error", text: msg });
    } finally {
      setActionBusy(null);
    }
  };

  if (authLoading) {
    return (
      <div className="min-h-[calc(100vh-4rem)] bg-background flex items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <Loader2 className="w-9 h-9 text-primary animate-spin" />
          <p className="text-sm text-muted-foreground">
            Loading Security Center...
          </p>
        </div>
      </div>
    );
  }

  if (!isLoggedIn) return null;

  const activeUser = profile || user;
  const activeSessionsCount = sessions.filter((s) => s.isActive).length;
  const totalHistoryPages = Math.max(1, Math.ceil(historyTotal / historyLimit));

  const tabs: {
    id: SecurityTab;
    label: string;
    icon: React.ReactNode;
    badge?: number;
  }[] = [
    {
      id: "password",
      label: "Password & Policy",
      icon: <KeyRound className="w-4 h-4" />,
    },
    {
      id: "sessions",
      label: "Active Sessions",
      icon: <Monitor className="w-4 h-4" />,
      badge: activeSessionsCount > 0 ? activeSessionsCount : undefined,
    },
    {
      id: "history",
      label: "Login History",
      icon: <History className="w-4 h-4" />,
    },
    {
      id: "alerts",
      label: "Security Alerts",
      icon: <Bell className="w-4 h-4" />,
      badge: unreadCount > 0 ? unreadCount : undefined,
    },
  ];

  return (
    <div className="min-h-[calc(100vh-4rem)] bg-background">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-10 space-y-6 sm:space-y-8">
        {/* ── Header ── */}
        <section className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full bg-primary/10 text-primary border border-primary/20">
                <Shield className="w-3.5 h-3.5" />
                Enterprise Security
              </span>
              {activeUser?.isEmailVerified !== false && (
                <span className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Email Verified
                </span>
              )}
            </div>
            <h1 className="text-2xl sm:text-3xl md:text-4xl font-black text-foreground">
              Security Center
            </h1>
            <p className="text-sm text-muted-foreground break-words">
              Manage password compliance, single-device sessions, login audit
              trails, and suspicious activity alerts for{" "}
              <span className="font-medium text-foreground">
                {activeUser?.email}
              </span>
              .
            </p>
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={loadingData}
            onClick={() => void loadAllSecurityData()}
            className="h-10 rounded-full px-4 self-start sm:self-auto"
          >
            <RefreshCw
              className={`w-4 h-4 ${loadingData ? "animate-spin" : ""}`}
            />
            Refresh All
          </Button>
        </section>

        {/* ── Summary Cards ── */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <Card className="p-4 sm:p-5 border border-border/50">
            <div className="flex items-start justify-between gap-2">
              <p className="text-xs text-muted-foreground font-medium">
                Active Sessions
              </p>
              <Monitor className="w-4 h-4 text-primary flex-shrink-0" />
            </div>
            <p className="text-2xl font-black text-foreground">
              {activeSessionsCount}
            </p>
            <p className="text-xs text-muted-foreground truncate">
              Policy: {sessionPolicy.replaceAll("_", " ")}
            </p>
          </Card>

          <Card
            className={`p-4 sm:p-5 border ${
              unreadCount > 0
                ? "border-amber-500/40 bg-amber-500/[0.03]"
                : "border-border/50"
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <p className="text-xs text-muted-foreground font-medium">
                Unread Alerts
              </p>
              <Bell
                className={`w-4 h-4 flex-shrink-0 ${
                  unreadCount > 0 ? "text-amber-500" : "text-primary"
                }`}
              />
            </div>
            <p className="text-2xl font-black text-foreground">{unreadCount}</p>
            <p className="text-xs text-muted-foreground truncate">
              {unreadCount > 0 ? "Review recommended" : "All alerts reviewed"}
            </p>
          </Card>

          <Card className="p-4 sm:p-5 border border-border/50">
            <div className="flex items-start justify-between gap-2">
              <p className="text-xs text-muted-foreground font-medium">
                Login Events
              </p>
              <History className="w-4 h-4 text-primary flex-shrink-0" />
            </div>
            <p className="text-2xl font-black text-foreground">
              {historyTotal}
            </p>
            <p className="text-xs text-muted-foreground truncate">
              Audited timestamps &amp; devices
            </p>
          </Card>

          <Card className="p-4 sm:p-5 border border-border/50">
            <div className="flex items-start justify-between gap-2">
              <p className="text-xs text-muted-foreground font-medium">
                Password Updated
              </p>
              <Lock className="w-4 h-4 text-primary flex-shrink-0" />
            </div>
            <p className="text-sm sm:text-base font-bold text-foreground break-words">
              {activeUser?.passwordChangedAt
                ? formatDateTime(activeUser.passwordChangedAt)
                : "Initial setup"}
            </p>
            <p className="text-xs text-muted-foreground truncate">
              Scrypt salted + AES-GCM telemetry
            </p>
          </Card>
        </section>

        {feedbackBanner && (
          <div
            role="status"
            className={`p-3.5 rounded-xl text-sm border flex items-center justify-between gap-3 ${
              feedbackBanner.type === "success"
                ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25"
                : "bg-destructive/10 text-destructive border-destructive/20"
            }`}
          >
            <p className="break-words">{feedbackBanner.text}</p>
            <button
              type="button"
              onClick={() => setFeedbackBanner(null)}
              className="text-xs font-semibold underline flex-shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* ── Tabs Bar ── */}
        <div
          role="tablist"
          aria-label="Security center sections"
          className="flex items-center gap-1 border-b border-border/60 overflow-x-auto"
        >
          {tabs.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-2 px-3.5 sm:px-4 py-3 min-h-[44px] text-xs sm:text-sm font-semibold border-b-2 -mb-px transition-all whitespace-nowrap flex-shrink-0 ${
                  active
                    ? "border-primary text-primary"
                    : "border-transparent text-muted-foreground hover:text-foreground"
                }`}
              >
                {tab.icon}
                <span>{tab.label}</span>
                {tab.badge !== undefined && (
                  <span
                    className={`px-1.5 py-0.5 text-[10px] font-bold rounded-full ${
                      tab.id === "alerts"
                        ? "bg-amber-500/20 text-amber-700 dark:text-amber-300"
                        : "bg-primary/15 text-primary"
                    }`}
                  >
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* ── Tab 1: Password & Policy ── */}
        {activeTab === "password" && (
          <section className="grid grid-cols-1 lg:grid-cols-5 gap-6">
            <Card className="lg:col-span-3 p-5 sm:p-6 border border-border/50 space-y-5">
              <div className="space-y-1">
                <h2 className="text-lg font-bold text-foreground">
                  Update Password
                </h2>
                <p className="text-xs text-muted-foreground">
                  Changing your password revokes all active sessions and
                  requires signing in again.
                </p>
              </div>

              {pwError && (
                <div
                  role="alert"
                  className="p-4 rounded-xl bg-destructive/10 text-destructive border border-destructive/20 text-sm space-y-1.5"
                >
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 mt-0.5 flex-shrink-0" />
                    <p className="font-medium break-words">{pwError}</p>
                  </div>
                  {pwErrorDetails.length > 0 && (
                    <ul className="list-disc pl-6 text-xs space-y-0.5">
                      {pwErrorDetails.map((detail) => (
                        <li key={detail} className="break-words">
                          {detail}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              {pwSuccess && (
                <div className="p-4 rounded-xl bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25 text-sm flex items-start gap-2.5">
                  <CheckCircle2 className="w-4 h-4 mt-0.5 flex-shrink-0" />
                  <p className="break-words">{pwSuccess}</p>
                </div>
              )}

              <form onSubmit={handlePasswordSubmit} className="space-y-4">
                <div>
                  <label
                    htmlFor="current-password"
                    className="block text-sm font-semibold mb-1.5 text-foreground"
                  >
                    Current Password
                  </label>
                  <div className="relative">
                    <Input
                      id="current-password"
                      type={showCurrentPw ? "text" : "password"}
                      autoComplete="current-password"
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      placeholder="Enter your current password"
                      required
                      className="h-10 rounded-lg pr-10"
                    />
                    <button
                      type="button"
                      onClick={() => setShowCurrentPw((p) => !p)}
                      aria-label={
                        showCurrentPw
                          ? "Hide current password"
                          : "Show current password"
                      }
                      className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center rounded-md text-muted-foreground hover:text-foreground"
                    >
                      {showCurrentPw ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>

                <div className="space-y-3">
                  <label
                    htmlFor="security-new-password"
                    className="block text-sm font-semibold text-foreground"
                  >
                    New Password
                  </label>
                  <div className="relative">
                    <Input
                      id="security-new-password"
                      type={showNewPw ? "text" : "password"}
                      autoComplete="new-password"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Create a strong new password"
                      required
                      className="h-10 rounded-lg pr-10"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewPw((p) => !p)}
                      aria-label={
                        showNewPw ? "Hide new password" : "Show new password"
                      }
                      className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center rounded-md text-muted-foreground hover:text-foreground"
                    >
                      {showNewPw ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>

                  <PasswordStrengthMeter
                    password={newPassword}
                    name={activeUser?.name}
                    email={activeUser?.email}
                  />
                </div>

                <div>
                  <label
                    htmlFor="security-confirm-password"
                    className="block text-sm font-semibold mb-1.5 text-foreground"
                  >
                    Confirm New Password
                  </label>
                  <div className="relative">
                    <Input
                      id="security-confirm-password"
                      type={showConfirmPw ? "text" : "password"}
                      autoComplete="new-password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Re-enter your new password"
                      required
                      className="h-10 rounded-lg pr-10"
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmPw((p) => !p)}
                      aria-label={
                        showConfirmPw
                          ? "Hide confirm password"
                          : "Show confirm password"
                      }
                      className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center rounded-md text-muted-foreground hover:text-foreground"
                    >
                      {showConfirmPw ? (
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
                  disabled={pwSubmitting}
                  className="w-full sm:w-auto h-11 px-6 rounded-full bg-gradient-to-r from-primary to-accent hover:opacity-90 text-white font-semibold"
                >
                  {pwSubmitting ? "Updating Password..." : "Update Password"}
                </Button>
              </form>
            </Card>

            <Card className="lg:col-span-2 p-5 sm:p-6 border border-border/50 space-y-4 self-start">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center flex-shrink-0">
                  <ShieldCheck className="w-5 h-5 text-primary" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-foreground">
                    Enforced Security Policy
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    Active account protections
                  </p>
                </div>
              </div>

              <ul className="space-y-2.5 text-xs text-muted-foreground">
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-500 mt-0.5 flex-shrink-0" />
                  <span>
                    <strong className="text-foreground">Length &amp; Entropy:</strong>{" "}
                    10–128 characters with uppercase, lowercase, number, and
                    special character; spaces prohibited.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-500 mt-0.5 flex-shrink-0" />
                  <span>
                    <strong className="text-foreground">Personal Info &amp; Denylist Guard:</strong>{" "}
                    Blocks your name, email username, and common breached
                    passwords.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-500 mt-0.5 flex-shrink-0" />
                  <span>
                    <strong className="text-foreground">History Enforcement:</strong>{" "}
                    Prevents reusing your current password or any of your last{" "}
                    {PASSWORD_HISTORY_LIMIT} passwords.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-500 mt-0.5 flex-shrink-0" />
                  <span>
                    <strong className="text-foreground">Brute-Force Lockout:</strong>{" "}
                    Locks accounts temporarily after 5 consecutive failed logins
                    and records suspicious-attempt alerts.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-500 mt-0.5 flex-shrink-0" />
                  <span>
                    <strong className="text-foreground">Cryptographic Storage:</strong>{" "}
                    Per-password salted scrypt hashes, SHA-256 single-use
                    tokens, and AES-256-GCM encrypted session telemetry.
                  </span>
                </li>
              </ul>
            </Card>
          </section>
        )}

        {/* ── Tab 2: Active Sessions ── */}
        {activeTab === "sessions" && (
          <section className="space-y-4">
            <Card className="p-4 sm:p-5 border border-primary/25 bg-primary/[0.03] flex flex-col md:flex-row md:items-center md:justify-between gap-4">
              <div className="space-y-1 min-w-0">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-primary flex-shrink-0" />
                  <p className="text-sm font-bold text-foreground">
                    Single-Device Session Policy Active
                  </p>
                </div>
                <p className="text-xs text-muted-foreground break-words">
                  Only one active device session is permitted at a time. Signing
                  in from another device automatically invalidates older
                  sessions and logs a security alert.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 flex-shrink-0">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setIncludeRevoked((prev) => !prev)}
                  className="h-9 rounded-full text-xs"
                >
                  {includeRevoked ? "Hide Revoked" : "Show Revoked"}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="destructive"
                  disabled={actionBusy !== null || activeSessionsCount === 0}
                  onClick={() => void handleRevokeAllSessions(true)}
                  className="h-9 rounded-full text-xs"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  {actionBusy === "revoke-all-current"
                    ? "Revoking..."
                    : "Revoke All Sessions"}
                </Button>
              </div>
            </Card>

            {loadingData ? (
              <Card className="p-8 text-center text-sm text-muted-foreground border border-border/50">
                Loading sessions...
              </Card>
            ) : sessions.length === 0 ? (
              <Card className="p-8 text-center text-sm text-muted-foreground border border-border/50">
                No sessions found.
              </Card>
            ) : (
              <div className="space-y-3">
                {sessions.map((session) => {
                  const sid = session.id || session._id || "";
                  const device = session.deviceInfo || {};
                  const label =
                    device.deviceLabel ||
                    `${device.browser || "Unknown Browser"} on ${device.os || "Unknown OS"}`;

                  return (
                    <Card
                      key={sid || session.createdAt}
                      className={`p-4 sm:p-5 border ${
                        session.isCurrent
                          ? "border-primary/40 bg-primary/[0.02]"
                          : "border-border/50"
                      }`}
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                        <div className="flex items-start gap-3.5 min-w-0">
                          <div className="w-10 h-10 rounded-xl bg-muted/60 border border-border/60 flex items-center justify-center flex-shrink-0">
                            {getDeviceIcon(device.deviceType)}
                          </div>
                          <div className="min-w-0 space-y-1.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="text-sm font-bold text-foreground break-words">
                                {label}
                              </p>
                              {session.isCurrent && (
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-primary/15 text-primary border border-primary/25">
                                  Current Session
                                </span>
                              )}
                              {session.isActive ? (
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25">
                                  Active
                                </span>
                              ) : (
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-muted text-muted-foreground border border-border">
                                  Revoked
                                </span>
                              )}
                              {device.deviceType && (
                                <span className="text-[10px] uppercase tracking-wider font-semibold px-2 py-0.5 rounded-full bg-muted/60 text-muted-foreground">
                                  {device.deviceType}
                                </span>
                              )}
                            </div>

                            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                              <span>
                                Browser:{" "}
                                <strong className="text-foreground">
                                  {device.browser || "Unknown"}
                                </strong>
                              </span>
                              <span>
                                OS:{" "}
                                <strong className="text-foreground">
                                  {device.os || "Unknown"}
                                </strong>
                              </span>
                              <span>
                                IP:{" "}
                                <strong className="text-foreground font-mono">
                                  {session.ipDisplay || "masked"}
                                </strong>
                              </span>
                            </div>

                            <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
                              <span>
                                Started: {formatDateTime(session.createdAt)}
                              </span>
                              {session.lastActiveAt && (
                                <span>
                                  Last active:{" "}
                                  {formatDateTime(session.lastActiveAt)}
                                </span>
                              )}
                              {session.expiresAt && session.isActive && (
                                <span>
                                  Expires: {formatDateTime(session.expiresAt)}
                                </span>
                              )}
                              {!session.isActive && session.revokedReason && (
                                <span>
                                  Reason:{" "}
                                  {session.revokedReason.replaceAll("_", " ")}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        {session.isActive && sid && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={actionBusy !== null}
                            onClick={() => void handleRevokeSession(sid)}
                            className="h-9 rounded-full border-destructive/40 text-destructive hover:bg-destructive/10 self-start sm:self-center flex-shrink-0"
                          >
                            {actionBusy === `revoke-${sid}`
                              ? "Revoking..."
                              : session.isCurrent
                                ? "Revoke & Sign Out"
                                : "Revoke"}
                          </Button>
                        )}
                      </div>
                    </Card>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* ── Tab 3: Login History ── */}
        {activeTab === "history" && (
          <section className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <p className="text-sm text-muted-foreground">
                Showing {history.length} of {historyTotal} recorded login
                event(s)
              </p>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={loadingData}
                onClick={() => void fetchHistory(historyPage)}
                className="h-9 rounded-full text-xs self-start sm:self-auto"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Refresh History
              </Button>
            </div>

            {loadingData ? (
              <Card className="p-8 text-center text-sm text-muted-foreground border border-border/50">
                Loading login history...
              </Card>
            ) : history.length === 0 ? (
              <Card className="p-8 text-center text-sm text-muted-foreground border border-border/50">
                No login history recorded yet.
              </Card>
            ) : (
              <>
                {/* Desktop table */}
                <Card className="hidden lg:block border border-border/50 overflow-hidden py-0">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-sm">
                      <thead>
                        <tr className="border-b border-border/60 bg-muted/40 text-xs text-muted-foreground">
                          <th className="py-3 px-4 font-semibold">Timestamp</th>
                          <th className="py-3 px-4 font-semibold">Status</th>
                          <th className="py-3 px-4 font-semibold">Device</th>
                          <th className="py-3 px-4 font-semibold">IP Address</th>
                          <th className="py-3 px-4 font-semibold">
                            Risk / Notes
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/50">
                        {history.map((entry) => {
                          const eid = entry.id || entry._id || entry.createdAt;
                          const badge = getLoginStatusBadge(entry.status);
                          const deviceLabel =
                            entry.deviceInfo?.deviceLabel ||
                            `${entry.deviceInfo?.browser || "Unknown"} on ${entry.deviceInfo?.os || "Unknown"}`;

                          return (
                            <tr key={eid} className="hover:bg-muted/20">
                              <td className="py-3 px-4 text-xs text-muted-foreground whitespace-nowrap">
                                {formatDateTime(entry.createdAt)}
                              </td>
                              <td className="py-3 px-4 whitespace-nowrap">
                                <span
                                  className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full border ${badge.cls}`}
                                >
                                  {badge.label}
                                </span>
                              </td>
                              <td className="py-3 px-4 text-xs text-foreground">
                                {deviceLabel}
                              </td>
                              <td className="py-3 px-4 text-xs font-mono text-muted-foreground whitespace-nowrap">
                                {entry.ipDisplay || "masked"}
                              </td>
                              <td className="py-3 px-4 text-xs">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  {entry.isSuspicious && (
                                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                                      Suspicious
                                    </span>
                                  )}
                                  {entry.failureReason ? (
                                    <span className="text-muted-foreground">
                                      {entry.failureReason.replaceAll("_", " ")}
                                    </span>
                                  ) : !entry.isSuspicious ? (
                                    <span className="text-muted-foreground">
                                      Normal
                                    </span>
                                  ) : null}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </Card>

                {/* Mobile & Tablet stacked cards */}
                <div className="lg:hidden space-y-3">
                  {history.map((entry) => {
                    const eid = entry.id || entry._id || entry.createdAt;
                    const badge = getLoginStatusBadge(entry.status);
                    const deviceLabel =
                      entry.deviceInfo?.deviceLabel ||
                      `${entry.deviceInfo?.browser || "Unknown"} on ${entry.deviceInfo?.os || "Unknown"}`;

                    return (
                      <Card
                        key={eid}
                        className="p-4 border border-border/50 space-y-2.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span
                            className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full border ${badge.cls}`}
                          >
                            {badge.label}
                          </span>
                          {entry.isSuspicious && (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                              Suspicious
                            </span>
                          )}
                        </div>
                        <p className="text-sm font-semibold text-foreground break-words">
                          {deviceLabel}
                        </p>
                        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                          <span>{formatDateTime(entry.createdAt)}</span>
                          <span className="font-mono">
                            IP: {entry.ipDisplay || "masked"}
                          </span>
                        </div>
                        {entry.failureReason && (
                          <p className="text-xs text-muted-foreground">
                            Reason: {entry.failureReason.replaceAll("_", " ")}
                          </p>
                        )}
                      </Card>
                    );
                  })}
                </div>

                {totalHistoryPages > 1 && (
                  <div className="flex items-center justify-between gap-3 pt-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={historyPage <= 1}
                      onClick={() => setHistoryPage((p) => Math.max(1, p - 1))}
                      className="h-9 rounded-full px-4 text-xs"
                    >
                      Previous
                    </Button>
                    <span className="text-xs text-muted-foreground">
                      Page {historyPage} of {totalHistoryPages}
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={historyPage >= totalHistoryPages}
                      onClick={() =>
                        setHistoryPage((p) =>
                          Math.min(totalHistoryPages, p + 1)
                        )
                      }
                      className="h-9 rounded-full px-4 text-xs"
                    >
                      Next
                    </Button>
                  </div>
                )}
              </>
            )}
          </section>
        )}

        {/* ── Tab 4: Security Alerts ── */}
        {activeTab === "alerts" && (
          <section className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant={unreadOnly ? "default" : "outline"}
                  onClick={() => setUnreadOnly((prev) => !prev)}
                  className="h-9 rounded-full text-xs"
                >
                  {unreadOnly ? "Showing Unread Only" : "Filter: Unread Only"}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={loadingData}
                  onClick={() => void fetchAlerts(unreadOnly)}
                  className="h-9 rounded-full text-xs"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Refresh
                </Button>
              </div>

              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={actionBusy !== null || unreadCount === 0}
                onClick={() => void handleAcknowledgeAll()}
                className="h-9 rounded-full text-xs self-start sm:self-auto"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                {actionBusy === "ack-all"
                  ? "Acknowledging..."
                  : `Acknowledge All (${unreadCount})`}
              </Button>
            </div>

            {loadingData ? (
              <Card className="p-8 text-center text-sm text-muted-foreground border border-border/50">
                Loading security alerts...
              </Card>
            ) : alerts.length === 0 ? (
              <Card className="p-10 text-center border-2 border-dashed border-border space-y-2">
                <ShieldCheck className="w-10 h-10 text-emerald-500 mx-auto" />
                <p className="text-base font-bold text-foreground">
                  {unreadOnly ? "No unread alerts" : "No security alerts"}
                </p>
                <p className="text-xs text-muted-foreground">
                  Suspicious logins, lockouts, password updates, and session
                  events appear here.
                </p>
              </Card>
            ) : (
              <div className="space-y-3">
                {alerts.map((alert) => {
                  const aid = alert.id || alert._id || "";
                  const style = getSeverityStyle(alert.severity);

                  return (
                    <Card
                      key={aid || alert.createdAt}
                      className={`p-4 sm:p-5 border ${style.card}`}
                    >
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                        <div className="flex items-start gap-3 min-w-0">
                          <div className="mt-0.5">{style.icon}</div>
                          <div className="min-w-0 space-y-1.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="text-sm font-bold text-foreground break-words">
                                {alert.title}
                              </p>
                              <span
                                className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full border ${style.badge}`}
                              >
                                {alert.severity}
                              </span>
                              <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-muted text-muted-foreground border border-border/60">
                                {alert.type}
                              </span>
                            </div>

                            <p className="text-xs text-muted-foreground break-words leading-relaxed">
                              {alert.message}
                            </p>

                            <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
                              <span>{formatDateTime(alert.createdAt)}</span>
                              {alert.metadata?.deviceLabel && (
                                <span className="break-words">
                                  Device: {alert.metadata.deviceLabel}
                                </span>
                              )}
                              {alert.metadata?.ipDisplay && (
                                <span className="font-mono">
                                  IP: {alert.metadata.ipDisplay}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="flex-shrink-0 self-start sm:self-center">
                          {alert.acknowledged ? (
                            <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-emerald-400 px-3 py-1.5 rounded-full bg-emerald-500/10 border border-emerald-500/20">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Acknowledged
                            </span>
                          ) : (
                            aid && (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                disabled={actionBusy !== null}
                                onClick={() => void handleAcknowledgeAlert(aid)}
                                className="h-9 rounded-full text-xs"
                              >
                                {actionBusy === `ack-${aid}`
                                  ? "Saving..."
                                  : "Acknowledge"}
                              </Button>
                            )
                          )}
                        </div>
                      </div>
                    </Card>
                  );
                })}
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
