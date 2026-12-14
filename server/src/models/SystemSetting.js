const mongoose = require("mongoose");

const DEFAULT_PLATFORM_SETTINGS = Object.freeze({
  key: "platform_settings",
  platformName: "AI Interview Assistant",
  maintenanceMode: false,
  registrationEnabled: true,
  requireEmailVerification: true,
  defaultUserRole: "student",
  maxInterviewQuestions: 5,
  allowCustomRoles: true,
  auditRetentionDays: 90,
});

const systemSettingSchema = new mongoose.Schema({
  key: {
    type: String,
    required: true,
    unique: true,
    default: "platform_settings",
  },
  platformName: {
    type: String,
    required: true,
    trim: true,
    maxlength: 80,
    default: DEFAULT_PLATFORM_SETTINGS.platformName,
  },
  maintenanceMode: {
    type: Boolean,
    default: DEFAULT_PLATFORM_SETTINGS.maintenanceMode,
  },
  registrationEnabled: {
    type: Boolean,
    default: DEFAULT_PLATFORM_SETTINGS.registrationEnabled,
  },
  requireEmailVerification: {
    type: Boolean,
    default: DEFAULT_PLATFORM_SETTINGS.requireEmailVerification,
  },
  defaultUserRole: {
    type: String,
    lowercase: true,
    trim: true,
    default: DEFAULT_PLATFORM_SETTINGS.defaultUserRole,
  },
  maxInterviewQuestions: {
    type: Number,
    min: 1,
    max: 20,
    default: DEFAULT_PLATFORM_SETTINGS.maxInterviewQuestions,
  },
  allowCustomRoles: {
    type: Boolean,
    default: DEFAULT_PLATFORM_SETTINGS.allowCustomRoles,
  },
  auditRetentionDays: {
    type: Number,
    min: 7,
    max: 365,
    default: DEFAULT_PLATFORM_SETTINGS.auditRetentionDays,
  },
  updatedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    default: null,
  },
  updatedAt: {
    type: Date,
    default: Date.now,
  },
});

const SystemSetting =
  mongoose.models.SystemSetting ||
  mongoose.model("SystemSetting", systemSettingSchema);

async function getPlatformSettings() {
  try {
    return await SystemSetting.findOneAndUpdate(
      { key: "platform_settings" },
      { $setOnInsert: { ...DEFAULT_PLATFORM_SETTINGS } },
      { upsert: true, new: true }
    );
  } catch (err) {
    if (err && err.code === 11000) {
      const existing = await SystemSetting.findOne({ key: "platform_settings" });
      if (existing) return existing;
    }
    throw err;
  }
}

SystemSetting.DEFAULT_PLATFORM_SETTINGS = DEFAULT_PLATFORM_SETTINGS;
SystemSetting.getPlatformSettings = getPlatformSettings;
SystemSetting.SystemSetting = SystemSetting;

module.exports = SystemSetting;
