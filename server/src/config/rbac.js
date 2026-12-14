const MAX_PERMISSION_KEY_LENGTH = 80;
const PERMISSION_KEY_REGEX = /^[a-z][a-z0-9_-]{0,30}:[a-z0-9_:-]{1,48}$/;
const ROLE_NAME_REGEX = /^[a-z0-9][a-z0-9_-]{1,39}$/;

const PERMISSIONS = Object.freeze({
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
});

const ALL_PERMISSIONS = Object.freeze(
  [
    {
      key: PERMISSIONS.INTERVIEWS_READ,
      group: "interviews",
      label: "Read Interviews",
      description: "View interview sessions, questions, and company profiles.",
    },
    {
      key: PERMISSIONS.INTERVIEWS_WRITE,
      group: "interviews",
      label: "Write Interviews",
      description: "Start mock interviews and submit interview answers.",
    },
    {
      key: PERMISSIONS.REPORTS_READ,
      group: "reports",
      label: "Read Reports & Resume Analysis",
      description: "View interview feedback reports, readiness scores, and resume analysis.",
    },
    {
      key: PERMISSIONS.READINESS_WRITE,
      group: "readiness",
      label: "Manage Readiness Profile",
      description: "Update placement readiness profile and trigger readiness evaluations.",
    },
    {
      key: PERMISSIONS.ARENA_PARTICIPATE,
      group: "arena",
      label: "Participate in Peer Arena",
      description: "View challenges, submit solutions, and access arena leaderboards.",
    },
    {
      key: PERMISSIONS.FEEDBACK_READ_OWN,
      group: "feedback",
      label: "Read Own Mentor Feedback",
      description: "View mentor feedback and coaching notes directed to your account.",
    },
    {
      key: PERMISSIONS.MENTOR_STUDENTS_READ,
      group: "mentor",
      label: "View Student Profiles",
      description: "List and inspect student progress, interviews, and readiness metrics.",
    },
    {
      key: PERMISSIONS.MENTOR_FEEDBACK_READ,
      group: "mentor",
      label: "Read Mentor Feedback",
      description: "View mentor feedback records across assigned students.",
    },
    {
      key: PERMISSIONS.MENTOR_FEEDBACK_WRITE,
      group: "mentor",
      label: "Write Mentor Feedback",
      description: "Create, update, and manage mentor feedback for students.",
    },
    {
      key: PERMISSIONS.ADMIN_USERS_READ,
      group: "admin",
      label: "Read Users",
      description: "List and inspect user accounts, roles, and account statuses.",
    },
    {
      key: PERMISSIONS.ADMIN_USERS_WRITE,
      group: "admin",
      label: "Manage Users",
      description: "Assign roles, activate/disable accounts, and manage user access.",
    },
    {
      key: PERMISSIONS.ADMIN_ROLES_READ,
      group: "admin",
      label: "Read Roles & Permissions",
      description: "View system roles, custom roles, and the permission catalog.",
    },
    {
      key: PERMISSIONS.ADMIN_ROLES_WRITE,
      group: "admin",
      label: "Manage Roles & Permissions",
      description: "Create, edit, deactivate roles, and define custom permissions.",
    },
    {
      key: PERMISSIONS.ADMIN_ACTIVITY_READ,
      group: "admin",
      label: "Read Activity Audit Logs",
      description: "View platform-wide RBAC, authentication, and administrative audit logs.",
    },
    {
      key: PERMISSIONS.ADMIN_SETTINGS_READ,
      group: "admin",
      label: "Read System Settings",
      description: "View platform configuration, registration, and maintenance settings.",
    },
    {
      key: PERMISSIONS.ADMIN_SETTINGS_WRITE,
      group: "admin",
      label: "Manage System Settings",
      description: "Update platform settings, maintenance mode, and security policies.",
    },
  ].map((entry) => Object.freeze(entry))
);

const VALID_PERMISSION_KEYS = new Set(ALL_PERMISSIONS.map((p) => p.key));

const CORE_ADMIN_PERMISSIONS = Object.freeze([
  PERMISSIONS.ADMIN_USERS_READ,
  PERMISSIONS.ADMIN_USERS_WRITE,
  PERMISSIONS.ADMIN_ROLES_READ,
  PERMISSIONS.ADMIN_ROLES_WRITE,
  PERMISSIONS.ADMIN_SETTINGS_READ,
  PERMISSIONS.ADMIN_SETTINGS_WRITE,
]);

const STUDENT_PERMISSIONS = Object.freeze([
  PERMISSIONS.INTERVIEWS_READ,
  PERMISSIONS.INTERVIEWS_WRITE,
  PERMISSIONS.REPORTS_READ,
  PERMISSIONS.READINESS_WRITE,
  PERMISSIONS.ARENA_PARTICIPATE,
  PERMISSIONS.FEEDBACK_READ_OWN,
]);

const MENTOR_PERMISSIONS = Object.freeze([
  ...STUDENT_PERMISSIONS,
  PERMISSIONS.MENTOR_STUDENTS_READ,
  PERMISSIONS.MENTOR_FEEDBACK_READ,
  PERMISSIONS.MENTOR_FEEDBACK_WRITE,
]);

const ADMIN_PERMISSIONS = Object.freeze(ALL_PERMISSIONS.map((p) => p.key));

const DEFAULT_ROLE_DEFINITIONS = Object.freeze({
  student: Object.freeze({
    name: "student",
    displayName: "Student",
    description:
      "Standard learner role with access to mock interviews, resume reports, readiness tracking, peer arena, and own mentor feedback.",
    permissions: STUDENT_PERMISSIONS,
    isSystem: true,
    isActive: true,
  }),
  mentor: Object.freeze({
    name: "mentor",
    displayName: "Mentor",
    description:
      "Coaching role with student visibility and ability to provide structured feedback alongside core practice tools.",
    permissions: MENTOR_PERMISSIONS,
    isSystem: true,
    isActive: true,
  }),
  admin: Object.freeze({
    name: "admin",
    displayName: "Administrator",
    description:
      "Full platform administrative role with user management, role/permission governance, audit logs, and system settings control.",
    permissions: ADMIN_PERMISSIONS,
    isSystem: true,
    isActive: true,
  }),
});

const SYSTEM_ROLES = DEFAULT_ROLE_DEFINITIONS;
const SYSTEM_ROLE_NAMES = Object.freeze(Object.keys(DEFAULT_ROLE_DEFINITIONS));

module.exports = {
  MAX_PERMISSION_KEY_LENGTH,
  PERMISSION_KEY_REGEX,
  ROLE_NAME_REGEX,
  PERMISSIONS,
  ALL_PERMISSIONS,
  VALID_PERMISSION_KEYS,
  CORE_ADMIN_PERMISSIONS,
  DEFAULT_ROLE_DEFINITIONS,
  SYSTEM_ROLES,
  SYSTEM_ROLE_NAMES,
};
