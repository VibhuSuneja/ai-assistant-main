const Groq = require("groq-sdk");
const { sanitizeForPrompt, parseJsonSafely } = require("./adaptiveEngine.js");

const groq = new Groq({
  apiKey: process.env.GROQ_API_KEY || "missing-key",
});

const MODEL = "openai/gpt-oss-20b";
const CATEGORIES = ["HR", "Technical", "Aptitude", "Domain-Specific"];
const FREQUENCIES = ["daily", "weekly"];

const RANK_TIERS = [
  { name: "Bronze", minPoints: 0 },
  { name: "Silver", minPoints: 250 },
  { name: "Gold", minPoints: 600 },
  { name: "Platinum", minPoints: 1200 },
  { name: "Diamond", minPoints: 2000 },
  { name: "Grandmaster", minPoints: 3500 },
];

const computeRankTier = (points = 0) => {
  let tier = "Bronze";
  for (const t of RANK_TIERS) {
    if (points >= t.minPoints) {
      tier = t.name;
    }
  }
  return tier;
};

const getDailyPeriodKey = (date = new Date()) => {
  return date.toISOString().slice(0, 10);
};

const getWeeklyPeriodKey = (date = new Date()) => {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((d - yearStart) / 86400000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;
};

const getPeriodWindow = (frequency, date = new Date()) => {
  if (frequency === "daily") {
    const startsAt = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), 0, 0, 0));
    const endsAt = new Date(startsAt.getTime() + 24 * 60 * 60 * 1000 - 1);
    return { periodKey: getDailyPeriodKey(date), startsAt, endsAt };
  }
  // weekly: Monday 00:00 UTC to Sunday 23:59:59 UTC
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = d.getUTCDay() || 7;
  const startsAt = new Date(d.getTime() - (day - 1) * 86400000);
  const endsAt = new Date(startsAt.getTime() + 7 * 86400000 - 1);
  return { periodKey: getWeeklyPeriodKey(date), startsAt, endsAt };
};

const FALLBACK_CHALLENGES = {
  HR: {
    title: "Behavioral Leadership & Conflict Resolution",
    description: "Demonstrate structured STAR responses for workplace collaboration and ownership.",
    difficulty: "Medium",
    questions: [
      {
        questionText: "Tell me about a time you disagreed with a teammate or manager on a technical or project decision. How did you handle it?",
        expectedFocus: "STAR method, active listening, data-driven compromise, outcome",
        maxPoints: 34,
      },
      {
        questionText: "Describe a situation where you had to deliver under a tight deadline with changing requirements.",
        expectedFocus: "Prioritization, stakeholder communication, adaptability, measurable result",
        maxPoints: 33,
      },
      {
        questionText: "What is the most constructive piece of feedback you have received, and how did you apply it?",
        expectedFocus: "Self-awareness, growth mindset, concrete behavioral change",
        maxPoints: 33,
      },
    ],
  },
  Technical: {
    title: "Core Systems, Algorithms & Debugging",
    description: "Solve practical engineering problems covering complexity, concurrency, and API design.",
    difficulty: "Medium",
    questions: [
      {
        questionText: "Explain how you would design a rate limiter for a public REST API. What data structures and trade-offs would you consider?",
        expectedFocus: "Token bucket/sliding window, Redis/distributed state, time/space complexity",
        maxPoints: 34,
      },
      {
        questionText: "A production database query suddenly degrades from 20ms to 4s. Walk through your systematic debugging process.",
        expectedFocus: "EXPLAIN ANALYZE, indexing, lock contention, connection pooling, N+1 queries",
        maxPoints: 33,
      },
      {
        questionText: "Compare optimistic vs pessimistic locking and give a concrete scenario where each is preferred.",
        expectedFocus: "Concurrency control, version columns, row locks, contention trade-offs",
        maxPoints: 33,
      },
    ],
  },
  Aptitude: {
    title: "Quantitative & Logical Reasoning Sprint",
    description: "Sharpen analytical thinking with probability, estimation, and logical deduction.",
    difficulty: "Medium",
    questions: [
      {
        questionText: "A server cluster has 3 independent nodes, each with 90% uptime. What is the probability that at least one node is up? Show your reasoning.",
        expectedFocus: "Complement rule: 1 - (0.1)^3 = 0.999 (99.9%)",
        maxPoints: 34,
      },
      {
        questionText: "You have 8 identical-looking coins, one of which is slightly heavier. Using a balance scale, what is the minimum number of weighings needed to guarantee finding the heavier coin, and how?",
        expectedFocus: "2 weighings: split 3-3-2, then 1-1-1 or 1-1",
        maxPoints: 33,
      },
      {
        questionText: "Estimate the number of daily API requests a mid-sized ride-sharing app handles in a city of 2 million people. State your assumptions clearly.",
        expectedFocus: "Structured Fermi estimation, active users, rides/day, polling/heartbeat calls",
        maxPoints: 33,
      },
    ],
  },
  "Domain-Specific": {
    title: "Full-Stack & Cloud Architecture Round",
    description: "Apply domain expertise to security, scalability, and modern web architecture.",
    difficulty: "Hard",
    questions: [
      {
        questionText: "How do you secure a JWT-based authentication flow against XSS and CSRF attacks in a modern web application?",
        expectedFocus: "HttpOnly cookies, SameSite, short-lived access tokens, refresh rotation, CSP",
        maxPoints: 34,
      },
      {
        questionText: "Design a notification service that must deliver real-time in-app alerts and fallback emails reliably without duplicate sends.",
        expectedFocus: "Idempotency keys, message queues, dead-letter queues, WebSockets/SSE",
        maxPoints: 33,
      },
      {
        questionText: "Explain how caching layers (CDN, application cache, DB cache) interact and how you prevent cache stampedes.",
        expectedFocus: "TTL jitter, mutex/singleflight, stale-while-revalidate, cache invalidation",
        maxPoints: 33,
      },
    ],
  },
};

const generateChallengeData = async (category, frequency) => {
  const difficulty = frequency === "weekly" ? "Hard" : "Medium";
  const xpReward = frequency === "weekly" ? 200 : 100;

  if (!process.env.GROQ_API_KEY) {
    const fb = FALLBACK_CHALLENGES[category] || FALLBACK_CHALLENGES.Technical;
    return { ...fb, difficulty, xpReward };
  }

  try {
    const prompt = `Generate a ${frequency} interview challenge for the "${category}" category.
Difficulty: ${difficulty}.
Return ONLY valid JSON with this exact structure:
{
  "title": "Concise engaging challenge title",
  "description": "1-2 sentence overview of what the candidate will be tested on",
  "questions": [
    {
      "questionText": "Clear interview question",
      "expectedFocus": "Key concepts or rubric points expected in a strong answer",
      "maxPoints": 34
    },
    {
      "questionText": "Second interview question",
      "expectedFocus": "Key concepts expected",
      "maxPoints": 33
    },
    {
      "questionText": "Third interview question",
      "expectedFocus": "Key concepts expected",
      "maxPoints": 33
    }
  ]
}`;

    const completion = await groq.chat.completions.create({
      model: MODEL,
      messages: [
        { role: "system", content: "You are an expert technical and behavioral interview designer. Output strictly valid JSON." },
        { role: "user", content: prompt },
      ],
      temperature: 0.7,
      max_tokens: 900,
    });

    const raw = completion.choices?.[0]?.message?.content || "";
    const parsed = parseJsonSafely(raw);

    if (
      parsed &&
      typeof parsed.title === "string" &&
      typeof parsed.description === "string" &&
      Array.isArray(parsed.questions) &&
      parsed.questions.length >= 2
    ) {
      const questions = parsed.questions.slice(0, 4).map((q, idx) => ({
        questionText: String(q.questionText || "").trim(),
        expectedFocus: String(q.expectedFocus || "").trim(),
        maxPoints: Number(q.maxPoints) || (idx === 0 ? 34 : 33),
      }));
      return {
        title: parsed.title.trim(),
        description: parsed.description.trim(),
        difficulty,
        xpReward,
        questions,
      };
    }
  } catch (err) {
    console.warn(`[Arena] Groq generation failed for ${category}/${frequency}, using fallback:`, err.message);
  }

  const fb = FALLBACK_CHALLENGES[category] || FALLBACK_CHALLENGES.Technical;
  return { ...fb, difficulty, xpReward };
};

const fallbackEvaluateAnswers = (challenge, answers) => {
  const evaluations = challenge.questions.map((q, idx) => {
    const ansObj = answers.find((a) => Number(a.questionIndex) === idx);
    const text = (ansObj?.answerText || "").trim();
    const wordCount = text ? text.split(/\s+/).length : 0;

    let score = 0;
    let feedback = "No answer provided.";
    if (wordCount >= 40) {
      score = 82;
      feedback = "Well-structured and detailed response covering key points.";
    } else if (wordCount >= 15) {
      score = 65;
      feedback = "Good start; adding concrete examples or deeper technical trade-offs would strengthen this.";
    } else if (wordCount > 0) {
      score = 40;
      feedback = "Brief response. Expand with specific reasoning and structured examples.";
    }

    return {
      questionIndex: idx,
      answerText: text,
      score,
      feedback,
    };
  });

  const totalScore = Math.round(
    evaluations.reduce((sum, e) => sum + e.score, 0) / Math.max(1, evaluations.length)
  );

  return {
    evaluations,
    totalScore,
    overallFeedback:
      totalScore >= 80
        ? "Strong performance across the challenge!"
        : totalScore >= 60
        ? "Solid effort. Review the per-question feedback to sharpen your answers."
        : "Keep practicing! Focus on structured, detailed explanations.",
  };
};

const evaluateChallengeSubmission = async (challenge, answers) => {
  if (!process.env.GROQ_API_KEY) {
    return fallbackEvaluateAnswers(challenge, answers);
  }

  try {
    const qaPairs = challenge.questions.map((q, idx) => {
      const ansObj = answers.find((a) => Number(a.questionIndex) === idx);
      const safeAns = sanitizeForPrompt(ansObj?.answerText || "(No answer provided)");
      return `Question ${idx + 1}: ${q.questionText}\nExpected Focus: ${q.expectedFocus}\nCandidate Answer: ${safeAns}`;
    });

    const prompt = `Evaluate this candidate's ${challenge.category} (${challenge.frequency}) challenge submission.
${qaPairs.join("\n\n")}

Return ONLY valid JSON:
{
  "evaluations": [
    { "questionIndex": 0, "score": 0-100, "feedback": "1-2 sentence constructive feedback" }
  ],
  "overallFeedback": "2 sentence overall summary"
}`;

    const completion = await groq.chat.completions.create({
      model: MODEL,
      messages: [
        { role: "system", content: "You are a fair, rigorous interview evaluator. Output strictly valid JSON." },
        { role: "user", content: prompt },
      ],
      temperature: 0.3,
      max_tokens: 900,
    });

    const raw = completion.choices?.[0]?.message?.content || "";
    const parsed = parseJsonSafely(raw);

    if (parsed && Array.isArray(parsed.evaluations) && parsed.evaluations.length > 0) {
      const evaluations = challenge.questions.map((_, idx) => {
        const ansObj = answers.find((a) => Number(a.questionIndex) === idx);
        const evalItem = parsed.evaluations.find((e) => Number(e.questionIndex) === idx) || {};
        const clampedScore = Math.max(0, Math.min(100, Math.round(Number(evalItem.score) || 0)));
        return {
          questionIndex: idx,
          answerText: (ansObj?.answerText || "").trim(),
          score: clampedScore,
          feedback: String(evalItem.feedback || "Evaluated.").trim(),
        };
      });

      const totalScore = Math.round(
        evaluations.reduce((sum, e) => sum + e.score, 0) / Math.max(1, evaluations.length)
      );

      return {
        evaluations,
        totalScore,
        overallFeedback: String(parsed.overallFeedback || "Challenge completed.").trim(),
      };
    }
  } catch (err) {
    console.warn("[Arena] Groq evaluation failed, using fallback:", err.message);
  }

  return fallbackEvaluateAnswers(challenge, answers);
};

const updateStreak = (profile, dateOrStr = getDailyPeriodKey()) => {
  const todayStr = dateOrStr instanceof Date ? getDailyPeriodKey(dateOrStr) : String(dateOrStr);
  if (!profile.lastCompletedDate) {
    profile.currentStreak = 1;
  } else if (profile.lastCompletedDate === todayStr) {
    // Already completed a challenge today; keep current streak
  } else {
    const last = new Date(`${profile.lastCompletedDate}T00:00:00Z`);
    const today = new Date(`${todayStr}T00:00:00Z`);
    const diffDays = Math.round((today - last) / 86400000);
    if (diffDays === 1) {
      profile.currentStreak += 1;
    } else {
      profile.currentStreak = 1;
    }
  }
  profile.lastCompletedDate = todayStr;
  if (profile.currentStreak > profile.longestStreak) {
    profile.longestStreak = profile.currentStreak;
  }
};

const evaluateBadges = (profile, totalScore) => {
  const existingIds = new Set(profile.badges.map((b) => b.id));
  const newlyEarned = [];

  const award = (id, name, description, icon) => {
    if (!existingIds.has(id)) {
      const badge = { id, name, description, icon, earnedAt: new Date() };
      profile.badges.push(badge);
      newlyEarned.push(badge);
      existingIds.add(id);
    }
  };

  if (profile.stats.totalCompleted >= 1) {
    award("first_blood", "First Blood", "Completed your first Peer Arena challenge", "zap");
  }
  if (profile.stats.totalCompleted >= 5) {
    award("arena_veteran", "Arena Veteran", "Completed 5 Peer Arena challenges", "shield");
  }
  if (profile.stats.totalCompleted >= 15) {
    award("arena_legend", "Arena Legend", "Completed 15 Peer Arena challenges", "crown");
  }
  if (totalScore >= 90) {
    award("sharp_shooter", "Sharp Shooter", "Scored 90+ on a challenge", "target");
  }
  if (profile.currentStreak >= 3) {
    award("streak_3", "On Fire", "Maintained a 3-day challenge streak", "flame");
  }
  if (profile.currentStreak >= 7) {
    award("streak_7", "Unstoppable", "Maintained a 7-day challenge streak", "sparkles");
  }

  const allCategoriesCompleted = CATEGORIES.every(
    (cat) => (profile.stats.categoryStats?.[cat]?.completed || 0) >= 1
  );
  if (allCategoriesCompleted) {
    award("all_rounder", "All-Rounder", "Completed at least one challenge in every category", "award");
  }

  return newlyEarned;
};

module.exports = {
  CATEGORIES,
  FREQUENCIES,
  RANK_TIERS,
  computeRankTier,
  getDailyPeriodKey,
  getWeeklyPeriodKey,
  getPeriodWindow,
  generateChallengeData,
  evaluateChallengeSubmission,
  updateStreak,
  evaluateBadges,
};
