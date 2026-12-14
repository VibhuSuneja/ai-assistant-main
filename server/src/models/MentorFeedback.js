const mongoose = require("mongoose");

const mentorFeedbackSchema = new mongoose.Schema(
  {
    mentorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    studentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    interviewId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Interview",
      default: null,
    },
    rating: {
      type: Number,
      required: true,
      min: 1,
      max: 5,
    },
    comment: {
      type: String,
      required: true,
      trim: true,
      maxlength: 2000,
    },
    strengths: {
      type: [String],
      default: [],
    },
    improvements: {
      type: [String],
      default: [],
    },
    actionItems: {
      type: [String],
      default: [],
    },
  },
  { timestamps: true }
);

mentorFeedbackSchema.index({ studentId: 1, createdAt: -1 });
mentorFeedbackSchema.index({ mentorId: 1, createdAt: -1 });

module.exports =
  mongoose.models.MentorFeedback ||
  mongoose.model("MentorFeedback", mentorFeedbackSchema);
