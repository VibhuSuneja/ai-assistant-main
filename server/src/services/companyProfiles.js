const COMPANY_PROFILES = {
  Google: {
    id: "Google",
    name: "Google",
    type: "Product / FAANG",
    startingDifficulty: 3,
    passingBar: 80,
    interviewStyle:
      "Rigorous, analytical, and edge-case driven. Expects optimal time/space complexity, clean abstractions, and deep understanding of internals.",
    questionPatterns:
      "Focus on algorithmic depth, system scalability, performance bottlenecks, and edge-case handling.",
    evaluationCriteria:
      "Technical precision, algorithmic complexity awareness, edge-case coverage, and structured reasoning.",
  },
  Amazon: {
    id: "Amazon",
    name: "Amazon",
    type: "Product / FAANG",
    startingDifficulty: 3,
    passingBar: 80,
    interviewStyle:
      "Practical, ownership-oriented, and scale-focused. Balances distributed systems/architecture with Leadership Principles (Ownership, Customer Obsession, Dive Deep).",
    questionPatterns:
      "Focus on scalable system design, fault tolerance, operational trade-offs, and real-world production debugging.",
    evaluationCriteria:
      "System reliability thinking, ownership mindset, trade-off justification, and measurable impact.",
  },
  Microsoft: {
    id: "Microsoft",
    name: "Microsoft",
    type: "Product / Enterprise",
    startingDifficulty: 3,
    passingBar: 78,
    interviewStyle:
      "Collaborative, structured, and design-oriented. Probes clarity of thought, maintainability, and API/architecture design.",
    questionPatterns:
      "Focus on clean code design, data structures, concurrency/async patterns, and extensible architecture.",
    evaluationCriteria:
      "Code clarity, architectural soundness, collaborative problem-solving, and edge-case awareness.",
  },
  TCS: {
    id: "TCS",
    name: "TCS",
    type: "Service / Enterprise",
    startingDifficulty: 2,
    passingBar: 65,
    interviewStyle:
      "Structured and fundamentals-focused. Evaluates core computer science concepts, project explanations, and clear communication.",
    questionPatterns:
      "Focus on OOP, DBMS/SQL, core language syntax, basic data structures, and past academic/project experience.",
    evaluationCriteria:
      "Conceptual clarity on fundamentals, accurate syntax, and clear, confident communication.",
  },
  Infosys: {
    id: "Infosys",
    name: "Infosys",
    type: "Service / Enterprise",
    startingDifficulty: 2,
    passingBar: 65,
    interviewStyle:
      "Supportive, foundational, and logic-oriented. Tests core programming concepts, SDLC awareness, and adaptability.",
    questionPatterns:
      "Focus on foundational programming logic, database basics, debugging scenarios, and team/project workflows.",
    evaluationCriteria:
      "Logical reasoning, foundational accuracy, willingness to learn, and structured explanation.",
  },
  Startup: {
    id: "Startup",
    name: "High-Growth Startup",
    type: "Startup",
    startingDifficulty: 2,
    passingBar: 75,
    interviewStyle:
      "Fast-paced, pragmatic, and product-minded. Emphasizes shipping end-to-end features, debugging real bugs, and ownership.",
    questionPatterns:
      "Focus on practical problem-solving, full-stack trade-offs, project deep dives, and rapid iteration.",
    evaluationCriteria:
      "Pragmatism, end-to-end product thinking, debugging speed, and hands-on execution.",
  },
  General: {
    id: "General",
    name: "General",
    type: "Standard",
    startingDifficulty: 2,
    passingBar: 70,
    interviewStyle:
      "Balanced technical interview covering core concepts, practical usage, and problem-solving.",
    questionPatterns:
      "Focus on domain fundamentals, practical scenarios, and clear technical communication.",
    evaluationCriteria:
      "Technical accuracy, clarity of explanation, and problem-solving approach.",
  },
};

function getCompanyProfile(companyName) {
  if (!companyName || typeof companyName !== "string") {
    return COMPANY_PROFILES.General;
  }
  const key = Object.keys(COMPANY_PROFILES).find(
    (k) => k.toLowerCase() === companyName.trim().toLowerCase()
  );
  return key ? COMPANY_PROFILES[key] : COMPANY_PROFILES.General;
}

function listCompanyProfiles() {
  return Object.values(COMPANY_PROFILES).map(
    ({ id, name, type, startingDifficulty, passingBar, interviewStyle }) => ({
      id,
      name,
      type,
      startingDifficulty,
      passingBar,
      interviewStyle,
    })
  );
}

module.exports = {
  COMPANY_PROFILES,
  getCompanyProfile,
  listCompanyProfiles,
};
