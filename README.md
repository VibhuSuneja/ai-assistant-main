# AI Mock Interview & Placement Readiness Platform

A full-stack AI-powered technical interview and career readiness platform built with **Next.js** (frontend) and **Express + MongoDB + Groq** (backend).

---

## Key Features

### 1. Adaptive Interview Engine
- **Dynamic Difficulty (`1–5`)**: Evaluates each candidate answer and automatically increases, decreases, or maintains question difficulty.
- **Context & Follow-Ups**: Tracks full turn history and topics in MongoDB to generate relevant follow-up questions.
- **Edge-Case Handling**:
  - **Skipped Questions**: Detects `"skip"` / `"pass"` / `"I don't know"` (or the **Skip** button), records `score: 0`, and steps down difficulty.
  - **Repeated Answers**: Detects near-duplicate answers and prompts for elaboration without advancing the turn.
  - **No Duplicate Questions**: Passes previously asked questions as negative constraints to the AI.
- **Adaptive Progression Report**: Summarizes per-turn difficulty, scores, strengths, and areas to improve—viewable after the interview and from the **Details** button on the Dashboard.

### 2. AI Placement Readiness Engine
- **Multi-Source Scoring**: Combines **Interview Performance (50%)**, **Resume Analysis (25%)**, and **Skill Self-Assessment (25%)** using configurable rules.
- **Candidate Classification**: Categorizes candidates as **Placement Ready**, **High Potential Candidate**, or **Needs Improvement**.
- **Track-Specific Roadmaps**: Generates tailored recommendations (technologies, projects, certifications, interview topics) for **Fresher**, **Internship Seeker**, and **Experienced** tracks.
- **Historical Tracking**: Saves timestamped readiness snapshots so candidates can track progress over time.

### 3. Resume Analyzer
- Extracts text from uploaded PDF/text resumes, detects skills and strengths, and recommends matching interview domains.

---

## Tech Stack
- **Frontend (`client/`)**: Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS v4, shadcn/ui, Axios
- **Backend (`server/`)**: Express 5, Mongoose 8, MongoDB, JWT, bcryptjs, Multer, `pdfjs-dist`, Groq SDK (`openai/gpt-oss-20b`)

---

## Local Setup

### 1. Prerequisites
- Node.js `v22+`
- MongoDB running locally (or a MongoDB Atlas URI)
- A Groq API key

### 2. Environment Variables
Create `server/.env`:
```env
PORT=5000
MONGO_URI=mongodb://127.0.0.1:27017/ai-interview
JWT_SECRET=your_jwt_secret
GROQ_API_KEY=your_groq_api_key
```

Create `client/.env.local`:
```env
NEXT_PUBLIC_API_URL=http://localhost:5000
```

### 3. Install & Run
```bash
# Backend
cd server
npm install
npm run dev

# Frontend (in a new terminal)
cd client
npm install
npm run dev
```

- Backend: `http://localhost:5000`
- Frontend: `http://localhost:3000` (or `3001` if `3000` is in use)
