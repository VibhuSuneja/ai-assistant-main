const mongoose = require("mongoose");

const challengeQuestionSchema = new mongoose.Schema(
  {
    questionText: { type: String, required: true },
    expectedFocus: { type: String, default: "" },
    maxPoints: { type: Number, default: 25 },
  },
  { _id: false }
);

const challengeSchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true },
  description: { type: String, required: true },
  category: {
    type: String,
    enum: ["HR", "Technical", "Aptitude", "Domain-Specific"],
    required: true,
  },
  frequency: {
    type: String,
    enum: ["daily", "weekly"],
    required: true,
  },
  periodKey: { type: String, required: true },
  difficulty: {
    type: String,
    enum: ["Easy", "Medium", "Hard"],
    default: "Medium",
  },
  questions: {
    type: [challengeQuestionSchema],
    validate: [(arr) => arr.length > 0, "Challenge must have at least 1 question"],
  },
  maxScore: { type: Number, default: 100 },
  xpReward: { type: Number, default: 100 },
  startsAt: { type: Date, required: true },
  endsAt: { type: Date, required: true },
  createdAt: { type: Date, default: Date.now },
});

challengeSchema.index({ category: 1, frequency: 1, periodKey: 1 }, { unique: true });

module.exports = mongoose.model("Challenge", challengeSchema);
