const mongoose = require("mongoose");
const { ROLE_NAME_REGEX } = require("../config/rbac");

function normalizePermissionsArray(values) {
  if (!Array.isArray(values)) return [];
  const seen = new Set();
  const normalized = [];
  for (const item of values) {
    if (typeof item !== "string") continue;
    const key = item.trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    normalized.push(key);
  }
  return normalized;
}

const roleSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      validate: {
        validator: (value) =>
          typeof value === "string" && ROLE_NAME_REGEX.test(value),
        message: "Role name must match /^[a-z0-9][a-z0-9_-]{1,39}$/.",
      },
    },
    displayName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 60,
    },
    description: {
      type: String,
      default: "",
      trim: true,
      maxlength: 300,
    },
    permissions: {
      type: [String],
      default: [],
      set: normalizePermissionsArray,
    },
    isSystem: {
      type: Boolean,
      default: false,
    },
    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

module.exports = mongoose.models.Role || mongoose.model("Role", roleSchema);
