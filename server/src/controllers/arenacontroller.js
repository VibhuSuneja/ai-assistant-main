const mongoose = require("mongoose");
const Challenge = require("../models/Challenge.js");
const ChallengeAttempt = require("../models/ChallengeAttempt.js");
const ArenaProfile = require("../models/ArenaProfile.js");
const {
  CATEGORIES,
  FREQUENCIES,
  RANK_TIERS,
  computeRankTier,
  getPeriodWindow,
  generateChallengeData,
  evaluateChallengeSubmission,
  updateStreak,
  evaluateBadges,
} = require("../services/arenaService.js");

const ensureProfile = async (userId) => {
  let profile = await ArenaProfile.findOne({ userId });
  if (!profile) {
    profile = await ArenaProfile.create({ userId });
  }
  return profile;
};

const ensureActiveChallenges = async () => {
  const now = new Date();
  const tasks = [];

  for (const frequency of FREQUENCIES) {
    const { periodKey, startsAt, endsAt } = getPeriodWindow(frequency, now);
    for (const category of CATEGORIES) {
      tasks.push(
        (async () => {
          let challenge = await Challenge.findOne({ category, frequency, periodKey });
          if (!challenge) {
            const generated = await generateChallengeData(category, frequency);
            try {
              challenge = await Challenge.create({
                ...generated,
                category,
                frequency,
                periodKey,
                startsAt,
                endsAt,
              });
            } catch (err) {
              if (err.code === 11000) {
                challenge = await Challenge.findOne({ category, frequency, periodKey });
              } else {
                throw err;
              }
            }
          }
          return challenge;
        })()
      );
    }
  }

  return Promise.all(tasks);
};

// ── GET /api/arena/challenges ─────────────────────────────
const getActiveChallenges = async (req, res) => {
  try {
    const { category, frequency } = req.query;
    const allActive = await ensureActiveChallenges();

    const filtered = allActive.filter((c) => {
      if (category && category !== "All" && c.category !== category) return false;
      if (frequency && frequency !== "all" && c.frequency !== frequency) return false;
      return true;
    });

    const challengeIds = filtered.map((c) => c._id);
    const attempts = await ChallengeAttempt.find({
      userId: req.userId,
      challengeId: { $in: challengeIds },
    }).lean();

    const attemptMap = new Map(attempts.map((a) => [String(a.challengeId), a]));

    const result = filtered.map((c) => {
      const attempt = attemptMap.get(String(c._id));
      return {
        _id: c._id,
        title: c.title,
        description: c.description,
        category: c.category,
        frequency: c.frequency,
        periodKey: c.periodKey,
        difficulty: c.difficulty,
        questionCount: c.questions.length,
        maxScore: c.maxScore,
        xpReward: c.xpReward,
        startsAt: c.startsAt,
        endsAt: c.endsAt,
        completed: Boolean(attempt),
        userAttempt: attempt
          ? {
              totalScore: attempt.totalScore,
              xpEarned: attempt.xpEarned,
              completedAt: attempt.completedAt,
            }
          : null,
      };
    });

    res.json({ challenges: result });
  } catch (err) {
    console.error("getActiveChallenges error:", err);
    res.status(500).json({ message: "Failed to load active challenges" });
  }
};

// ── GET /api/arena/challenges/:id ─────────────────────────
const getChallengeById = async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: "Invalid challenge ID" });
    }

    const challenge = await Challenge.findById(id).lean();
    if (!challenge) {
      return res.status(404).json({ message: "Challenge not found" });
    }

    const attempt = await ChallengeAttempt.findOne({
      userId: req.userId,
      challengeId: id,
    }).lean();

    const sanitizedQuestions = challenge.questions.map((q) => ({
      questionText: q.questionText,
      maxPoints: q.maxPoints,
      ...(attempt ? { expectedFocus: q.expectedFocus } : {}),
    }));

    res.json({
      challenge: {
        ...challenge,
        questions: sanitizedQuestions,
      },
      attempt: attempt || null,
    });
  } catch (err) {
    console.error("getChallengeById error:", err);
    res.status(500).json({ message: "Failed to load challenge" });
  }
};

// ── POST /api/arena/challenges/:id/submit ─────────────────
const submitChallenge = async (req, res) => {
  try {
    const { id } = req.params;
    const { answers, timeTakenSeconds = 0 } = req.body;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: "Invalid challenge ID" });
    }

    if (!Array.isArray(answers) || answers.length === 0) {
      return res.status(400).json({ message: "Answers array is required" });
    }

    const challenge = await Challenge.findById(id);
    if (!challenge) {
      return res.status(404).json({ message: "Challenge not found" });
    }

    const existingAttempt = await ChallengeAttempt.findOne({
      userId: req.userId,
      challengeId: id,
    });
    if (existingAttempt) {
      return res.status(409).json({
        message: "You have already completed this challenge",
        attempt: existingAttempt,
      });
    }

    const { evaluations, totalScore, overallFeedback } = await evaluateChallengeSubmission(
      challenge,
      answers
    );

    const xpEarned = Math.round(challenge.xpReward * (0.4 + 0.6 * (totalScore / 100)));

    const attempt = await ChallengeAttempt.create({
      userId: req.userId,
      challengeId: challenge._id,
      answers: evaluations,
      totalScore,
      xpEarned,
      timeTakenSeconds: Math.max(0, Number(timeTakenSeconds) || 0),
      overallFeedback,
    });

    const profile = await ensureProfile(req.userId);
    profile.totalPoints += xpEarned;
    profile.rankTier = computeRankTier(profile.totalPoints);
    updateStreak(profile);

    // Update stats
    const prevTotal = profile.stats.totalCompleted || 0;
    const prevAvg = profile.stats.averageScore || 0;
    profile.stats.totalCompleted = prevTotal + 1;
    profile.stats.averageScore = Math.round(
      (prevAvg * prevTotal + totalScore) / profile.stats.totalCompleted
    );
    if (totalScore > (profile.stats.bestScore || 0)) {
      profile.stats.bestScore = totalScore;
    }

    if (!profile.stats.categoryStats[challenge.category]) {
      profile.stats.categoryStats[challenge.category] = { completed: 0, totalScore: 0 };
    }
    profile.stats.categoryStats[challenge.category].completed += 1;
    profile.stats.categoryStats[challenge.category].totalScore += totalScore;

    const newlyEarnedBadges = evaluateBadges(profile, totalScore);

    // Compute current rank position
    const higherCount = await ArenaProfile.countDocuments({
      totalPoints: { $gt: profile.totalPoints },
    });
    const rankPosition = higherCount + 1;

    profile.rankingHistory.push({
      date: new Date(),
      points: profile.totalPoints,
      score: totalScore,
      category: challenge.category,
      challengeTitle: challenge.title,
      rankPosition,
    });
    if (profile.rankingHistory.length > 30) {
      profile.rankingHistory = profile.rankingHistory.slice(-30);
    }

    profile.updatedAt = new Date();
    await profile.save();

    res.status(201).json({
      attempt,
      profile,
      rankPosition,
      newlyEarnedBadges,
    });
  } catch (err) {
    if (err.code === 11000) {
      return res.status(409).json({
        message: "You have already completed this challenge",
      });
    }
    console.error("submitChallenge error:", err);
    res.status(500).json({ message: "Failed to submit challenge" });
  }
};

// ── GET /api/arena/leaderboard ────────────────────────────
const getLeaderboard = async (req, res) => {
  try {
    const { category = "All", challengeId } = req.query;

    if (challengeId && mongoose.Types.ObjectId.isValid(challengeId)) {
      const attempts = await ChallengeAttempt.find({ challengeId })
        .sort({ totalScore: -1, timeTakenSeconds: 1 })
        .limit(50)
        .populate("userId", "name")
        .lean();

      const leaderboard = attempts.map((a, idx) => ({
        rank: idx + 1,
        userId: a.userId?._id,
        name: a.userId?.name || "Anonymous",
        score: a.totalScore,
        xpEarned: a.xpEarned,
        timeTakenSeconds: a.timeTakenSeconds,
        isCurrentUser: String(a.userId?._id) === String(req.userId),
      }));

      return res.json({ mode: "challenge", leaderboard });
    }

    const profiles = await ArenaProfile.find({})
      .sort({ totalPoints: -1, "stats.averageScore": -1 })
      .limit(50)
      .populate("userId", "name")
      .lean();

    let leaderboard = profiles.map((p, idx) => {
      const catStat =
        category !== "All" && p.stats?.categoryStats?.[category]
          ? p.stats.categoryStats[category]
          : null;
      const catAvg =
        catStat && catStat.completed > 0
          ? Math.round(catStat.totalScore / catStat.completed)
          : 0;

      return {
        rank: idx + 1,
        userId: p.userId?._id,
        name: p.userId?.name || "Candidate",
        totalPoints: p.totalPoints,
        rankTier: p.rankTier,
        currentStreak: p.currentStreak,
        totalCompleted: catStat ? catStat.completed : p.stats?.totalCompleted || 0,
        averageScore: catStat ? catAvg : p.stats?.averageScore || 0,
        badgeCount: p.badges?.length || 0,
        isCurrentUser: String(p.userId?._id) === String(req.userId),
      };
    });

    if (category !== "All") {
      leaderboard = leaderboard
        .filter((item) => item.totalCompleted > 0)
        .sort((a, b) => b.averageScore - a.averageScore || b.totalPoints - a.totalPoints)
        .map((item, idx) => ({ ...item, rank: idx + 1 }));
    }

    const myProfile = await ensureProfile(req.userId);
    const higherCount = await ArenaProfile.countDocuments({
      totalPoints: { $gt: myProfile.totalPoints },
    });

    res.json({
      mode: "global",
      category,
      leaderboard,
      myStanding: {
        rank: higherCount + 1,
        totalPoints: myProfile.totalPoints,
        rankTier: myProfile.rankTier,
        currentStreak: myProfile.currentStreak,
      },
    });
  } catch (err) {
    console.error("getLeaderboard error:", err);
    res.status(500).json({ message: "Failed to load leaderboard" });
  }
};

// ── GET /api/arena/profile ────────────────────────────────
const getMyArenaProfile = async (req, res) => {
  try {
    const profile = await ensureProfile(req.userId);
    const higherCount = await ArenaProfile.countDocuments({
      totalPoints: { $gt: profile.totalPoints },
    });
    const totalPeers = await ArenaProfile.countDocuments({});

    const recentAttempts = await ChallengeAttempt.find({ userId: req.userId })
      .sort({ completedAt: -1 })
      .limit(10)
      .populate("challengeId", "title category frequency difficulty")
      .lean();

    res.json({
      profile,
      rankPosition: higherCount + 1,
      totalPeers: Math.max(1, totalPeers),
      tiers: RANK_TIERS,
      recentAttempts,
    });
  } catch (err) {
    console.error("getMyArenaProfile error:", err);
    res.status(500).json({ message: "Failed to load arena profile" });
  }
};

module.exports = {
  getActiveChallenges,
  getChallengeById,
  submitChallenge,
  getLeaderboard,
  getMyArenaProfile,
};
