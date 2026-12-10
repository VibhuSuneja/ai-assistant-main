const mongoose = require("mongoose");

const SkillAssessmentSchema = new mongoose.Schema(
  {
    skill: { type: String, required: true, trim: true },
    rating: { type: Number, min: 1, max: 5, required: true },
  },
  { _id: false }
);

const ReadinessSnapshotSchema = new mongoose.Schema({
  overallScore: { type: Number, min: 0, max: 100, required: true },
  category: {
    type: String,
    enum: ["Placement Ready", "High Potential Candidate", "Needs Improvement"],
    required: true,
  },
  candidateTrack: {
    type: String,
    enum: ["fresher", "internship", "experienced"],
    required: true,
  },
  breakdown: {
    interviewScore: { type: Number, default: 0 },
    resumeScore: { type: Number, default: 0 },
    skillScore: { type: Number, default: 0 },
  },
  weakTechnicalAreas: { type: [String], default: [] },
  communicationGaps: { type: [String], default: [] },
  missingIndustrySkills: { type: [String], default: [] },
  roadmap: {
    technologies: { type: [String], default: [] },
    projects: { type: [String], default: [] },
    certifications: { type: [String], default: [] },
    interviewTopics: { type: [String], default: [] },
  },
  interviewsCount: { type: Number, default: 0 },
  createdAt: { type: Date, default: Date.now },
});

const ReadinessProfileSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    required: true,
    unique: true,
  },
  candidateTrack: {
    type: String,
    enum: ["fresher", "internship", "experienced"],
    default: "fresher",
  },
  resumeSnapshot: {
    summary: { type: String, default: "" },
    experienceLevel: { type: String, default: "" },
    skillsDetected: { type: [String], default: [] },
    strengths: { type: [String], default: [] },
    recommendedDomains: {
      type: [
        {
          label: String,
          reason: String,
          confidence: Number,
        },
      ],
      default: [],
    },
    updatedAt: { type: Date },
  },
  skillAssessments: { type: [SkillAssessmentSchema], default: [] },
  snapshots: { type: [ReadinessSnapshotSchema], default: [] },
  updatedAt: { type: Date, default: Date.now },
});

module.exports = mongoose.model("ReadinessProfile", ReadinessProfileSchema);
