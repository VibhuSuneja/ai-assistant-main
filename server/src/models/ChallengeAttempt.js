const mongoose = require("mongoose");

const answerEvaluationSchema = new mongoose.Schema(
  {
    questionIndex: { type: Number, required: true },
    answerText: { type: String, default: "" },
    score: { type: Number, required: true, min: 0, max: 100 },
    feedback: { type: String, default: "" },
  },
  { _id: false }
);

const challengeAttemptSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    required: true,
  },
  challengeId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Challenge",
    required: true,
  },
  answers: { type: [answerEvaluationSchema], default: [] },
  totalScore: { type: Number, required: true, min: 0, max: 100 },
  xpEarned: { type: Number, required: true, min: 0 },
  timeTakenSeconds: { type: Number, default: 0 },
  overallFeedback: { type: String, default: "" },
  completedAt: { type: Date, default: Date.now },
});

challengeAttemptSchema.index({ userId: 1, challengeId: 1 }, { unique: true });
challengeAttemptSchema.index({ challengeId: 1, totalScore: -1, timeTakenSeconds: 1 });

module.exports = mongoose.model("ChallengeAttempt", challengeAttemptSchema);
