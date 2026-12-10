---
trigger: always_on
---
- When using Groq SDK in `server/`, use `openai/gpt-oss-20b` (or verify available models via `groq.models.list()`).
- After editing `server/.env`, restart the backend dev server manually because `nodemon` does not watch `.env` files by default.
- When writing testing checklists for non-technical testers, start with a plain-English explanation of the feature and list exact URLs, clicks, and expected screen outcomes.
