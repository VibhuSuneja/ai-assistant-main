const READINESS_CONFIG = {
  weights: {
    interview: 0.5,
    resume: 0.25,
    skills: 0.25,
  },
  thresholds: {
    placementReady: 80,
    highPotential: 65,
  },
  trackGuidance: {
    fresher:
      "Focus on core CS fundamentals (DSA, OOP, DBMS), 2-3 solid full-stack or domain projects, and entry-level technical interview readiness.",
    internship:
      "Focus on foundational problem-solving, clean Git/GitHub portfolio projects, quick-start frameworks, and demonstrating eagerness to learn.",
    experienced:
      "Focus on system design, scalability trade-offs, production architecture, leadership/ownership stories, and advanced domain mastery.",
  },
};

/**
 * Calculate component scores (0..100) and weighted overall readiness score.
 */
function calculateComponentScores(profile, interviews = [], config = READINESS_CONFIG) {
  // 1. Interview Score
  let interviewScore = 0;
  let hasInterview = false;
  if (interviews.length > 0) {
    hasInterview = true;
    const avgScore =
      interviews.reduce((sum, i) => sum + (Number(i.score) || 0), 0) /
      interviews.length;

    // Bonus/penalty for recent adaptive difficulty progression (up to +/- 8 pts)
    const latest = interviews[0];
    const diffBonus = latest?.currentDifficulty
      ? (latest.currentDifficulty - 2) * 3
      : 0;
    interviewScore = Math.min(100, Math.max(0, Math.round(avgScore + diffBonus)));
  }

  // 2. Resume Score
  let resumeScore = 0;
  let hasResume = false;
  const resume = profile?.resumeSnapshot;
  if (resume && (resume.skillsDetected?.length > 0 || resume.summary)) {
    hasResume = true;
    const skillsPts = Math.min(50, (resume.skillsDetected?.length || 0) * 5);
    const strengthsPts = Math.min(30, (resume.strengths?.length || 0) * 10);
    const levelPts =
      resume.experienceLevel === "Senior"
        ? 20
        : resume.experienceLevel === "Mid"
          ? 15
          : 12;
    resumeScore = Math.min(100, skillsPts + strengthsPts + levelPts);
  }

  // 3. Skill Assessment Score
  let skillScore = 0;
  let hasSkills = false;
  const assessments = profile?.skillAssessments || [];
  if (assessments.length > 0) {
    hasSkills = true;
    const avgRating =
      assessments.reduce((sum, s) => sum + (Number(s.rating) || 0), 0) /
      assessments.length;
    skillScore = Math.min(100, Math.max(0, Math.round((avgRating / 5) * 100)));
  }

  // Normalize weights across available data sources
  const active = [];
  if (hasInterview) active.push({ score: interviewScore, weight: config.weights.interview });
  if (hasResume) active.push({ score: resumeScore, weight: config.weights.resume });
  if (hasSkills) active.push({ score: skillScore, weight: config.weights.skills });

  let overallScore = 0;
  if (active.length > 0) {
    const totalWeight = active.reduce((sum, a) => sum + a.weight, 0);
    overallScore = Math.round(
      active.reduce((sum, a) => sum + a.score * (a.weight / totalWeight), 0)
    );
  }

  return {
    overallScore,
    breakdown: {
      interviewScore,
      resumeScore,
      skillScore,
    },
  };
}

/**
 * Classify candidate using configurable scoring thresholds.
 */
function classifyCandidate(overallScore, config = READINESS_CONFIG) {
  if (overallScore >= config.thresholds.placementReady) {
    return "Placement Ready";
  }
  if (overallScore >= config.thresholds.highPotential) {
    return "High Potential Candidate";
  }
  return "Needs Improvement";
}

module.exports = {
  READINESS_CONFIG,
  calculateComponentScores,
  classifyCandidate,
};
