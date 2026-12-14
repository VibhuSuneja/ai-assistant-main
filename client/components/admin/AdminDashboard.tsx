"use client";

import axios from "axios";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  CheckCircle2,
  KeyRound,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Shield,
  ShieldCheck,
  Sliders,
  Trash2,
  UserCog,
  Users,
} from "lucide-react";
import { PermissionGate } from "@/components/rbac/PermissionGate";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/hooks/useAuth";
import axiosInstance from "@/lib/axios";
import { PERMISSIONS } from "@/lib/rbac";

type AdminTab = "users" | "roles" | "activity" | "settings";

interface AdminUserItem {
  id: string;
  _id?: string;
  name: string;
  email: string;
  role: string;
  isActive: boolean;
  isEmailVerified?: boolean;
  createdAt?: string;
  lockoutUntil?: string | null;
}

interface PermissionDef {
  key: string;
  group?: string;
  label: string;
  description?: string;
  isSystem?: boolean;
}

interface RoleItem {
  _id: string;
  name: string;
  displayName: string;
  description?: string;
  permissions: string[];
  isSystem?: boolean;
  isActive?: boolean;
  userCount?: number;
}

interface AuditLogItem {
  _id: string;
  actorId?: string | null;
  actorEmail?: string | null;
  actorRole?: string | null;
  action: string;
  resourceType?: string;
  resourceId?: string | null;
  status: string;
  details?: string | Record<string, unknown> | null;
  ipDisplay?: string;
  createdAt: string;
}

interface ActivityStats {
  totalUsers: number;
  activeSessions: number;
  deniedCount24h: number;
  totalEvents: number;
}

interface SystemSettings {
  platformName: string;
  maintenanceMode: boolean;
  registrationEnabled: boolean;
  requireEmailVerification: boolean;
  defaultUserRole: string;
  maxInterviewQuestions: number;
  allowCustomRoles: boolean;
  auditRetentionDays: number;
  updatedAt?: string;
}

function extractApiError(err: unknown, fallback: string): string {
  if (axios.isAxiosError<{ message?: string }>(err)) {
    return err.response?.data?.message || fallback;
  }
  return fallback;
}

function formatDetails(details: AuditLogItem["details"]): string {
  if (!details) return "—";
  if (typeof details === "string") return details;
  try {
    return JSON.stringify(details);
  } catch {
    return "—";
  }
}

export function AdminDashboard() {
  const { hasPermission, user: currentUser } = useAuth();

  const canReadUsers = hasPermission(PERMISSIONS.ADMIN_USERS_READ);
  const canWriteUsers = hasPermission(PERMISSIONS.ADMIN_USERS_WRITE);
  const canReadRoles = hasPermission(PERMISSIONS.ADMIN_ROLES_READ);
  const canWriteRoles = hasPermission(PERMISSIONS.ADMIN_ROLES_WRITE);
  const canReadActivity = hasPermission(PERMISSIONS.ADMIN_ACTIVITY_READ);
  const canReadSettings = hasPermission(PERMISSIONS.ADMIN_SETTINGS_READ);
  const canWriteSettings = hasPermission(PERMISSIONS.ADMIN_SETTINGS_WRITE);

  const availableTabs = useMemo(() => {
    const tabs: { id: AdminTab; label: string; icon: React.ReactNode }[] = [];
    if (canReadUsers) {
      tabs.push({
        id: "users",
        label: "Users",
        icon: <Users className="w-4 h-4" />,
      });
    }
    if (canReadRoles) {
      tabs.push({
        id: "roles",
        label: "Roles & Permissions",
        icon: <Shield className="w-4 h-4" />,
      });
    }
    if (canReadActivity) {
      tabs.push({
        id: "activity",
        label: "Activity Monitor",
        icon: <Activity className="w-4 h-4" />,
      });
    }
    if (canReadSettings) {
      tabs.push({
        id: "settings",
        label: "System Settings",
        icon: <Settings className="w-4 h-4" />,
      });
    }
    return tabs;
  }, [canReadUsers, canReadRoles, canReadActivity, canReadSettings]);

  const [selectedTab, setSelectedTab] = useState<AdminTab | null>(null);
  const activeTab: AdminTab =
    selectedTab && availableTabs.some((t) => t.id === selectedTab)
      ? selectedTab
      : availableTabs[0]?.id ?? "users";

  // ── Users state ──────────────────────────────────────────
  const [users, setUsers] = useState<AdminUserItem[]>([]);
  const [usersTotal, setUsersTotal] = useState(0);
  const [usersPage, setUsersPage] = useState(1);
  const [userSearchInput, setUserSearchInput] = useState("");
  const [userSearchQuery, setUserSearchQuery] = useState("");
  const [userRoleFilter, setUserRoleFilter] = useState("");
  const [usersLoading, setUsersLoading] = useState(false);
  const [usersError, setUsersError] = useState<string | null>(null);
  const [usersNotice, setUsersNotice] = useState<string | null>(null);
  const [updatingUserId, setUpdatingUserId] = useState<string | null>(null);

  // ── Roles & Permissions state ────────────────────────────
  const [roles, setRoles] = useState<RoleItem[]>([]);
  const [permissions, setPermissions] = useState<PermissionDef[]>([]);
  const [rolesLoading, setRolesLoading] = useState(false);
  const [rolesError, setRolesError] = useState<string | null>(null);
  const [rolesNotice, setRolesNotice] = useState<string | null>(null);

  const [editingRoleId, setEditingRoleId] = useState<string | null>(null);
  const [roleName, setRoleName] = useState("");
  const [roleDisplayName, setRoleDisplayName] = useState("");
  const [roleDescription, setRoleDescription] = useState("");
  const [rolePermissions, setRolePermissions] = useState<string[]>([]);
  const [savingRole, setSavingRole] = useState(false);

  const [permKey, setPermKey] = useState("");
  const [permGroup, setPermGroup] = useState("custom");
  const [permLabel, setPermLabel] = useState("");
  const [permDescription, setPermDescription] = useState("");
  const [savingPerm, setSavingPerm] = useState(false);

  // ── Activity state ───────────────────────────────────────
  const [logs, setLogs] = useState<AuditLogItem[]>([]);
  const [activityStats, setActivityStats] = useState<ActivityStats | null>(null);
  const [logsTotal, setLogsTotal] = useState(0);
  const [logsPage, setLogsPage] = useState(1);
  const [actionFilterInput, setActionFilterInput] = useState("");
  const [actionFilter, setActionFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [activityLoading, setActivityLoading] = useState(false);
  const [activityError, setActivityError] = useState<string | null>(null);

  // ── Settings state ───────────────────────────────────────
  const [settings, setSettings] = useState<SystemSettings | null>(null);
  const [settingsLoading, setSettingsLoading] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsError, setSettingsError] = useState<string | null>(null);
  const [settingsNotice, setSettingsNotice] = useState<string | null>(null);

  // ── Fetchers ─────────────────────────────────────────────
  const fetchUsers = useCallback(async () => {
    if (!canReadUsers) return;
    setUsersLoading(true);
    setUsersError(null);
    try {
      const { data } = await axiosInstance.get<{
        users: AdminUserItem[];
        total: number;
      }>("/api/admin/users", {
        params: {
          q: userSearchQuery,
          role: userRoleFilter,
          page: usersPage,
          limit: 20,
        },
      });
      setUsers(data.users || []);
      setUsersTotal(data.total ?? 0);
    } catch (err) {
      setUsersError(extractApiError(err, "Failed to load users."));
    } finally {
      setUsersLoading(false);
    }
  }, [canReadUsers, userSearchQuery, userRoleFilter, usersPage]);

  const fetchRolesAndPermissions = useCallback(async () => {
    if (!canReadRoles && !canReadUsers) return;
    setRolesLoading(true);
    setRolesError(null);
    try {
      const requests: Promise<unknown>[] = [];
      if (canReadRoles) {
        requests.push(axiosInstance.get<{ roles: RoleItem[] }>("/api/admin/roles"));
        requests.push(
          axiosInstance.get<{ permissions: PermissionDef[] }>(
            "/api/admin/permissions"
          )
        );
      } else {
        // When user can read users but not roles, silently skip /roles if forbidden
        requests.push(
          axiosInstance
            .get<{ roles: RoleItem[] }>("/api/admin/roles")
            .catch(() => ({ data: { roles: [] } }))
        );
        requests.push(Promise.resolve({ data: { permissions: [] } }));
      }

      const [rolesRes, permsRes] = (await Promise.all(requests)) as [
        { data: { roles: RoleItem[] } },
        { data: { permissions: PermissionDef[] } },
      ];
      setRoles(rolesRes.data.roles || []);
      setPermissions(permsRes.data.permissions || []);
    } catch (err) {
      setRolesError(
        extractApiError(err, "Failed to load roles and permissions.")
      );
    } finally {
      setRolesLoading(false);
    }
  }, [canReadRoles, canReadUsers]);

  const fetchActivity = useCallback(async () => {
    if (!canReadActivity) return;
    setActivityLoading(true);
    setActivityError(null);
    try {
      const { data } = await axiosInstance.get<{
        logs: AuditLogItem[];
        total: number;
        stats: ActivityStats;
      }>("/api/admin/activity", {
        params: {
          action: actionFilter,
          status: statusFilter,
          page: logsPage,
          limit: 25,
        },
      });
      setLogs(data.logs || []);
      setLogsTotal(data.total ?? 0);
      setActivityStats(data.stats || null);
    } catch (err) {
      setActivityError(extractApiError(err, "Failed to load audit activity."));
    } finally {
      setActivityLoading(false);
    }
  }, [canReadActivity, actionFilter, statusFilter, logsPage]);

  const fetchSettings = useCallback(async () => {
    if (!canReadSettings) return;
    setSettingsLoading(true);
    setSettingsError(null);
    try {
      const { data } = await axiosInstance.get<{ settings: SystemSettings }>(
        "/api/admin/settings"
      );
      setSettings(data.settings);
    } catch (err) {
      setSettingsError(extractApiError(err, "Failed to load system settings."));
    } finally {
      setSettingsLoading(false);
    }
  }, [canReadSettings]);

  useEffect(() => {
    const id = window.setTimeout(() => {
      if (activeTab === "users") {
        void fetchUsers();
        if (canReadRoles && roles.length === 0) {
          void fetchRolesAndPermissions();
        }
      } else if (activeTab === "roles") {
        void fetchRolesAndPermissions();
      } else if (activeTab === "activity") {
        void fetchActivity();
      } else if (activeTab === "settings") {
        void fetchSettings();
        if (canReadRoles && roles.length === 0) {
          void fetchRolesAndPermissions();
        }
      }
    }, 0);
    return () => window.clearTimeout(id);
  }, [
    activeTab,
    canReadRoles,
    roles.length,
    fetchUsers,
    fetchRolesAndPermissions,
    fetchActivity,
    fetchSettings,
  ]);

  // ── User actions ─────────────────────────────────────────
  const handleRoleChange = async (userId: string, newRole: string) => {
    setUpdatingUserId(userId);
    setUsersError(null);
    setUsersNotice(null);
    try {
      await axiosInstance.patch(`/api/admin/users/${userId}/role`, {
        role: newRole,
      });
      setUsersNotice("User role updated.");
      await fetchUsers();
    } catch (err) {
      setUsersError(extractApiError(err, "Failed to update user role."));
    } finally {
      setUpdatingUserId(null);
    }
  };

  const handleToggleUserStatus = async (userId: string, nextActive: boolean) => {
    setUpdatingUserId(userId);
    setUsersError(null);
    setUsersNotice(null);
    try {
      await axiosInstance.patch(`/api/admin/users/${userId}/status`, {
        isActive: nextActive,
      });
      setUsersNotice(
        nextActive ? "User account enabled." : "User account disabled."
      );
      await fetchUsers();
    } catch (err) {
      setUsersError(extractApiError(err, "Failed to update user status."));
    } finally {
      setUpdatingUserId(null);
    }
  };

  // ── Role & Permission actions ────────────────────────────
  const resetRoleForm = () => {
    setEditingRoleId(null);
    setRoleName("");
    setRoleDisplayName("");
    setRoleDescription("");
    setRolePermissions([]);
  };

  const startEditRole = (role: RoleItem) => {
    setEditingRoleId(role._id);
    setRoleName(role.name);
    setRoleDisplayName(role.displayName);
    setRoleDescription(role.description || "");
    setRolePermissions([...(role.permissions || [])]);
    setRolesError(null);
    setRolesNotice(null);
  };

  const toggleRolePermission = (key: string) => {
    setRolePermissions((prev) =>
      prev.includes(key) ? prev.filter((p) => p !== key) : [...prev, key]
    );
  };

  const handleSaveRole = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingRole(true);
    setRolesError(null);
    setRolesNotice(null);
    try {
      if (editingRoleId) {
        await axiosInstance.patch(`/api/admin/roles/${editingRoleId}`, {
          displayName: roleDisplayName.trim(),
          description: roleDescription.trim(),
          permissions: rolePermissions,
        });
        setRolesNotice("Role updated successfully.");
      } else {
        await axiosInstance.post("/api/admin/roles", {
          name: roleName.trim().toLowerCase().replace(/\s+/g, "_"),
          displayName: roleDisplayName.trim(),
          description: roleDescription.trim(),
          permissions: rolePermissions,
        });
        setRolesNotice("Custom role created successfully.");
      }
      resetRoleForm();
      await fetchRolesAndPermissions();
    } catch (err) {
      setRolesError(extractApiError(err, "Failed to save role."));
    } finally {
      setSavingRole(false);
    }
  };

  const handleDeleteRole = async (roleId: string) => {
    setRolesError(null);
    setRolesNotice(null);
    try {
      await axiosInstance.delete(`/api/admin/roles/${roleId}`);
      if (editingRoleId === roleId) resetRoleForm();
      setRolesNotice("Role deleted.");
      await fetchRolesAndPermissions();
    } catch (err) {
      setRolesError(extractApiError(err, "Failed to delete role."));
    }
  };

  const handleCreatePermission = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPerm(true);
    setRolesError(null);
    setRolesNotice(null);
    try {
      await axiosInstance.post("/api/admin/permissions", {
        key: permKey.trim().toLowerCase(),
        group: permGroup.trim() || "custom",
        label: permLabel.trim(),
        description: permDescription.trim(),
      });
      setPermKey("");
      setPermGroup("custom");
      setPermLabel("");
      setPermDescription("");
      setRolesNotice("Custom permission registered.");
      await fetchRolesAndPermissions();
    } catch (err) {
      setRolesError(extractApiError(err, "Failed to create permission."));
    } finally {
      setSavingPerm(false);
    }
  };

  // ── Settings save ────────────────────────────────────────
  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    setSavingSettings(true);
    setSettingsError(null);
    setSettingsNotice(null);
    try {
      const { data } = await axiosInstance.put<{ settings: SystemSettings }>(
        "/api/admin/settings",
        settings
      );
      setSettings(data.settings);
      setSettingsNotice("System settings saved.");
    } catch (err) {
      setSettingsError(extractApiError(err, "Failed to save system settings."));
    } finally {
      setSavingSettings(false);
    }
  };

  // Group permissions dynamically
  const groupedPermissions = useMemo(() => {
    const map = new Map<string, PermissionDef[]>();
    for (const perm of permissions) {
      const grp = perm.group || "general";
      const bucket = map.get(grp) || [];
      bucket.push(perm);
      map.set(grp, bucket);
    }
    return Array.from(map.entries());
  }, [permissions]);

  const assignableRoleNames = useMemo(() => {
    const names = new Set<string>(["student", "mentor", "admin"]);
    for (const r of roles) {
      if (r.isActive !== false && r.name) names.add(r.name);
    }
    return Array.from(names);
  }, [roles]);

  const userTotalPages = Math.max(1, Math.ceil(usersTotal / 20));
  const logsTotalPages = Math.max(1, Math.ceil(logsTotal / 25));

  return (
    <div className="min-h-screen bg-background py-6 sm:py-10 px-4 sm:px-6 lg:px-8">
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-primary/10 border border-primary/20 text-xs font-semibold text-primary mb-2">
              <ShieldCheck className="w-3.5 h-3.5" />
              Enterprise RBAC Administration
            </div>
            <h1 className="text-2xl sm:text-3xl font-black text-foreground">
              Admin Console
            </h1>
            <p className="text-sm text-muted-foreground mt-1">
              Manage users, dynamic roles & permissions, audit activity, and
              platform configuration.
            </p>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="flex items-center gap-1.5 border-b border-border/60 overflow-x-auto pb-px">
          {availableTabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSelectedTab(tab.id)}
              className={`flex items-center gap-2 px-4 py-2.5 text-sm font-semibold border-b-2 -mb-px transition-all whitespace-nowrap ${
                activeTab === tab.id
                  ? "border-primary text-primary"
                  : "border-transparent text-muted-foreground hover:text-foreground"
              }`}
            >
              {tab.icon}
              {tab.label}
            </button>
          ))}
        </div>

        {/* ── TAB 1: USERS ── */}
        {activeTab === "users" && (
          <PermissionGate permission={PERMISSIONS.ADMIN_USERS_READ}>
            <div className="space-y-4">
              <Card className="p-4 sm:p-5 border border-border/60 space-y-4">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      setUsersPage(1);
                      setUserSearchQuery(userSearchInput.trim());
                    }}
                    className="flex flex-1 gap-2"
                  >
                    <div className="relative flex-1 max-w-md">
                      <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
                      <Input
                        value={userSearchInput}
                        onChange={(e) => setUserSearchInput(e.target.value)}
                        placeholder="Search by name or email…"
                        className="pl-9 h-9 text-sm"
                      />
                    </div>
                    <Button type="submit" size="sm" variant="outline" className="h-9">
                      Search
                    </Button>
                  </form>

                  <div className="flex items-center gap-2">
                    <select
                      aria-label="Filter users by role"
                      value={userRoleFilter}
                      onChange={(e) => {
                        setUsersPage(1);
                        setUserRoleFilter(e.target.value);
                      }}
                      className="h-9 rounded-md border border-input bg-background px-3 text-xs text-foreground capitalize"
                    >
                      <option value="">All Roles</option>
                      {assignableRoleNames.map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </select>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => void fetchUsers()}
                      className="h-9"
                      aria-label="Refresh users"
                    >
                      <RefreshCw className="w-4 h-4" />
                    </Button>
                  </div>
                </div>

                {usersNotice && (
                  <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/25 text-emerald-700 dark:text-emerald-300 text-xs flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
                    {usersNotice}
                  </div>
                )}
                {usersError && (
                  <div className="p-3 rounded-lg bg-destructive/10 border border-destructive/25 text-destructive text-xs">
                    {usersError}
                  </div>
                )}

                {usersLoading ? (
                  <div className="py-10 text-center text-sm text-muted-foreground">
                    Loading users…
                  </div>
                ) : users.length === 0 ? (
                  <div className="py-10 text-center text-sm text-muted-foreground">
                    No matching users found.
                  </div>
                ) : (
                  <>
                    {/* Desktop Table */}
                    <div className="hidden md:block overflow-x-auto">
                      <table className="w-full text-sm text-left">
                        <thead className="bg-muted/50 text-muted-foreground border-b text-xs">
                          <tr>
                            <th className="py-3 px-4 font-semibold">User</th>
                            <th className="py-3 px-4 font-semibold">Role</th>
                            <th className="py-3 px-4 font-semibold">Status</th>
                            <th className="py-3 px-4 font-semibold">Verified</th>
                            <th className="py-3 px-4 font-semibold text-right">
                              Actions
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y">
                          {users.map((u) => {
                            const uid = u.id || u._id || "";
                            const isSelf =
                              uid === (currentUser?.id || currentUser?._id);
                            const isLocked =
                              u.lockoutUntil &&
                              new Date(u.lockoutUntil) > new Date();
                            return (
                              <tr key={uid} className="hover:bg-muted/20">
                                <td className="py-3 px-4">
                                  <p className="font-semibold text-foreground">
                                    {u.name}
                                    {isSelf && (
                                      <span className="ml-2 text-[10px] px-2 py-0.5 rounded-full bg-primary/10 text-primary">
                                        You
                                      </span>
                                    )}
                                  </p>
                                  <p className="text-xs text-muted-foreground">
                                    {u.email}
                                  </p>
                                </td>
                                <td className="py-3 px-4">
                                  <PermissionGate
                                    permission={PERMISSIONS.ADMIN_USERS_WRITE}
                                    fallback={
                                      <span className="text-xs font-medium capitalize px-2.5 py-1 rounded-full bg-muted">
                                        {u.role}
                                      </span>
                                    }
                                  >
                                    <select
                                      aria-label={`Assign role for ${u.name}`}
                                      value={u.role}
                                      disabled={
                                        updatingUserId === uid || isSelf
                                      }
                                      onChange={(e) =>
                                        void handleRoleChange(uid, e.target.value)
                                      }
                                      className="h-8 rounded-md border border-input bg-background px-2.5 text-xs text-foreground capitalize disabled:opacity-50"
                                    >
                                      {assignableRoleNames.map((r) => (
                                        <option key={r} value={r}>
                                          {r}
                                        </option>
                                      ))}
                                    </select>
                                  </PermissionGate>
                                </td>
                                <td className="py-3 px-4">
                                  <span
                                    className={`text-xs font-semibold px-2.5 py-0.5 rounded-full border ${
                                      u.isActive !== false
                                        ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25"
                                        : "bg-destructive/10 text-destructive border-destructive/25"
                                    }`}
                                  >
                                    {u.isActive !== false
                                      ? "Active"
                                      : "Disabled"}
                                  </span>
                                  {isLocked && (
                                    <span className="ml-1.5 text-[10px] px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300">
                                      Locked
                                    </span>
                                  )}
                                </td>
                                <td className="py-3 px-4 text-xs">
                                  {u.isEmailVerified ? "Verified" : "Pending"}
                                </td>
                                <td className="py-3 px-4 text-right">
                                  {canWriteUsers && (
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="outline"
                                      disabled={
                                        updatingUserId === uid || isSelf
                                      }
                                      onClick={() =>
                                        void handleToggleUserStatus(
                                          uid,
                                          u.isActive === false
                                        )
                                      }
                                      className="h-8 text-xs rounded-full"
                                    >
                                      {u.isActive !== false
                                        ? "Disable"
                                        : "Enable"}
                                    </Button>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    {/* Mobile Cards */}
                    <div className="md:hidden space-y-3">
                      {users.map((u) => {
                        const uid = u.id || u._id || "";
                        const isSelf =
                          uid === (currentUser?.id || currentUser?._id);
                        return (
                          <div
                            key={uid}
                            className="p-4 rounded-xl border border-border/60 bg-muted/20 space-y-3"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="font-semibold text-sm text-foreground truncate">
                                  {u.name}
                                </p>
                                <p className="text-xs text-muted-foreground truncate">
                                  {u.email}
                                </p>
                              </div>
                              <span
                                className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border ${
                                  u.isActive !== false
                                    ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25"
                                    : "bg-destructive/10 text-destructive border-destructive/25"
                                }`}
                              >
                                {u.isActive !== false ? "Active" : "Disabled"}
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border/40">
                              <PermissionGate
                                permission={PERMISSIONS.ADMIN_USERS_WRITE}
                                fallback={
                                  <span className="text-xs capitalize font-medium">
                                    Role: {u.role}
                                  </span>
                                }
                              >
                                <select
                                  aria-label={`Assign role for ${u.name}`}
                                  value={u.role}
                                  disabled={updatingUserId === uid || isSelf}
                                  onChange={(e) =>
                                    void handleRoleChange(uid, e.target.value)
                                  }
                                  className="h-8 rounded-md border border-input bg-background px-2 text-xs capitalize"
                                >
                                  {assignableRoleNames.map((r) => (
                                    <option key={r} value={r}>
                                      {r}
                                    </option>
                                  ))}
                                </select>
                              </PermissionGate>
                              {canWriteUsers && (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  disabled={updatingUserId === uid || isSelf}
                                  onClick={() =>
                                    void handleToggleUserStatus(
                                      uid,
                                      u.isActive === false
                                    )
                                  }
                                  className="h-8 text-xs rounded-full"
                                >
                                  {u.isActive !== false ? "Disable" : "Enable"}
                                </Button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {userTotalPages > 1 && (
                      <div className="flex items-center justify-between pt-3 border-t border-border/40 text-xs">
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={usersPage <= 1}
                          onClick={() =>
                            setUsersPage((p) => Math.max(1, p - 1))
                          }
                        >
                          Previous
                        </Button>
                        <span className="text-muted-foreground">
                          Page {usersPage} of {userTotalPages} ({usersTotal}{" "}
                          users)
                        </span>
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={usersPage >= userTotalPages}
                          onClick={() =>
                            setUsersPage((p) => Math.min(userTotalPages, p + 1))
                          }
                        >
                          Next
                        </Button>
                      </div>
                    )}
                  </>
                )}
              </Card>
            </div>
          </PermissionGate>
        )}

        {/* ── TAB 2: ROLES & PERMISSIONS ── */}
        {activeTab === "roles" && (
          <PermissionGate permission={PERMISSIONS.ADMIN_ROLES_READ}>
            <div className="space-y-6">
              {rolesNotice && (
                <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/25 text-emerald-700 dark:text-emerald-300 text-xs flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
                  {rolesNotice}
                </div>
              )}
              {rolesError && (
                <div className="p-3 rounded-lg bg-destructive/10 border border-destructive/25 text-destructive text-xs">
                  {rolesError}
                </div>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                {/* Roles List */}
                <Card className="lg:col-span-6 p-5 border border-border/60 space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="text-base font-bold text-foreground flex items-center gap-2">
                      <UserCog className="w-4 h-4 text-primary" />
                      Configured Roles ({roles.length})
                    </h2>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => void fetchRolesAndPermissions()}
                    >
                      <RefreshCw className="w-4 h-4" />
                    </Button>
                  </div>

                  {rolesLoading ? (
                    <p className="text-sm text-muted-foreground py-6 text-center">
                      Loading roles…
                    </p>
                  ) : roles.length === 0 ? (
                    <p className="text-sm text-muted-foreground py-6 text-center">
                      No roles returned.
                    </p>
                  ) : (
                    <div className="space-y-3">
                      {roles.map((role) => (
                        <div
                          key={role._id}
                          className="p-4 rounded-xl border border-border/60 bg-muted/20 space-y-2.5"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div>
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-bold text-sm text-foreground">
                                  {role.displayName}
                                </span>
                                <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-muted text-muted-foreground">
                                  {role.name}
                                </span>
                                {role.isSystem && (
                                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20">
                                    System
                                  </span>
                                )}
                              </div>
                              {role.description && (
                                <p className="text-xs text-muted-foreground mt-1">
                                  {role.description}
                                </p>
                              )}
                            </div>

                            {canWriteRoles && (
                              <div className="flex items-center gap-1.5">
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  onClick={() => startEditRole(role)}
                                  className="h-7 text-xs px-2.5"
                                >
                                  Edit
                                </Button>
                                {!role.isSystem && (
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="ghost"
                                    onClick={() =>
                                      void handleDeleteRole(role._id)
                                    }
                                    className="h-7 text-xs px-2 text-destructive hover:text-destructive hover:bg-destructive/10"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </Button>
                                )}
                              </div>
                            )}
                          </div>

                          <div className="flex flex-wrap gap-1.5">
                            {role.permissions.map((perm) => (
                              <span
                                key={perm}
                                className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-background border border-border/60 text-muted-foreground"
                              >
                                {perm}
                              </span>
                            ))}
                          </div>
                          {typeof role.userCount === "number" && (
                            <p className="text-[11px] text-muted-foreground">
                              Assigned users: {role.userCount}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </Card>

                {/* Create/Edit Role + Create Custom Permission */}
                <div className="lg:col-span-6 space-y-6">
                  <PermissionGate permission={PERMISSIONS.ADMIN_ROLES_WRITE}>
                    <Card className="p-5 border border-border/60 space-y-4">
                      <div className="flex items-center justify-between">
                        <h3 className="text-base font-bold text-foreground flex items-center gap-2">
                          <Plus className="w-4 h-4 text-primary" />
                          {editingRoleId
                            ? "Edit Role Permissions"
                            : "Create Custom Role"}
                        </h3>
                        {editingRoleId && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={resetRoleForm}
                            className="text-xs"
                          >
                            Cancel Edit
                          </Button>
                        )}
                      </div>

                      <form onSubmit={handleSaveRole} className="space-y-4">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label className="block text-xs font-semibold text-foreground mb-1">
                              Role Slug / Name
                            </label>
                            <Input
                              required={!editingRoleId}
                              disabled={!!editingRoleId}
                              value={roleName}
                              onChange={(e) => setRoleName(e.target.value)}
                              placeholder="e.g. placement_coordinator"
                              className="h-9 text-xs"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-semibold text-foreground mb-1">
                              Display Name
                            </label>
                            <Input
                              required
                              value={roleDisplayName}
                              onChange={(e) =>
                                setRoleDisplayName(e.target.value)
                              }
                              placeholder="e.g. Placement Coordinator"
                              className="h-9 text-xs"
                            />
                          </div>
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-foreground mb-1">
                            Description
                          </label>
                          <Input
                            value={roleDescription}
                            onChange={(e) => setRoleDescription(e.target.value)}
                            placeholder="Brief description of role responsibilities"
                            className="h-9 text-xs"
                          />
                        </div>

                        <div className="space-y-3">
                          <p className="text-xs font-semibold text-foreground">
                            Permissions ({rolePermissions.length} selected)
                          </p>
                          <div className="max-h-72 overflow-y-auto space-y-3 pr-1">
                            {groupedPermissions.map(([group, perms]) => (
                              <div
                                key={group}
                                className="p-3 rounded-xl bg-muted/30 border border-border/50 space-y-2"
                              >
                                <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                                  {group}
                                </p>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                  {perms.map((perm) => {
                                    const checked = rolePermissions.includes(
                                      perm.key
                                    );
                                    return (
                                      <label
                                        key={perm.key}
                                        className="flex items-start gap-2 text-xs cursor-pointer"
                                      >
                                        <input
                                          type="checkbox"
                                          checked={checked}
                                          onChange={() =>
                                            toggleRolePermission(perm.key)
                                          }
                                          className="mt-0.5 rounded border-border"
                                        />
                                        <span className="leading-tight">
                                          <span className="font-medium text-foreground block">
                                            {perm.label}
                                          </span>
                                          <span className="text-[10px] font-mono text-muted-foreground">
                                            {perm.key}
                                          </span>
                                        </span>
                                      </label>
                                    );
                                  })}
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>

                        <div className="flex justify-end">
                          <Button
                            type="submit"
                            disabled={savingRole}
                            className="rounded-full bg-gradient-to-r from-primary to-accent text-white text-xs px-6"
                          >
                            {savingRole
                              ? "Saving…"
                              : editingRoleId
                                ? "Update Role"
                                : "Create Role"}
                          </Button>
                        </div>
                      </form>
                    </Card>

                    {/* Create Custom Permission Form */}
                    <Card className="p-5 border border-border/60 space-y-4">
                      <h3 className="text-base font-bold text-foreground flex items-center gap-2">
                        <KeyRound className="w-4 h-4 text-primary" />
                        Register Custom Permission
                      </h3>

                      <form
                        onSubmit={handleCreatePermission}
                        className="space-y-3"
                      >
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label className="block text-xs font-semibold text-foreground mb-1">
                              Permission Key
                            </label>
                            <Input
                              required
                              value={permKey}
                              onChange={(e) => setPermKey(e.target.value)}
                              placeholder="e.g. placement:drives:manage"
                              className="h-9 text-xs font-mono"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-semibold text-foreground mb-1">
                              Group
                            </label>
                            <Input
                              value={permGroup}
                              onChange={(e) => setPermGroup(e.target.value)}
                              placeholder="custom"
                              className="h-9 text-xs"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label className="block text-xs font-semibold text-foreground mb-1">
                              Label
                            </label>
                            <Input
                              required
                              value={permLabel}
                              onChange={(e) => setPermLabel(e.target.value)}
                              placeholder="Manage Placement Drives"
                              className="h-9 text-xs"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-semibold text-foreground mb-1">
                              Description
                            </label>
                            <Input
                              value={permDescription}
                              onChange={(e) =>
                                setPermDescription(e.target.value)
                              }
                              placeholder="Optional description"
                              className="h-9 text-xs"
                            />
                          </div>
                        </div>

                        <div className="flex justify-end">
                          <Button
                            type="submit"
                            variant="outline"
                            disabled={savingPerm}
                            className="rounded-full text-xs px-5"
                          >
                            {savingPerm ? "Adding…" : "Add Permission"}
                          </Button>
                        </div>
                      </form>
                    </Card>
                  </PermissionGate>
                </div>
              </div>
            </div>
          </PermissionGate>
        )}

        {/* ── TAB 3: ACTIVITY MONITOR ── */}
        {activeTab === "activity" && (
          <PermissionGate permission={PERMISSIONS.ADMIN_ACTIVITY_READ}>
            <div className="space-y-5">
              {activityStats && (
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                  <Card className="p-4 border border-border/60">
                    <p className="text-xs text-muted-foreground">Total Users</p>
                    <p className="text-2xl font-black text-foreground mt-1">
                      {activityStats.totalUsers}
                    </p>
                  </Card>
                  <Card className="p-4 border border-border/60">
                    <p className="text-xs text-muted-foreground">
                      Active Sessions
                    </p>
                    <p className="text-2xl font-black text-primary mt-1">
                      {activityStats.activeSessions}
                    </p>
                  </Card>
                  <Card className="p-4 border border-border/60">
                    <p className="text-xs text-muted-foreground">
                      Denied (24h)
                    </p>
                    <p className="text-2xl font-black text-destructive mt-1">
                      {activityStats.deniedCount24h}
                    </p>
                  </Card>
                  <Card className="p-4 border border-border/60">
                    <p className="text-xs text-muted-foreground">
                      Total Events
                    </p>
                    <p className="text-2xl font-black text-foreground mt-1">
                      {activityStats.totalEvents}
                    </p>
                  </Card>
                </div>
              )}

              <Card className="p-4 sm:p-5 border border-border/60 space-y-4">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      setLogsPage(1);
                      setActionFilter(actionFilterInput.trim());
                    }}
                    className="flex flex-1 gap-2"
                  >
                    <Input
                      value={actionFilterInput}
                      onChange={(e) => setActionFilterInput(e.target.value)}
                      placeholder="Filter by action (e.g. role.updated, rbac.denied)…"
                      className="h-9 text-xs max-w-md"
                    />
                    <Button type="submit" size="sm" variant="outline" className="h-9">
                      Filter
                    </Button>
                  </form>

                  <div className="flex items-center gap-2">
                    <select
                      aria-label="Filter logs by status"
                      value={statusFilter}
                      onChange={(e) => {
                        setLogsPage(1);
                        setStatusFilter(e.target.value);
                      }}
                      className="h-9 rounded-md border border-input bg-background px-3 text-xs text-foreground"
                    >
                      <option value="">All Statuses</option>
                      <option value="success">Success</option>
                      <option value="denied">Denied</option>
                      <option value="error">Error</option>
                    </select>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => void fetchActivity()}
                      className="h-9"
                      aria-label="Refresh activity logs"
                    >
                      <RefreshCw className="w-4 h-4" />
                    </Button>
                  </div>
                </div>

                {activityError && (
                  <div className="p-3 rounded-lg bg-destructive/10 border border-destructive/25 text-destructive text-xs">
                    {activityError}
                  </div>
                )}

                {activityLoading ? (
                  <p className="py-8 text-center text-sm text-muted-foreground">
                    Loading audit logs…
                  </p>
                ) : logs.length === 0 ? (
                  <p className="py-8 text-center text-sm text-muted-foreground">
                    No activity logs match the current filters.
                  </p>
                ) : (
                  <>
                    <div className="hidden md:block overflow-x-auto">
                      <table className="w-full text-xs text-left">
                        <thead className="bg-muted/50 text-muted-foreground border-b">
                          <tr>
                            <th className="py-3 px-3 font-semibold">Time</th>
                            <th className="py-3 px-3 font-semibold">Actor</th>
                            <th className="py-3 px-3 font-semibold">Action</th>
                            <th className="py-3 px-3 font-semibold">Status</th>
                            <th className="py-3 px-3 font-semibold">IP</th>
                            <th className="py-3 px-3 font-semibold">Details</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y">
                          {logs.map((log) => (
                            <tr key={log._id} className="hover:bg-muted/20">
                              <td className="py-2.5 px-3 whitespace-nowrap text-muted-foreground">
                                {new Date(log.createdAt).toLocaleString()}
                              </td>
                              <td className="py-2.5 px-3">
                                <span className="font-medium text-foreground block">
                                  {log.actorEmail || "System"}
                                </span>
                                {log.actorRole && (
                                  <span className="text-[10px] capitalize text-muted-foreground">
                                    {log.actorRole}
                                  </span>
                                )}
                              </td>
                              <td className="py-2.5 px-3 font-mono text-foreground">
                                {log.action}
                              </td>
                              <td className="py-2.5 px-3">
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                                    log.status === "denied"
                                      ? "bg-destructive/10 text-destructive border-destructive/25"
                                      : log.status === "error"
                                        ? "bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/25"
                                        : "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25"
                                  }`}
                                >
                                  {log.status}
                                </span>
                              </td>
                              <td className="py-2.5 px-3 font-mono text-muted-foreground">
                                {log.ipDisplay || "—"}
                              </td>
                              <td className="py-2.5 px-3 text-muted-foreground max-w-xs truncate">
                                {formatDetails(log.details)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    <div className="md:hidden space-y-2.5">
                      {logs.map((log) => (
                        <div
                          key={log._id}
                          className="p-3.5 rounded-xl border border-border/60 bg-muted/20 space-y-1.5 text-xs"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono font-semibold text-foreground">
                              {log.action}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                                log.status === "denied"
                                  ? "bg-destructive/10 text-destructive border-destructive/25"
                                  : "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25"
                              }`}
                            >
                              {log.status}
                            </span>
                          </div>
                          <p className="text-muted-foreground">
                            {log.actorEmail || "System"} ({log.actorRole || "—"})
                          </p>
                          <p className="text-[11px] text-muted-foreground truncate">
                            {formatDetails(log.details)}
                          </p>
                          <p className="text-[11px] text-muted-foreground">
                            {new Date(log.createdAt).toLocaleString()} ·{" "}
                            {log.ipDisplay || "—"}
                          </p>
                        </div>
                      ))}
                    </div>

                    {logsTotalPages > 1 && (
                      <div className="flex items-center justify-between pt-3 border-t border-border/40 text-xs">
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={logsPage <= 1}
                          onClick={() => setLogsPage((p) => Math.max(1, p - 1))}
                        >
                          Previous
                        </Button>
                        <span className="text-muted-foreground">
                          Page {logsPage} of {logsTotalPages}
                        </span>
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={logsPage >= logsTotalPages}
                          onClick={() =>
                            setLogsPage((p) => Math.min(logsTotalPages, p + 1))
                          }
                        >
                          Next
                        </Button>
                      </div>
                    )}
                  </>
                )}
              </Card>
            </div>
          </PermissionGate>
        )}

        {/* ── TAB 4: SYSTEM SETTINGS ── */}
        {activeTab === "settings" && (
          <PermissionGate permission={PERMISSIONS.ADMIN_SETTINGS_READ}>
            <Card className="p-5 sm:p-6 border border-border/60 space-y-5 max-w-3xl">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-lg font-bold text-foreground flex items-center gap-2">
                    <Sliders className="w-4 h-4 text-primary" />
                    Platform System Settings
                  </h2>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Configure global authentication, maintenance mode, and
                    interview runtime limits.
                  </p>
                </div>
              </div>

              {settingsNotice && (
                <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/25 text-emerald-700 dark:text-emerald-300 text-xs flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
                  {settingsNotice}
                </div>
              )}
              {settingsError && (
                <div className="p-3 rounded-lg bg-destructive/10 border border-destructive/25 text-destructive text-xs">
                  {settingsError}
                </div>
              )}

              {settingsLoading || !settings ? (
                <p className="py-6 text-sm text-muted-foreground">
                  Loading system settings…
                </p>
              ) : (
                <form onSubmit={handleSaveSettings} className="space-y-5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-foreground mb-1.5">
                        Platform Name
                      </label>
                      <Input
                        disabled={!canWriteSettings}
                        value={settings.platformName}
                        onChange={(e) =>
                          setSettings((s) =>
                            s ? { ...s, platformName: e.target.value } : s
                          )
                        }
                        className="h-9 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-foreground mb-1.5">
                        Default User Role
                      </label>
                      <select
                        disabled={!canWriteSettings}
                        value={settings.defaultUserRole}
                        onChange={(e) =>
                          setSettings((s) =>
                            s ? { ...s, defaultUserRole: e.target.value } : s
                          )
                        }
                        className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm capitalize"
                      >
                        {assignableRoleNames
                          .filter((r) => r !== "admin")
                          .map((r) => (
                            <option key={r} value={r}>
                              {r}
                            </option>
                          ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-foreground mb-1.5">
                        Max Interview Questions
                      </label>
                      <Input
                        type="number"
                        min={1}
                        max={20}
                        disabled={!canWriteSettings}
                        value={settings.maxInterviewQuestions}
                        onChange={(e) =>
                          setSettings((s) =>
                            s
                              ? {
                                  ...s,
                                  maxInterviewQuestions: Number(
                                    e.target.value || 5
                                  ),
                                }
                              : s
                          )
                        }
                        className="h-9 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-foreground mb-1.5">
                        Audit Log Retention (Days)
                      </label>
                      <Input
                        type="number"
                        min={7}
                        max={365}
                        disabled={!canWriteSettings}
                        value={settings.auditRetentionDays}
                        onChange={(e) =>
                          setSettings((s) =>
                            s
                              ? {
                                  ...s,
                                  auditRetentionDays: Number(
                                    e.target.value || 90
                                  ),
                                }
                              : s
                          )
                        }
                        className="h-9 text-sm"
                      />
                    </div>
                  </div>

                  <div className="space-y-3 pt-2 border-t border-border/40">
                    {(
                      [
                        {
                          key: "maintenanceMode",
                          label: "Maintenance Mode",
                          desc: "Temporarily blocks non-admin access with HTTP 503.",
                        },
                        {
                          key: "registrationEnabled",
                          label: "Registration Enabled",
                          desc: "Allow new users to create accounts via /register.",
                        },
                        {
                          key: "requireEmailVerification",
                          label: "Require Email Verification",
                          desc: "Enforce email verification before sign-in.",
                        },
                        {
                          key: "allowCustomRoles",
                          label: "Allow Custom Roles",
                          desc: "Permit creation and assignment of custom RBAC roles.",
                        },
                      ] as const
                    ).map((toggle) => (
                      <label
                        key={toggle.key}
                        className="flex items-start justify-between gap-4 p-3 rounded-xl border border-border/50 bg-muted/20 cursor-pointer"
                      >
                        <div>
                          <p className="text-sm font-semibold text-foreground">
                            {toggle.label}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {toggle.desc}
                          </p>
                        </div>
                        <input
                          type="checkbox"
                          disabled={!canWriteSettings}
                          checked={settings[toggle.key]}
                          onChange={(e) =>
                            setSettings((s) =>
                              s ? { ...s, [toggle.key]: e.target.checked } : s
                            )
                          }
                          className="mt-1 h-4 w-4 rounded border-border"
                        />
                      </label>
                    ))}
                  </div>

                  <PermissionGate permission={PERMISSIONS.ADMIN_SETTINGS_WRITE}>
                    <div className="flex justify-end pt-2">
                      <Button
                        type="submit"
                        disabled={savingSettings}
                        className="rounded-full bg-gradient-to-r from-primary to-accent text-white text-xs px-6"
                      >
                        {savingSettings ? "Saving…" : "Save Settings"}
                      </Button>
                    </div>
                  </PermissionGate>
                </form>
              )}
            </Card>
          </PermissionGate>
        )}
      </div>
    </div>
  );
}
