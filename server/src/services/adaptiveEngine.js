const SKIP_PATTERNS = [
  /^skip$/i,
  /^pass$/i,
  /^next$/i,
  /^i\s*(don'?t|do not)\s*know\.?$/i,
  /^no\s*idea\.?$/i,
];

/**
 * Normalize text for duplicate/similarity comparison.
 */
function normalizeText(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Detect whether the candidate intentionally skipped or gave an empty answer.
 */
function isSkippedAnswer(answer) {
  const trimmed = String(answer || "").trim();
  if (!trimmed) return true;
  return SKIP_PATTERNS.some((pattern) => pattern.test(trimmed));
}

/**
 * Detect whether the candidate's answer is a near-duplicate of a prior answer.
 */
function isRepeatedAnswer(answer, previousAnswers = []) {
  const norm = normalizeText(answer);
  if (!norm || norm.length < 12) return false;

  const tokensA = new Set(norm.split(" "));
  for (const prev of previousAnswers) {
    const normPrev = normalizeText(prev);
    if (!normPrev) continue;
    if (norm === normPrev) return true;

    const tokensB = new Set(normPrev.split(" "));
    let intersection = 0;
    for (const t of tokensA) {
      if (tokensB.has(t)) intersection++;
    }
    const union = new Set([...tokensA, ...tokensB]).size;
    if (union > 0 && intersection / union >= 0.8) {
      return true;
    }
  }
  return false;
}

/**
 * Compute next difficulty (1..5) and decision based on score (0..10) and status.
 */
function computeNextDifficulty(currentDifficulty, score, status) {
  const current = Math.min(5, Math.max(1, Number(currentDifficulty) || 2));

  if (status === "skipped" || score < 5) {
    return {
      nextDifficulty: Math.max(1, current - 1),
      decision: "decrease",
    };
  }
  if (score >= 8) {
    return {
      nextDifficulty: Math.min(5, current + 1),
      decision: "increase",
    };
  }
  return {
    nextDifficulty: current,
    decision: "maintain",
  };
}

/**
 * Wrap untrusted candidate text in delimiters to mitigate prompt injection.
 */
function sanitizeForPrompt(text, maxLength = 3000) {
  const cleaned = String(text || "")
    .slice(0, maxLength)
    .replace(/<\/?candidate_answer>/gi, "");
  return `<candidate_answer>\n${cleaned}\n</candidate_answer>`;
}

/**
 * Safely parse JSON from an LLM response, stripping markdown code fences if present.
 */
function parseJsonSafely(raw) {
  if (!raw) return null;
  const cleaned = String(raw)
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/```\s*$/i, "")
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (!match) return null;
    try {
      return JSON.parse(match[0]);
    } catch {
      return null;
    }
  }
}

module.exports = {
  isSkippedAnswer,
  isRepeatedAnswer,
  computeNextDifficulty,
  sanitizeForPrompt,
  parseJsonSafely,
};
