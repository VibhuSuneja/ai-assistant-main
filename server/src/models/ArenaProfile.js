const mongoose = require("mongoose");

const badgeSchema = new mongoose.Schema(
  {
    id: { type: String, required: true },
    name: { type: String, required: true },
    description: { type: String, required: true },
    icon: { type: String, default: "award" },
    earnedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const rankingHistorySchema = new mongoose.Schema(
  {
    date: { type: Date, default: Date.now },
    points: { type: Number, required: true },
    score: { type: Number, required: true },
    category: { type: String, required: true },
    challengeTitle: { type: String, required: true },
    rankPosition: { type: Number, default: 0 },
  },
  { _id: false }
);

const categoryStatSchema = new mongoose.Schema(
  {
    completed: { type: Number, default: 0 },
    totalScore: { type: Number, default: 0 },
  },
  { _id: false }
);

const arenaProfileSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    required: true,
    unique: true,
  },
  totalPoints: { type: Number, default: 0, min: 0 },
  rankTier: {
    type: String,
    enum: ["Bronze", "Silver", "Gold", "Platinum", "Diamond", "Grandmaster"],
    default: "Bronze",
  },
  currentStreak: { type: Number, default: 0, min: 0 },
  longestStreak: { type: Number, default: 0, min: 0 },
  lastCompletedDate: { type: String, default: null }, // YYYY-MM-DD UTC
  badges: { type: [badgeSchema], default: [] },
  rankingHistory: { type: [rankingHistorySchema], default: [] },
  stats: {
    totalCompleted: { type: Number, default: 0 },
    averageScore: { type: Number, default: 0 },
    bestScore: { type: Number, default: 0 },
    categoryStats: {
      HR: { type: categoryStatSchema, default: () => ({}) },
      Technical: { type: categoryStatSchema, default: () => ({}) },
      Aptitude: { type: categoryStatSchema, default: () => ({}) },
      "Domain-Specific": { type: categoryStatSchema, default: () => ({}) },
    },
  },
  updatedAt: { type: Date, default: Date.now },
});

arenaProfileSchema.index({ totalPoints: -1 });

module.exports = mongoose.model("ArenaProfile", arenaProfileSchema);
