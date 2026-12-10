const Groq = require("groq-sdk");
const Interview = require("../models/Interview.js");
const ReadinessProfile = require("../models/ReadinessProfile.js");
const { parseJsonSafely } = require("../services/adaptiveEngine.js");
const {
  READINESS_CONFIG,
  calculateComponentScores,
  classifyCandidate,
} = require("../services/readinessEngine.js");

const groq = new Groq({
  apiKey: process.env.GROQ_API_KEY,
});

const MODEL = "openai/gpt-oss-20b";
const VALID_TRACKS = ["fresher", "internship", "experienced"];

const getReadiness = async (req, res) => {
  try {
    let profile = await ReadinessProfile.findOne({ userId: req.userId });
    if (!profile) {
      profile = await ReadinessProfile.create({ userId: req.userId });
    }
    res.json({ profile, config: READINESS_CONFIG });
  } catch (err) {
    console.error("getReadiness error:", err);
    res
      .status(500)
      .json({ message: "Failed to fetch readiness profile", error: err.message });
  }
};

const updateProfile = async (req, res) => {
  try {
    const { candidateTrack, skillAssessments } = req.body;
    const update = { updatedAt: new Date() };

    if (candidateTrack !== undefined) {
      if (!VALID_TRACKS.includes(candidateTrack)) {
        return res.status(400).json({ message: "Invalid candidateTrack" });
      }
      update.candidateTrack = candidateTrack;
    }

    if (Array.isArray(skillAssessments)) {
      update.skillAssessments = skillAssessments
        .filter((s) => s && typeof s.skill === "string" && s.skill.trim())
        .slice(0, 20)
        .map((s) => ({
          skill: s.skill.trim().slice(0, 50),
          rating: Math.min(5, Math.max(1, Math.round(Number(s.rating) || 3))),
        }));
    }

    const profile = await ReadinessProfile.findOneAndUpdate(
      { userId: req.userId },
      { $set: update },
      { upsert: true, new: true }
    );

    res.json({ profile });
  } catch (err) {
    console.error("updateProfile error:", err);
    res
      .status(500)
      .json({ message: "Failed to update readiness profile", error: err.message });
  }
};

const evaluateReadiness = async (req, res) => {
  try {
    let profile = await ReadinessProfile.findOne({ userId: req.userId });
    if (!profile) {
      profile = await ReadinessProfile.create({ userId: req.userId });
    }

    const { candidateTrack, skillAssessments } = req.body || {};
    if (candidateTrack && VALID_TRACKS.includes(candidateTrack)) {
      profile.candidateTrack = candidateTrack;
    }
    if (Array.isArray(skillAssessments)) {
      profile.skillAssessments = skillAssessments
        .filter((s) => s && typeof s.skill === "string" && s.skill.trim())
        .slice(0, 20)
        .map((s) => ({
          skill: s.skill.trim().slice(0, 50),
          rating: Math.min(5, Math.max(1, Math.round(Number(s.rating) || 3))),
        }));
    }

    const interviews = await Interview.find({
      userId: req.userId,
      isComplete: true,
    })
      .sort({ createdAt: -1 })
      .limit(10);

    const { overallScore, breakdown } = calculateComponentScores(
      profile,
      interviews,
      READINESS_CONFIG
    );
    const category = classifyCandidate(overallScore, READINESS_CONFIG);
    const track = profile.candidateTrack || "fresher";

    const interviewSummary =
      interviews.length > 0
        ? interviews
            .map(
              (i) =>
                `- ${i.domain}: ${i.score}% (Difficulty ${i.currentDifficulty || 2}/5, Skipped: ${i.finalReport?.skippedCount || 0}, Improvements: ${(i.finalReport?.improvements || []).join("; ")})`
            )
            .join("\n")
        : "No completed interviews yet.";

    const resumeSummary = profile.resumeSnapshot?.summary
      ? `Level: ${profile.resumeSnapshot.experienceLevel}; Skills: ${(profile.resumeSnapshot.skillsDetected || []).join(", ")}; Summary: ${profile.resumeSnapshot.summary}`
      : "No resume uploaded yet.";

    const skillsSummary =
      profile.skillAssessments.length > 0
        ? profile.skillAssessments
            .map((s) => `${s.skill}: ${s.rating}/5`)
            .join(", ")
        : "No self-assessed skills provided.";

    const prevSnapshot =
      profile.snapshots.length > 0
        ? profile.snapshots[profile.snapshots.length - 1]
        : null;
    const historyNote = prevSnapshot
      ? `Previous evaluation: ${prevSnapshot.overallScore}% (${prevSnapshot.category}) after ${prevSnapshot.interviewsCount} interviews.`
      : "First readiness evaluation.";

    const prompt = `
You are an expert technical career advisor and placement readiness evaluator.
Candidate Track: ${track.toUpperCase()} (${READINESS_CONFIG.trackGuidance[track]})
Overall Readiness Score: ${overallScore}/100 (${category})
Breakdown: Interview=${breakdown.interviewScore}%, Resume=${breakdown.resumeScore}%, Skills=${breakdown.skillScore}%
${historyNote}

Resume Data:
${resumeSummary}

Skill Self-Assessment:
${skillsSummary}

Recent Interview Performance:
${interviewSummary}

Return ONLY valid JSON with this exact structure (no markdown or extra text):
{
  "weakTechnicalAreas": ["area 1", "area 2"],
  "communicationGaps": ["gap 1", "gap 2"],
  "missingIndustrySkills": ["skill 1", "skill 2"],
  "roadmap": {
    "technologies": ["tech 1", "tech 2", "tech 3"],
    "projects": ["project idea 1", "project idea 2"],
    "certifications": ["cert 1", "cert 2"],
    "interviewTopics": ["topic 1", "topic 2", "topic 3"]
  }
}
Tailor every recommendation specifically for a ${track} candidate.
`.trim();

    const aiResponse = await groq.chat.completions.create({
      model: MODEL,
      messages: [{ role: "user", content: prompt }],
      temperature: 0.4,
      max_tokens: 550,
    });

    const parsed = parseJsonSafely(aiResponse.choices[0]?.message?.content) || {};

    const snapshot = {
      overallScore,
      category,
      candidateTrack: track,
      breakdown,
      weakTechnicalAreas: Array.isArray(parsed.weakTechnicalAreas)
        ? parsed.weakTechnicalAreas.slice(0, 5)
        : [],
      communicationGaps: Array.isArray(parsed.communicationGaps)
        ? parsed.communicationGaps.slice(0, 5)
        : [],
      missingIndustrySkills: Array.isArray(parsed.missingIndustrySkills)
        ? parsed.missingIndustrySkills.slice(0, 5)
        : [],
      roadmap: {
        technologies: Array.isArray(parsed.roadmap?.technologies)
          ? parsed.roadmap.technologies.slice(0, 5)
          : [],
        projects: Array.isArray(parsed.roadmap?.projects)
          ? parsed.roadmap.projects.slice(0, 4)
          : [],
        certifications: Array.isArray(parsed.roadmap?.certifications)
          ? parsed.roadmap.certifications.slice(0, 4)
          : [],
        interviewTopics: Array.isArray(parsed.roadmap?.interviewTopics)
          ? parsed.roadmap.interviewTopics.slice(0, 5)
          : [],
      },
      interviewsCount: interviews.length,
      createdAt: new Date(),
    };

    profile.snapshots.push(snapshot);
    profile.updatedAt = new Date();
    await profile.save();

    res.json({
      profile,
      latestSnapshot: profile.snapshots[profile.snapshots.length - 1],
    });
  } catch (err) {
    console.error("evaluateReadiness error:", err);
    res
      .status(500)
      .json({ message: "Failed to evaluate placement readiness", error: err.message });
  }
};

module.exports = { getReadiness, updateProfile, evaluateReadiness };
