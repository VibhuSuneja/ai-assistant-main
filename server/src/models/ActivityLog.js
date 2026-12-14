const mongoose = require("mongoose");

const activityLogSchema = new mongoose.Schema({
  actorId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    default: null,
    index: true,
  },
  actorEmail: {
    type: String,
    default: null,
    lowercase: true,
    trim: true,
  },
  actorRole: {
    type: String,
    default: null,
    lowercase: true,
    trim: true,
  },
  action: {
    type: String,
    required: true,
    trim: true,
    index: true,
  },
  resourceType: {
    type: String,
    default: null,
    trim: true,
    index: true,
  },
  resourceId: {
    type: String,
    default: null,
    trim: true,
  },
  status: {
    type: String,
    enum: ["success", "denied", "error"],
    default: "success",
    required: true,
    index: true,
  },
  details: {
    type: mongoose.Schema.Types.Mixed,
    default: () => ({}),
  },
  ipDisplay: {
    type: String,
    default: null,
    trim: true,
  },
  createdAt: {
    type: Date,
    default: Date.now,
    index: true,
  },
  expiresAt: {
    type: Date,
    required: true,
  },
});

activityLogSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
activityLogSchema.index({ actorId: 1, createdAt: -1 });
activityLogSchema.index({ action: 1, createdAt: -1 });

module.exports =
  mongoose.models.ActivityLog ||
  mongoose.model("ActivityLog", activityLogSchema);
