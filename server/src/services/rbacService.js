const Role = require("../models/Role");
const Permission = require("../models/Permission");
const {
  ALL_PERMISSIONS,
  VALID_PERMISSION_KEYS,
  DEFAULT_ROLE_DEFINITIONS,
} = require("../config/rbac");

async function ensureSystemRoles() {
  const results = [];
  for (const def of Object.values(DEFAULT_ROLE_DEFINITIONS)) {
    try {
      const doc = await Role.findOneAndUpdate(
        { name: def.name },
        {
          $setOnInsert: {
            name: def.name,
            displayName: def.displayName,
            description: def.description,
            permissions: [...def.permissions],
            isSystem: true,
            isActive: true,
            createdBy: null,
          },
        },
        { upsert: true, new: true }
      );
      results.push(doc);
    } catch (err) {
      if (err && err.code === 11000) {
        const existing = await Role.findOne({ name: def.name });
        if (existing) results.push(existing);
      } else {
        throw err;
      }
    }
  }
  return results;
}

function formatRoleDefinition(doc) {
  const permissions = Array.isArray(doc.permissions)
    ? Array.from(new Set(doc.permissions))
    : [];
  return {
    name: doc.name,
    displayName: doc.displayName || doc.name,
    description: doc.description || "",
    permissions,
    isSystem: Boolean(doc.isSystem),
    isActive: doc.isActive !== false,
  };
}

async function resolveRoleDefinition(roleName) {
  const normalized =
    typeof roleName === "string" && roleName.trim()
      ? roleName.trim().toLowerCase()
      : "student";

  const activeDoc = await Role.findOne({
    name: normalized,
    isActive: true,
  }).lean();

  if (activeDoc) {
    return formatRoleDefinition(activeDoc);
  }

  if (Object.prototype.hasOwnProperty.call(DEFAULT_ROLE_DEFINITIONS, normalized)) {
    const existingInactive = await Role.findOne({ name: normalized }).lean();
    if (existingInactive && existingInactive.isActive === false) {
      return {
        name: normalized,
        displayName: existingInactive.displayName || normalized,
        description: existingInactive.description || "",
        permissions: [],
        isSystem: Boolean(existingInactive.isSystem),
        isActive: false,
      };
    }

    await ensureSystemRoles();
    const seededDoc = await Role.findOne({
      name: normalized,
      isActive: true,
    }).lean();

    if (seededDoc) {
      return formatRoleDefinition(seededDoc);
    }

    const fallback = DEFAULT_ROLE_DEFINITIONS[normalized];
    return {
      name: fallback.name,
      displayName: fallback.displayName,
      description: fallback.description,
      permissions: [...fallback.permissions],
      isSystem: true,
      isActive: true,
    };
  }

  return {
    name: normalized,
    displayName: normalized,
    description: "",
    permissions: [],
    isSystem: false,
    isActive: false,
  };
}

async function resolveUserAuthorization(user) {
  const roleName =
    user && typeof user.role === "string" && user.role.trim()
      ? user.role.trim().toLowerCase()
      : "student";

  const roleDef = await resolveRoleDefinition(roleName);
  const permissions = Array.isArray(roleDef.permissions)
    ? Array.from(new Set(roleDef.permissions))
    : [];
  const permissionSet = new Set(permissions);

  return {
    role: roleDef.name,
    roleDisplayName: roleDef.displayName,
    permissions,
    permissionSet,
  };
}

async function getPermissionCatalog() {
  const catalogMap = new Map();

  for (const item of ALL_PERMISSIONS) {
    catalogMap.set(item.key, {
      key: item.key,
      group: item.group,
      label: item.label,
      description: item.description,
      isSystem: true,
      isActive: true,
    });
  }

  const customDocs = await Permission.find({ isActive: true })
    .sort({ group: 1, key: 1 })
    .lean();

  for (const doc of customDocs) {
    if (!doc || typeof doc.key !== "string") continue;
    if (!catalogMap.has(doc.key)) {
      catalogMap.set(doc.key, {
        key: doc.key,
        group: doc.group,
        label: doc.label,
        description: doc.description || "",
        isSystem: Boolean(doc.isSystem),
        isActive: doc.isActive !== false,
      });
    }
  }

  return Array.from(catalogMap.values());
}

async function validatePermissionsList(permissions) {
  if (!Array.isArray(permissions)) {
    return {
      valid: false,
      invalidPermissions: [],
      normalized: [],
    };
  }

  const seen = new Set();
  const normalized = [];
  const invalidPermissions = [];

  for (const item of permissions) {
    if (typeof item !== "string" || !item.trim()) {
      invalidPermissions.push(String(item));
      continue;
    }
    const key = item.trim().toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      normalized.push(key);
    }
  }

  const customDocs = await Permission.find({ isActive: true })
    .select("key")
    .lean();

  const allowedKeys = new Set(VALID_PERMISSION_KEYS);
  for (const doc of customDocs) {
    if (doc && typeof doc.key === "string") {
      allowedKeys.add(doc.key);
    }
  }

  for (const key of normalized) {
    if (!allowedKeys.has(key)) {
      invalidPermissions.push(key);
    }
  }

  return {
    valid: invalidPermissions.length === 0,
    invalidPermissions,
    normalized,
  };
}

module.exports = {
  ensureSystemRoles,
  resolveRoleDefinition,
  resolveUserAuthorization,
  getPermissionCatalog,
  validatePermissionsList,
};
