const mongoose = require("mongoose");

const metadataSchema = new mongoose.Schema(
  {
    deviceLabel: { type: String },
    ipDisplay: { type: String },
    browser: { type: String },
    os: { type: String },
  },
  { _id: false }
);

const securityAlertSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    required: true,
    index: true,
  },
  type: {
    type: String,
    enum: [
      "FAILED_LOGIN_SPIKE",
      "ACCOUNT_LOCKED",
      "LOCKED_OUT_LOGIN_ATTEMPT",
      "NEW_DEVICE_LOGIN",
      "DUPLICATE_SESSION_PREVENTED",
      "PASSWORD_CHANGED",
      "PASSWORD_RESET",
      "SUSPICIOUS_PASSWORD_CHANGE",
      "SESSION_REVOKED",
    ],
    required: true,
  },
  severity: {
    type: String,
    enum: ["low", "medium", "high", "critical"],
    required: true,
  },
  title: {
    type: String,
    required: true,
  },
  message: {
    type: String,
    required: true,
  },
  metadata: {
    type: metadataSchema,
    default: () => ({}),
  },
  acknowledged: {
    type: Boolean,
    default: false,
    index: true,
  },
  acknowledgedAt: {
    type: Date,
    default: null,
  },
  createdAt: {
    type: Date,
    default: Date.now,
    index: true,
  },
});

securityAlertSchema.index({ userId: 1, acknowledged: 1, createdAt: -1 });

module.exports =
  mongoose.models.SecurityAlert ||
  mongoose.model("SecurityAlert", securityAlertSchema);

