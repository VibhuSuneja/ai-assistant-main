const mongoose = require("mongoose");

const securityTokenSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    required: true,
    index: true,
  },
  type: {
    type: String,
    enum: ["email_verification", "password_reset"],
    required: true,
    index: true,
  },
  tokenHash: {
    type: String,
    required: true,
    unique: true,
  },
  expiresAt: {
    type: Date,
    required: true,
    index: true,
  },
  usedAt: {
    type: Date,
    default: null,
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
});

securityTokenSchema.index({ userId: 1, type: 1, usedAt: 1 });

module.exports =
  mongoose.models.SecurityToken ||
  mongoose.model("SecurityToken", securityTokenSchema);

