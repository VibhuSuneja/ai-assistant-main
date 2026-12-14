import type { StoredUser } from "@/lib/auth";

export const PERMISSIONS = {
  INTERVIEWS_READ: "interviews:read",
  INTERVIEWS_WRITE: "interviews:write",
  REPORTS_READ: "reports:read",
  READINESS_WRITE: "readiness:write",
  ARENA_PARTICIPATE: "arena:participate",
  FEEDBACK_READ_OWN: "feedback:read:own",
  MENTOR_STUDENTS_READ: "mentor:students:read",
  MENTOR_FEEDBACK_READ: "mentor:feedback:read",
  MENTOR_FEEDBACK_WRITE: "mentor:feedback:write",
  ADMIN_USERS_READ: "admin:users:read",
  ADMIN_USERS_WRITE: "admin:users:write",
  ADMIN_ROLES_READ: "admin:roles:read",
  ADMIN_ROLES_WRITE: "admin:roles:write",
  ADMIN_ACTIVITY_READ: "admin:activity:read",
  ADMIN_SETTINGS_READ: "admin:settings:read",
  ADMIN_SETTINGS_WRITE: "admin:settings:write",
} as const;

export type PermissionKey = (typeof PERMISSIONS)[keyof typeof PERMISSIONS] | string;

export const BUILT_IN_ROLE_PERMISSIONS: Record<string, string[]> = {
  student: [
    PERMISSIONS.INTERVIEWS_READ,
    PERMISSIONS.INTERVIEWS_WRITE,
    PERMISSIONS.REPORTS_READ,
    PERMISSIONS.READINESS_WRITE,
    PERMISSIONS.ARENA_PARTICIPATE,
    PERMISSIONS.FEEDBACK_READ_OWN,
  ],
  mentor: [
    PERMISSIONS.MENTOR_STUDENTS_READ,
    PERMISSIONS.MENTOR_FEEDBACK_READ,
    PERMISSIONS.MENTOR_FEEDBACK_WRITE,
  ],
  admin: [
    PERMISSIONS.ADMIN_USERS_READ,
    PERMISSIONS.ADMIN_USERS_WRITE,
    PERMISSIONS.ADMIN_ROLES_READ,
    PERMISSIONS.ADMIN_ROLES_WRITE,
    PERMISSIONS.ADMIN_ACTIVITY_READ,
    PERMISSIONS.ADMIN_SETTINGS_READ,
    PERMISSIONS.ADMIN_SETTINGS_WRITE,
  ],
};

export type RbacSubject = Pick<StoredUser, "role" | "permissions"> | null | undefined;

export function getEffectivePermissions(user: RbacSubject): string[] {
  if (!user) return [];
  if (Array.isArray(user.permissions)) {
    return user.permissions;
  }
  if (user.role && Object.prototype.hasOwnProperty.call(BUILT_IN_ROLE_PERMISSIONS, user.role)) {
    return BUILT_IN_ROLE_PERMISSIONS[user.role];
  }
  return [];
}

export function hasPermission(user: RbacSubject, permission: string): boolean {
  if (!user || !permission) return false;
  return getEffectivePermissions(user).includes(permission);
}

export function hasAllPermissions(user: RbacSubject, permissions: string[]): boolean {
  if (!user) return false;
  if (!permissions || permissions.length === 0) return true;
  const effective = getEffectivePermissions(user);
  return permissions.every((perm) => effective.includes(perm));
}

export function hasAnyPermission(user: RbacSubject, permissions: string[]): boolean {
  if (!user) return false;
  if (!permissions || permissions.length === 0) return true;
  const effective = getEffectivePermissions(user);
  return permissions.some((perm) => effective.includes(perm));
}

export interface RouteAccessRule {
  path: string;
  requiredPermissions?: string[];
  anyOfPermissions?: string[];
}

export const ROUTE_ACCESS_RULES: RouteAccessRule[] = [
  {
    path: "/dashboard",
    anyOfPermissions: [PERMISSIONS.INTERVIEWS_READ, PERMISSIONS.REPORTS_READ],
  },
  {
    path: "/practice",
    requiredPermissions: [PERMISSIONS.INTERVIEWS_WRITE],
  },
  {
    path: "/interview",
    requiredPermissions: [PERMISSIONS.INTERVIEWS_WRITE],
  },
  {
    path: "/history",
    requiredPermissions: [PERMISSIONS.INTERVIEWS_READ],
  },
  {
    path: "/arena",
    requiredPermissions: [PERMISSIONS.ARENA_PARTICIPATE],
  },
  {
    path: "/mentor",
    anyOfPermissions: [
      PERMISSIONS.MENTOR_STUDENTS_READ,
      PERMISSIONS.MENTOR_FEEDBACK_READ,
    ],
  },
  {
    path: "/admin",
    anyOfPermissions: [
      PERMISSIONS.ADMIN_USERS_READ,
      PERMISSIONS.ADMIN_ROLES_READ,
      PERMISSIONS.ADMIN_ACTIVITY_READ,
      PERMISSIONS.ADMIN_SETTINGS_READ,
    ],
  },
  {
    path: "/security",
  },
];

function checkRule(
  user: RbacSubject,
  rule: { requiredPermissions?: string[]; anyOfPermissions?: string[] }
): boolean {
  if (rule.requiredPermissions && !hasAllPermissions(user, rule.requiredPermissions)) {
    return false;
  }
  if (rule.anyOfPermissions && !hasAnyPermission(user, rule.anyOfPermissions)) {
    return false;
  }
  return true;
}

export function canAccessRoute(user: RbacSubject, pathname: string): boolean {
  if (!user) return false;
  const normalized = pathname.split("?")[0].replace(/\/+$/, "") || "/";
  const rule = ROUTE_ACCESS_RULES.find(
    (r) => normalized === r.path || normalized.startsWith(`${r.path}/`)
  );
  if (!rule) return true;
  return checkRule(user, rule);
}

export interface NavItemDefinition {
  href: string;
  label: string;
  icon: string;
  requiredPermissions?: string[];
  anyOfPermissions?: string[];
}

export const NAV_ITEM_DEFINITIONS: NavItemDefinition[] = [
  {
    href: "/dashboard",
    label: "Dashboard",
    icon: "⚡",
    anyOfPermissions: [PERMISSIONS.INTERVIEWS_READ, PERMISSIONS.REPORTS_READ],
  },
  {
    href: "/practice",
    label: "Practice",
    icon: "🎯",
    requiredPermissions: [PERMISSIONS.INTERVIEWS_WRITE],
  },
  {
    href: "/arena",
    label: "Arena",
    icon: "🏆",
    requiredPermissions: [PERMISSIONS.ARENA_PARTICIPATE],
  },
  {
    href: "/history",
    label: "My Sessions",
    icon: "📊",
    requiredPermissions: [PERMISSIONS.INTERVIEWS_READ],
  },
  {
    href: "/mentor",
    label: "Mentor Hub",
    icon: "🎓",
    anyOfPermissions: [
      PERMISSIONS.MENTOR_STUDENTS_READ,
      PERMISSIONS.MENTOR_FEEDBACK_READ,
    ],
  },
  {
    href: "/admin",
    label: "Admin Console",
    icon: "⚙️",
    anyOfPermissions: [
      PERMISSIONS.ADMIN_USERS_READ,
      PERMISSIONS.ADMIN_ROLES_READ,
      PERMISSIONS.ADMIN_ACTIVITY_READ,
      PERMISSIONS.ADMIN_SETTINGS_READ,
    ],
  },
  {
    href: "/security",
    label: "Security",
    icon: "🛡️",
  },
];

export const PUBLIC_NAV_ITEMS: NavItemDefinition[] = [
  { href: "/#features", label: "Features", icon: "✨" },
  { href: "/#how-it-works", label: "How It Works", icon: "🔍" },
  { href: "/#domains", label: "Domains", icon: "🧩" },
];

export function getNavItemsForUser(user: RbacSubject): NavItemDefinition[] {
  if (!user) return PUBLIC_NAV_ITEMS;
  return NAV_ITEM_DEFINITIONS.filter((item) => checkRule(user, item));
}

export function getDefaultLandingRoute(user: RbacSubject): string {
  if (!user) return "/";

  if (
    hasAnyPermission(user, [
      PERMISSIONS.ADMIN_USERS_READ,
      PERMISSIONS.ADMIN_ROLES_READ,
      PERMISSIONS.ADMIN_ACTIVITY_READ,
      PERMISSIONS.ADMIN_SETTINGS_READ,
    ])
  ) {
    return "/admin";
  }

  if (
    hasAnyPermission(user, [
      PERMISSIONS.MENTOR_STUDENTS_READ,
      PERMISSIONS.MENTOR_FEEDBACK_READ,
    ])
  ) {
    return "/mentor";
  }

  if (
    hasAnyPermission(user, [
      PERMISSIONS.INTERVIEWS_READ,
      PERMISSIONS.REPORTS_READ,
    ])
  ) {
    return "/dashboard";
  }

  return "/security";
}
