const mongoose = require("mongoose");

const deviceInfoSchema = new mongoose.Schema(
  {
    browser: { type: String, default: "Unknown" },
    os: { type: String, default: "Unknown" },
    deviceType: { type: String, default: "unknown" },
    deviceLabel: { type: String, default: "Unknown Device" },
  },
  { _id: false }
);

const sessionSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    required: true,
    index: true,
  },
  tokenHash: {
    type: String,
    required: true,
    unique: true,
  },
  deviceFingerprint: {
    type: String,
    required: true,
  },
  deviceInfo: {
    type: deviceInfoSchema,
    default: () => ({}),
  },
  ipEncrypted: {
    type: String,
    required: true,
  },
  ipDisplay: {
    type: String,
    required: true,
  },
  ipHash: {
    type: String,
    required: true,
  },
  userAgentEncrypted: {
    type: String,
    required: true,
  },
  isActive: {
    type: Boolean,
    default: true,
    index: true,
  },
  revokedAt: {
    type: Date,
    default: null,
  },
  revokedReason: {
    type: String,
    default: null,
  },
  expiresAt: {
    type: Date,
    required: true,
    index: true,
  },
  lastActiveAt: {
    type: Date,
    default: Date.now,
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
});

sessionSchema.index({ userId: 1, isActive: 1 });

module.exports =
  mongoose.models.Session || mongoose.model("Session", sessionSchema);

