const mongoose = require("mongoose");

const MessageSchema = new mongoose.Schema({
  role: { type: String, enum: ["ai", "user"], required: true },
  content: { type: String, required: true },
  timestamp: { type: Date, default: Date.now },
});

const TurnSchema = new mongoose.Schema({
  turnNumber: { type: Number, required: true },
  question: { type: String, required: true },
  answer: { type: String, required: true },
  topic: { type: String, default: "" },
  difficulty: { type: Number, min: 1, max: 5, required: true },
  score: { type: Number, min: 0, max: 10, required: true },
  decision: {
    type: String,
    enum: ["increase", "maintain", "decrease"],
    required: true,
  },
  status: {
    type: String,
    enum: ["answered", "skipped", "repeated"],
    default: "answered",
  },
  feedback: { type: String, default: "" },
});

const InterviewSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  domain: { type: String, required: true },
  company: { type: String, default: "General" },
  score: { type: Number, default: 0 },
  duration: { type: Number, default: 0 }, // minutes
  maxQuestions: { type: Number, default: 5 },
  questionsAnswered: { type: Number, default: 0 },
  currentDifficulty: { type: Number, min: 1, max: 5, default: 2 },
  askedQuestions: { type: [String], default: [] },
  turns: { type: [TurnSchema], default: [] },
  messages: [MessageSchema],
  feedback: { type: String, default: "" },
  finalReport: {
    overallScore: { type: Number, default: 0 },
    summary: { type: String, default: "" },
    strengths: { type: [String], default: [] },
    improvements: { type: [String], default: [] },
    skippedCount: { type: Number, default: 0 },
    repeatedCount: { type: Number, default: 0 },
    companyName: { type: String, default: "General" },
    passingBar: { type: Number, default: 70 },
    meetsCompanyStandard: { type: Boolean, default: false },
    companyFeedback: { type: String, default: "" },
  },
  isComplete: { type: Boolean, default: false },
  createdAt: { type: Date, default: Date.now },
});

module.exports = mongoose.model("Interview", InterviewSchema);
