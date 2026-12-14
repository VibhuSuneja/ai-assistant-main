const mongoose = require("mongoose");
const User = require("../models/User.js");
const Interview = require("../models/Interview.js");
const ReadinessProfile = require("../models/ReadinessProfile.js");
const ArenaProfile = require("../models/ArenaProfile.js");
const MentorFeedback = require("../models/MentorFeedback.js");
const { logActivity } = require("../services/activityService.js");
const { maskIpAddress } = require("../services/cryptoService.js");
const { extractClientIp } = require("../services/deviceParser.js");

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function getIpDisplay(req) {
  try {
    return maskIpAddress(extractClientIp(req));
  } catch {
    return "unknown";
  }
}

function getActorRole(req) {
  return req.authz?.role || req.user?.role || "unknown";
}

function validateStringArray(value, fieldName) {
  if (value === undefined) {
    return { valid: true, provided: false, items: [] };
  }
  if (!Array.isArray(value)) {
    return {
      valid: false,
      message: `${fieldName} must be an array of strings`,
    };
  }
  if (!value.every((item) => typeof item === "string")) {
    return {
      valid: false,
      message: `Every element of ${fieldName} must be a string`,
    };
  }
  const normalized = value
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, 20)
    .map((item) => item.slice(0, 300));
  return { valid: true, provided: true, items: normalized };
}

// ── GET /api/mentor/feedback/received ─────────────────────
const getReceivedFeedback = async (req, res) => {
  try {
    const feedback = await MentorFeedback.find({ studentId: req.userId })
      .populate("mentorId", "name email role")
      .populate("interviewId", "domain company score createdAt")
      .sort({ createdAt: -1 })
      .lean();

    return res.json({ feedback });
  } catch (err) {
    return res.status(500).json({
      code: "SERVER_ERROR",
      message: "Failed to load received feedback",
    });
  }
};

// ── GET /api/mentor/students ──────────────────────────────
const getStudents = async (req, res) => {
  try {
    const { q } = req.query;
    if (q !== undefined && typeof q !== "string") {
      return res.status(400).json({
        code: "VALIDATION_ERROR",
        message: "Search query must be a string",
      });
    }

    const parsedLimit = Number.parseInt(req.query.limit, 10);
    const limit = Number.isFinite(parsedLimit)
      ? Math.min(100, Math.max(1, parsedLimit))
      : 20;

    const parsedPage = Number.parseInt(req.query.page, 10);
    const page = Number.isFinite(parsedPage) ? Math.max(1, parsedPage) : 1;

    const filter = { role: "student" };
    if (q && q.trim()) {
      const regex = new RegExp(escapeRegex(q.trim()), "i");
      filter.$or = [{ name: regex }, { email: regex }];
    }

    const [total, rawStudents] = await Promise.all([
      User.countDocuments(filter),
      User.find(filter)
        .select("name email role isActive isEmailVerified createdAt")
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
    ]);

    const studentIds = rawStudents.map((s) => s._id);

    const [interviewStats, readinessProfiles, feedbackStats] =
      studentIds.length > 0
        ? await Promise.all([
            Interview.aggregate([
              { $match: { userId: { $in: studentIds }, isComplete: true } },
              {
                $group: {
                  _id: "$userId",
                  completedInterviews: { $sum: 1 },
                  averageScore: { $avg: "$score" },
                  lastInterviewAt: { $max: "$createdAt" },
                },
              },
            ]),
            ReadinessProfile.find({ userId: { $in: studentIds } })
              .select("userId candidateTrack snapshots")
              .lean(),
            MentorFeedback.aggregate([
              { $match: { studentId: { $in: studentIds } } },
              {
                $group: {
                  _id: "$studentId",
                  feedbackCount: { $sum: 1 },
                  latestFeedbackAt: { $max: "$createdAt" },
                },
              },
            ]),
          ])
        : [[], [], []];

    const interviewMap = new Map(
      interviewStats.map((item) => [item._id.toString(), item])
    );
    const readinessMap = new Map(
      readinessProfiles.map((item) => [item.userId.toString(), item])
    );
    const feedbackMap = new Map(
      feedbackStats.map((item) => [item._id.toString(), item])
    );

    const students = rawStudents.map((student) => {
      const idStr = student._id.toString();
      const iStat = interviewMap.get(idStr);
      const rProf = readinessMap.get(idStr);
      const fStat = feedbackMap.get(idStr);
      const snapshots = Array.isArray(rProf?.snapshots) ? rProf.snapshots : [];
      const latestSnapshot =
        snapshots.length > 0 ? snapshots[snapshots.length - 1] : null;

      return {
        _id: student._id,
        id: idStr,
        name: student.name,
        email: student.email,
        role: student.role,
        isActive: student.isActive !== false,
        isEmailVerified: Boolean(student.isEmailVerified),
        createdAt: student.createdAt,
        stats: {
          completedInterviews: iStat?.completedInterviews || 0,
          averageInterviewScore: iStat
            ? Math.round(iStat.averageScore || 0)
            : 0,
          lastInterviewAt: iStat?.lastInterviewAt || null,
          readinessScore: latestSnapshot?.overallScore ?? null,
          readinessCategory: latestSnapshot?.category || null,
          candidateTrack: rProf?.candidateTrack || null,
          feedbackCount: fStat?.feedbackCount || 0,
          latestFeedbackAt: fStat?.latestFeedbackAt || null,
        },
      };
    });

    return res.json({ students, total, page, limit });
  } catch (err) {
    return res.status(500).json({
      code: "SERVER_ERROR",
      message: "Failed to load students",
    });
  }
};

// ── GET /api/mentor/students/:studentId/performance ─────
const getStudentPerformance = async (req, res) => {
  try {
    const { studentId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(studentId)) {
      return res.status(400).json({
        code: "INVALID_ID",
        message: "Invalid studentId",
      });
    }

    const student = await User.findOne({ _id: studentId, role: "student" })
      .select("name email role isActive isEmailVerified createdAt")
      .lean();

    if (!student) {
      return res.status(404).json({
        code: "NOT_FOUND",
        message: "Student not found",
      });
    }

    const [interviews, readinessProfile, arenaProfile, feedback] =
      await Promise.all([
        Interview.find({ userId: studentId, isComplete: true })
          .select(
            "domain company score duration questionsAnswered maxQuestions finalReport createdAt"
          )
          .sort({ createdAt: -1 })
          .limit(20)
          .lean(),
        ReadinessProfile.findOne({ userId: studentId }).lean(),
        ArenaProfile.findOne({ userId: studentId })
          .select("totalPoints rankTier currentStreak longestStreak stats badges")
          .lean(),
        MentorFeedback.find({ studentId })
          .populate("mentorId", "name email role")
          .populate("interviewId", "domain company score createdAt")
          .sort({ createdAt: -1 })
          .lean(),
      ]);

    const snapshots = Array.isArray(readinessProfile?.snapshots)
      ? readinessProfile.snapshots
      : [];
    const latestSnapshot =
      snapshots.length > 0 ? snapshots[snapshots.length - 1] : null;

    const averageInterviewScore =
      interviews.length > 0
        ? Math.round(
            interviews.reduce((sum, item) => sum + (item.score || 0), 0) /
              interviews.length
          )
        : 0;

    return res.json({
      student: {
        ...student,
        id: student._id.toString(),
        isActive: student.isActive !== false,
      },
      summary: {
        completedInterviews: interviews.length,
        averageInterviewScore,
        latestReadinessScore: latestSnapshot?.overallScore ?? null,
        latestReadinessCategory: latestSnapshot?.category || null,
        arenaPoints: arenaProfile?.totalPoints || 0,
        arenaRank: arenaProfile?.rankTier || null,
        feedbackCount: feedback.length,
      },
      interviews,
      readinessProfile: readinessProfile || null,
      arenaProfile: arenaProfile || null,
      feedback,
    });
  } catch (err) {
    return res.status(500).json({
      code: "SERVER_ERROR",
      message: "Failed to load student performance",
    });
  }
};

// ── GET /api/mentor/feedback ──────────────────────────────
const getMentorFeedback = async (req, res) => {
  try {
    const { studentId } = req.query;
    const filter = { mentorId: req.userId };

    if (studentId !== undefined) {
      if (
        typeof studentId !== "string" ||
        !mongoose.Types.ObjectId.isValid(studentId)
      ) {
        return res.status(400).json({
          code: "INVALID_ID",
          message: "Invalid studentId",
        });
      }
      filter.studentId = studentId;
    }

    const feedback = await MentorFeedback.find(filter)
      .populate("studentId", "name email role")
      .populate("interviewId", "domain company score createdAt")
      .sort({ createdAt: -1 })
      .lean();

    return res.json({ feedback });
  } catch (err) {
    return res.status(500).json({
      code: "SERVER_ERROR",
      message: "Failed to load mentor feedback",
    });
  }
};

// ── POST /api/mentor/feedback ─────────────────────────────
const createFeedback = async (req, res) => {
  try {
    const body =
      req.body && typeof req.body === "object" && !Array.isArray(req.body)
        ? req.body
        : {};
    const {
      studentId,
      interviewId,
      rating,
      comment,
      strengths,
      improvements,
      actionItems,
    } = body;

    if (
      typeof studentId !== "string" ||
      !mongoose.Types.ObjectId.isValid(studentId)
    ) {
      return res.status(400).json({
        code: "VALIDATION_ERROR",
        message: "Valid studentId is required",
      });
    }

    const student = await User.findOne({ _id: studentId, role: "student" })
      .select("_id name email role")
      .lean();
    if (!student) {
      return res.status(404).json({
        code: "NOT_FOUND",
        message: "Student not found",
      });
    }

    let validInterviewId = null;
    if (interviewId !== undefined && interviewId !== null && interviewId !== "") {
      if (
        typeof interviewId !== "string" ||
        !mongoose.Types.ObjectId.isValid(interviewId)
      ) {
        return res.status(400).json({
          code: "VALIDATION_ERROR",
          message: "Invalid interviewId",
        });
      }
      const interview = await Interview.findOne({
        _id: interviewId,
        userId: studentId,
      })
        .select("_id")
        .lean();
      if (!interview) {
        return res.status(404).json({
          code: "NOT_FOUND",
          message: "Interview not found for this student",
        });
      }
      validInterviewId = interview._id;
    }

    if (
      typeof rating !== "number" ||
      !Number.isFinite(rating) ||
      rating < 1 ||
      rating > 5
    ) {
      return res.status(400).json({
        code: "VALIDATION_ERROR",
        message: "Rating must be a finite number between 1 and 5",
      });
    }

    if (
      typeof comment !== "string" ||
      comment.trim().length === 0 ||
      comment.trim().length > 2000
    ) {
      return res.status(400).json({
        code: "VALIDATION_ERROR",
        message: "Comment is required and must be at most 2000 characters",
      });
    }

    const strengthsCheck = validateStringArray(strengths, "strengths");
    if (!strengthsCheck.valid) {
      return res.status(400).json({
        code: "VALIDATION_ERROR",
        message: strengthsCheck.message,
      });
    }

    const improvementsCheck = validateStringArray(improvements, "improvements");
    if (!improvementsCheck.valid) {
      return res.status(400).json({
        code: "VALIDATION_ERROR",
        message: improvementsCheck.message,
      });
    }

    const actionItemsCheck = validateStringArray(actionItems, "actionItems");
    if (!actionItemsCheck.valid) {
      return res.status(400).json({
        code: "VALIDATION_ERROR",
        message: actionItemsCheck.message,
      });
    }

    const created = await MentorFeedback.create({
      mentorId: req.userId,
      studentId: student._id,
      interviewId: validInterviewId,
      rating,
      comment: comment.trim(),
      strengths: strengthsCheck.items,
      improvements: improvementsCheck.items,
      actionItems: actionItemsCheck.items,
    });

    const feedback = await MentorFeedback.findById(created._id)
      .populate("mentorId", "name email role")
      .populate("studentId", "name email role")
      .populate("interviewId", "domain company score createdAt")
      .lean();

    await logActivity({
      actorId: req.userId,
      actorEmail: req.user?.email,
      actorRole: getActorRole(req),
      action: "MENTOR_FEEDBACK_CREATED",
      resourceType: "mentor_feedback",
      resourceId: created._id.toString(),
      status: "success",
      details: {
        studentId: student._id.toString(),
        rating: created.rating,
      },
      ipDisplay: getIpDisplay(req),
    });

    return res.status(201).json({ feedback });
  } catch (err) {
    return res.status(500).json({
      code: "SERVER_ERROR",
      message: "Failed to create feedback",
    });
  }
};

// ── PATCH /api/mentor/feedback/:feedbackId ────────────────
const updateFeedback = async (req, res) => {
  try {
    const { feedbackId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(feedbackId)) {
      return res.status(400).json({
        code: "INVALID_ID",
        message: "Invalid feedbackId",
      });
    }

    const existing = await MentorFeedback.findById(feedbackId);
    if (!existing) {
      return res.status(404).json({
        code: "NOT_FOUND",
        message: "Feedback not found",
      });
    }

    if (existing.mentorId.toString() !== req.userId.toString()) {
      return res.status(403).json({
        code: "FORBIDDEN",
        message: "You can only update your own feedback",
      });
    }

    const body =
      req.body && typeof req.body === "object" && !Array.isArray(req.body)
        ? req.body
        : {};
    const { rating, comment, strengths, improvements, actionItems } = body;

    if (rating !== undefined) {
      if (
        typeof rating !== "number" ||
        !Number.isFinite(rating) ||
        rating < 1 ||
        rating > 5
      ) {
        return res.status(400).json({
          code: "VALIDATION_ERROR",
          message: "Rating must be a finite number between 1 and 5",
        });
      }
      existing.rating = rating;
    }

    if (comment !== undefined) {
      if (
        typeof comment !== "string" ||
        comment.trim().length === 0 ||
        comment.trim().length > 2000
      ) {
        return res.status(400).json({
          code: "VALIDATION_ERROR",
          message: "Comment must be a non-empty string up to 2000 characters",
        });
      }
      existing.comment = comment.trim();
    }

    const strengthsCheck = validateStringArray(strengths, "strengths");
    if (!strengthsCheck.valid) {
      return res.status(400).json({
        code: "VALIDATION_ERROR",
        message: strengthsCheck.message,
      });
    }
    if (strengthsCheck.provided) {
      existing.strengths = strengthsCheck.items;
    }

    const improvementsCheck = validateStringArray(improvements, "improvements");
    if (!improvementsCheck.valid) {
      return res.status(400).json({
        code: "VALIDATION_ERROR",
        message: improvementsCheck.message,
      });
    }
    if (improvementsCheck.provided) {
      existing.improvements = improvementsCheck.items;
    }

    const actionItemsCheck = validateStringArray(actionItems, "actionItems");
    if (!actionItemsCheck.valid) {
      return res.status(400).json({
        code: "VALIDATION_ERROR",
        message: actionItemsCheck.message,
      });
    }
    if (actionItemsCheck.provided) {
      existing.actionItems = actionItemsCheck.items;
    }

    await existing.save();

    const feedback = await MentorFeedback.findById(existing._id)
      .populate("mentorId", "name email role")
      .populate("studentId", "name email role")
      .populate("interviewId", "domain company score createdAt")
      .lean();

    await logActivity({
      actorId: req.userId,
      actorEmail: req.user?.email,
      actorRole: getActorRole(req),
      action: "MENTOR_FEEDBACK_UPDATED",
      resourceType: "mentor_feedback",
      resourceId: existing._id.toString(),
      status: "success",
      details: { studentId: existing.studentId.toString() },
      ipDisplay: getIpDisplay(req),
    });

    return res.json({ feedback });
  } catch (err) {
    return res.status(500).json({
      code: "SERVER_ERROR",
      message: "Failed to update feedback",
    });
  }
};

// ── DELETE /api/mentor/feedback/:feedbackId ───────────────
const deleteFeedback = async (req, res) => {
  try {
    const { feedbackId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(feedbackId)) {
      return res.status(400).json({
        code: "INVALID_ID",
        message: "Invalid feedbackId",
      });
    }

    const existing = await MentorFeedback.findById(feedbackId);
    if (!existing) {
      return res.status(404).json({
        code: "NOT_FOUND",
        message: "Feedback not found",
      });
    }

    if (existing.mentorId.toString() !== req.userId.toString()) {
      return res.status(403).json({
        code: "FORBIDDEN",
        message: "You can only delete your own feedback",
      });
    }

    await existing.deleteOne();

    await logActivity({
      actorId: req.userId,
      actorEmail: req.user?.email,
      actorRole: getActorRole(req),
      action: "MENTOR_FEEDBACK_DELETED",
      resourceType: "mentor_feedback",
      resourceId: feedbackId,
      status: "success",
      details: { studentId: existing.studentId.toString() },
      ipDisplay: getIpDisplay(req),
    });

    return res.json({ message: "Feedback deleted successfully" });
  } catch (err) {
    return res.status(500).json({
      code: "SERVER_ERROR",
      message: "Failed to delete feedback",
    });
  }
};

module.exports = {
  getReceivedFeedback,
  getStudents,
  getStudentPerformance,
  getMentorFeedback,
  createFeedback,
  updateFeedback,
  deleteFeedback,
};
