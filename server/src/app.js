const express = require("express");
const cors = require("cors");
const { securityHeaders } = require("./middleware/securityHeaders.js");
const authRoutes = require("./routes/auth.js");
const interviewRoutes = require("./routes/interview.js");
const resumeRoutes = require("./routes/resume.js");
const readinessRoutes = require("./routes/readiness.js");
const arenaRoutes = require("./routes/arena.js");
const mentorRoutes = require("./routes/mentor.js");
const adminRoutes = require("./routes/admin.js");

function getAllowedOrigins() {
  const raw =
    process.env.CORS_ORIGINS ||
    process.env.CLIENT_URL ||
    "http://localhost:3000";

  const origins = new Set(
    raw
      .split(",")
      .map((o) => o.trim().replace(/\/+$/, ""))
      .filter(Boolean)
  );

  if (process.env.NODE_ENV !== "production") {
    origins.add("http://localhost:3000");
    origins.add("http://127.0.0.1:3000");
    origins.add("http://localhost:3001");
  }

  return origins;
}

function createApp() {
  const app = express();

  app.set("trust proxy", 1);
  app.disable("x-powered-by");

  app.use(securityHeaders);

  const allowedOrigins = getAllowedOrigins();
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin) {
          return callback(null, true);
        }
        const normalized = origin.trim().replace(/\/+$/, "");
        if (allowedOrigins.has(normalized)) {
          return callback(null, true);
        }
        const err = new Error("Origin not allowed by CORS policy");
        err.status = 403;
        return callback(err);
      },
      credentials: true,
      methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
      allowedHeaders: ["Content-Type", "Authorization"],
    })
  );

  app.use(express.json({ limit: "1mb" }));
  app.use(express.urlencoded({ extended: true }));

  app.use("/api/auth", authRoutes);
  app.use("/api/interviews", interviewRoutes);
  app.use("/api/resume", resumeRoutes);
  app.use("/api/readiness", readinessRoutes);
  app.use("/api/arena", arenaRoutes);
  app.use("/api/mentor", mentorRoutes);
  app.use("/api/admin", adminRoutes);

  app.get("/", (req, res) => {
    res.send("Backend is running!");
  });

  app.use((err, req, res, next) => {
    const status = err.status || err.statusCode || 500;
    if (status >= 500 && process.env.NODE_ENV !== "test") {
      console.error(`[server] Unhandled error (${status}): ${err.message}`);
    }
    res.status(status).json({
      message:
        status >= 500 && process.env.NODE_ENV === "production"
          ? "Internal server error"
          : err.message || "Internal server error",
    });
  });

  return app;
}

module.exports = { createApp };
