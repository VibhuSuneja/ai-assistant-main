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

const loginHistorySchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    default: null,
    index: true,
  },
  emailHash: {
    type: String,
    required: true,
    index: true,
  },
  status: {
    type: String,
    enum: ["success", "failed", "blocked_lockout", "blocked_unverified"],
    required: true,
  },
  failureReason: {
    type: String,
    default: null,
  },
  sessionId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Session",
    default: null,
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
  isSuspicious: {
    type: Boolean,
    default: false,
  },
  createdAt: {
    type: Date,
    default: Date.now,
    index: true,
  },
});

loginHistorySchema.index({ userId: 1, createdAt: -1 });

module.exports =
  mongoose.models.LoginHistory ||
  mongoose.model("LoginHistory", loginHistorySchema);

