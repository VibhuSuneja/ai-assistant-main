const mongoose = require("mongoose");
const { hashPassword, verifyPassword } = require("../services/cryptoService");

const passwordHistoryEntrySchema = new mongoose.Schema(
  {
    hash: { type: String, required: true },
    changedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

function sanitizeUserOutput(_doc, ret) {
  delete ret.password;
  delete ret.passwordHistory;
  return ret;
}

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, lowercase: true, trim: true, unique: true },
    password: { type: String, required: true, minlength: 6 },
    role: { type: String, default: "student", lowercase: true, trim: true, index: true },
    isActive: { type: Boolean, default: true, index: true },
    isEmailVerified: { type: Boolean, default: false },
    emailVerifiedAt: { type: Date, default: null },
    passwordHistory: { type: [passwordHistoryEntrySchema], default: [] },
    passwordChangedAt: { type: Date, default: null },
    failedLoginAttempts: { type: Number, default: 0 },
    lastFailedLoginAt: { type: Date, default: null },
    lockoutUntil: { type: Date, default: null },
    lockoutCount: { type: Number, default: 0 },
    sessionPolicy: {
      type: String,
      enum: ["single_device"],
      default: "single_device",
    },
    createdAt: { type: Date, default: Date.now },
  },
  {
    toJSON: { transform: sanitizeUserOutput },
    toObject: { transform: sanitizeUserOutput },
  }
);

userSchema.pre("save", async function () {
  if (!this.isModified("password")) return;
  if (this.$locals && this.$locals.skipPasswordHash === true) return;
  this.password = await hashPassword(this.password);
});

userSchema.methods.comparePassword = async function (candidatePassword) {
  return verifyPassword(candidatePassword, this.password);
};

module.exports = mongoose.models.User || mongoose.model("User", userSchema);
