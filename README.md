# AI Mock Interview & Placement Readiness Platform

A full-stack AI-powered technical interview, resume analysis, and placement readiness platform built with **Next.js 16** (App Router, React 19, TypeScript, Tailwind CSS v4) and **Express 5 + MongoDB + Groq SDK** (`openai/gpt-oss-20b`).

---

## Table of Contents

- [Features](#-features)
- [Architecture & Project Structure](#-architecture--project-structure)
- [Engine Mechanics & Scoring Rules](#-engine-mechanics--scoring-rules)
- [REST API Reference](#-rest-api-reference)
- [Prerequisites & Environment Variables](#-prerequisites--environment-variables)
- [Running Locally](#-running-locally)
- [Troubleshooting](#-troubleshooting)

---

## Features

### 1. Adaptive Interview Engine

Simulates real technical interviews by dynamically adjusting question difficulty based on candidate responses rather than using a static question bank:

- **Dynamic Difficulty (`1–5`)**: Starts at Difficulty `2/5` and evaluates every answer in structured JSON mode to `increase`, `maintain`, or `decrease` difficulty across `5` turns.
- **Context & Follow-Up Generation**: Tracks per-turn topics, scores, feedback, and `nextFocus` in MongoDB (`Interview.turns`) to ask relevant follow-ups or pivot to foundational concepts.
- **Edge-Case Handling**:
  - **Skipped Questions**: Supports `"skip"`, `"pass"`, `"I don't know"`, empty input, or the **Skip** button—records `score: 0`, `status: "skipped"`, and lowers difficulty.
  - **Repeated Answers**: Uses normalized token overlap (Jaccard similarity `>= 0.8`) to detect copied/repeated answers and asks for elaboration without advancing the turn counter.
  - **Duplicate Question Prevention**: Passes all previously asked questions (`askedQuestions`) as a negative constraint to the LLM on every turn.
  - **Prompt Injection Defense**: Wraps candidate answers in `<candidate_answer>` delimiters (`sanitizeForPrompt`).
- **Adaptive Progression Report**: Generates a summary, strengths, areas to improve, and per-turn progression bars—shown after completing an interview and accessible anytime via the **Details** modal on the Dashboard.

### 2. AI Placement Readiness Engine

Evaluates overall job/internship readiness by combining resume insights, interview performance, and skill self-assessments:

- **Multi-Source Score (`0–100`)**: Aggregates **Interview Performance**, **Resume Analysis**, and **Skill Self-Assessment** using configurable weights.
- **Configurable Classification**: Categorizes candidates into **Placement Ready**, **High Potential Candidate**, or **Needs Improvement**.
- **Gap Analysis**: Identifies weak technical areas, communication gaps, and missing industry skills.
- **Track-Specific Personalized Roadmap**: Generates tailored recommendations for **Technologies**, **Projects**, **Certifications**, and **Interview Topics** across three tracks: `fresher`, `internship`, and `experienced`.
- **Historical Tracking**: Appends timestamped `ReadinessSnapshot` records on each evaluation so candidates can track how their readiness evolves as they complete more interviews.

### 3. Resume Analyzer

- Accepts PDF, TXT, DOC, or DOCX uploads (up to `5 MB` via Multer).
- Extracts text from PDFs using `pdfjs-dist`, analyzes skills, experience level (`Junior` / `Mid` / `Senior`), strengths, and recommended interview domains, and syncs the snapshot into `ReadinessProfile`.

---

## Architecture & Project Structure

```text
ai-assistant-main/
├── client/                                 # Next.js 16 Frontend (App Router)
│   ├── app/
│   │   ├── page.tsx                        # Landing page
│   │   ├── login/page.tsx                  # User login
│   │   ├── register/page.tsx               # User registration
│   │   ├── dashboard/page.tsx              # Dashboard (History, Resume, Placement Readiness, Details modal)
│   │   └── interview/page.tsx              # Interview page wrapper
│   ├── components/
│   │   ├── InterviewContent.tsx            # Adaptive interview chat UI, Skip button, Difficulty badge & report
│   │   ├── ReadinessPanel.tsx              # Track selector, skill ratings, gaps, roadmap & readiness history
│   │   ├── ChatContainer.tsx               # Message list renderer
│   │   ├── InputBox.tsx                    # Candidate answer input
│   │   ├── Navbar.tsx                      # Navigation bar
│   │   └── ui/                             # shadcn/ui components (button, card, input)
│   ├── context/Authcontext.tsx             # Auth state provider
│   ├── hooks/useAuth.ts                    # Auth hook
│   └── lib/
│       ├── axios.ts                        # Axios client with Bearer token & 401 interceptor
│       └── auth.ts                         # Local token/user storage helpers
│
└── server/                                 # Express 5 Backend
    └── src/
        ├── index.js                        # App entry point, middleware, route mounting
        ├── config/db.js                    # MongoDB connection
        ├── middleware/auth.js              # JWT authentication (`protect`)
        ├── models/
        │   ├── User.js                     # User schema (bcrypt password hashing)
        │   ├── Interview.js                # Interview sessions, turns, askedQuestions & finalReport
        │   └── ReadinessProfile.js         # Candidate track, resumeSnapshot, skillAssessments & snapshots
        ├── services/
        │   ├── adaptiveEngine.js           # Skip/repeat detection, difficulty transitions, prompt sanitizer
        │   └── readinessEngine.js          # Configurable weights, thresholds & component score calculation
        ├── controllers/
        │   ├── authcontroller.js           # Register, login, profile
        │   ├── interviewcontroller.js      # Start, submit-answer, list & single session retrieval
        │   ├── resumecontroller.js         # PDF parsing, Groq resume analysis & ReadinessProfile sync
        │   └── readinesscontroller.js      # Readiness profile CRUD & AI roadmap evaluation
        └── routes/
            ├── auth.js
            ├── interview.js
            ├── resume.js
            └── readiness.js
```

---

## Engine Mechanics & Scoring Rules

### Adaptive Interview Difficulty Levels

| Level | Focus |
| :--- | :--- |
| `1` | Foundational (basic definitions and core concepts) |
| `2` | Intermediate (practical usage and common patterns — **starting level**) |
| `3` | Applied (real-world scenarios, edge cases, and debugging) |
| `4` | Advanced (architecture, optimization, and internals) |
| `5` | Expert (system design, trade-offs, and scalability) |

- **Score `8–10`**: `increase` (`min(5, current + 1)`)
- **Score `5–7`**: `maintain` (probe gaps at current difficulty)
- **Score `< 5` or `skipped`**: `decrease` (`max(1, current - 1)`)

### Placement Readiness Configuration (`server/src/services/readinessEngine.js`)

- **Default Component Weights** *(dynamically normalized if a source like resume or skills is not yet provided)*:
  - **Interviews**: `50%` (weighted by average score and recent adaptive difficulty progression)
  - **Resume**: `25%` (based on detected skills, strengths, and experience level)
  - **Skill Self-Assessment**: `25%` (average `1–5` ratings normalized to `0–100`)
- **Classification Thresholds**:
  - `>= 80`: **Placement Ready**
  - `65–79`: **High Potential Candidate**
  - `< 65`: **Needs Improvement**

---

## REST API Reference

All routes except `/api/auth/register` and `/api/auth/login` require `Authorization: Bearer <token>`.

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `POST` | `/api/auth/register` | Create a new user account and return JWT |
| `POST` | `/api/auth/login` | Authenticate user and return JWT |
| `GET` | `/api/auth/me` | Get authenticated user profile |
| `POST` | `/api/interviews/start` | Start an adaptive interview session for a domain |
| `POST` | `/api/interviews/submit-answer` | Submit an answer (or `"skip"`), evaluate, adapt difficulty & return next question or final report |
| `GET` | `/api/interviews` | List completed interview summaries for the user |
| `GET` | `/api/interviews/:id` | Fetch full interview transcript, `turns`, and `finalReport` |
| `POST` | `/api/resume/analyze` | Upload & analyze a resume (`multipart/form-data`, field `resume`) |
| `GET` | `/api/readiness` | Get the user's `ReadinessProfile` and historical snapshots |
| `PUT` | `/api/readiness/profile` | Update `candidateTrack` and `skillAssessments` |
| `POST` | `/api/readiness/evaluate` | Recalculate readiness score, category, gaps, roadmap & save a new snapshot |

---

## Prerequisites & Environment Variables

### Prerequisites

- **Node.js** `v22+` and **npm**
- **MongoDB** running locally (`mongodb://127.0.0.1:27017`) or a MongoDB Atlas connection string
- **Groq API Key** from [console.groq.com](https://console.groq.com/keys)

### Environment Files

Create `server/.env`:

```env
PORT=5000
MONGO_URI=mongodb://127.0.0.1:27017/ai-interview
JWT_SECRET=replace_with_a_strong_random_secret
GROQ_API_KEY=your_groq_api_key
```

Create `client/.env.local`:

```env
NEXT_PUBLIC_API_URL=http://localhost:5000
```

---

## Running Locally

```bash
# 1. Start the Backend
cd server
npm install
npm run dev

# 2. Start the Frontend (in a separate terminal)
cd client
npm install
npm run dev
```

- **Backend API**: `http://localhost:5000`
- **Frontend App**: `http://localhost:3000` (Next.js automatically selects `3001` if `3000` is occupied)

---

## Troubleshooting

- **`nodemon` did not pick up `.env` changes**: `nodemon` watches `.js` files by default. Stop and restart `npm run dev` in `server/` after editing `server/.env`.
- **Groq `model_not_found` error**: Verify which models are enabled for your Groq API key (`openai/gpt-oss-20b` is configured by default in the controllers).
- **MongoDB connection failure**: Ensure the local `mongod` service is running on port `27017` or update `MONGO_URI` in `server/.env` to a reachable Atlas cluster.
