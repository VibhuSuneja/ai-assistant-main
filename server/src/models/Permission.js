const mongoose = require("mongoose");
const {
  MAX_PERMISSION_KEY_LENGTH,
  PERMISSION_KEY_REGEX,
} = require("../config/rbac");

const permissionSchema = new mongoose.Schema(
  {
    key: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: MAX_PERMISSION_KEY_LENGTH,
      validate: {
        validator: (value) =>
          typeof value === "string" &&
          value.length <= MAX_PERMISSION_KEY_LENGTH &&
          PERMISSION_KEY_REGEX.test(value),
        message:
          "Permission key must be <= 80 characters and match /^[a-z][a-z0-9_-]{0,30}:[a-z0-9_:-]{1,48}$/.",
      },
    },
    group: {
      type: String,
      required: true,
      trim: true,
      maxlength: 40,
    },
    label: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80,
    },
    description: {
      type: String,
      default: "",
      trim: true,
      maxlength: 240,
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

module.exports =
  mongoose.models.Permission || mongoose.model("Permission", permissionSchema);
