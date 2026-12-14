"use client";

import axios from "axios";
import { useCallback, useEffect, useState } from "react";
import {
  Award,
  CheckCircle2,
  ClipboardList,
  Edit3,
  MessageSquarePlus,
  Search,
  Star,
  Trash2,
  TrendingUp,
  UserCheck,
  Users,
} from "lucide-react";
import { PermissionGate } from "@/components/rbac/PermissionGate";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/hooks/useAuth";
import axiosInstance from "@/lib/axios";
import { PERMISSIONS } from "@/lib/rbac";

interface StudentRosterItem {
  id: string;
  _id?: string;
  name: string;
  email: string;
  role: string;
  isActive?: boolean;
  isEmailVerified?: boolean;
  createdAt?: string;
  stats?: {
    completedInterviews: number;
    averageInterviewScore: number | null;
    lastInterviewAt?: string | null;
    readinessScore: number | null;
    readinessCategory: string | null;
    candidateTrack?: string | null;
    feedbackCount: number;
    latestFeedbackAt?: string | null;
  };
}

interface StudentInterviewItem {
  _id?: string;
  id?: string;
  domain: string;
  company?: string;
  score: number;
  duration: number;
  isComplete?: boolean;
  createdAt?: string;
  date?: string;
}

interface PopulatedInterviewRef {
  _id?: string;
  domain?: string;
  company?: string;
  score?: number;
  createdAt?: string;
}

interface MentorFeedbackItem {
  _id: string;
  studentId: string | { _id?: string; name?: string; email?: string };
  mentorId?: string | { _id?: string; name?: string; email?: string };
  interviewId?: string | PopulatedInterviewRef | null;
  rating: number;
  comment: string;
  strengths?: string[];
  improvements?: string[];
  actionItems?: string[];
  createdAt: string;
  updatedAt?: string;
}

interface StudentPerformanceData {
  student: {
    id: string;
    name: string;
    email: string;
    role: string;
    isActive?: boolean;
    createdAt?: string;
  };
  summary: {
    completedInterviews: number;
    averageInterviewScore: number | null;
    latestReadinessScore: number | null;
    latestReadinessCategory: string | null;
    arenaPoints?: number;
    arenaRank?: string | null;
    feedbackCount: number;
  };
  interviews: StudentInterviewItem[];
  readinessProfile: {
    candidateTrack?: string;
    skillAssessments?: { skill: string; rating: number }[];
    snapshots?: {
      overallScore: number;
      category: string;
      createdAt: string;
    }[];
  } | null;
  arenaProfile: {
    totalPoints?: number;
    rankTier?: string;
    currentStreak?: number;
    stats?: {
      totalCompleted?: number;
      averageScore?: number;
      bestScore?: number;
    };
  } | null;
  feedback: MentorFeedbackItem[];
}

function parseListInput(value: string): string[] {
  return value
    .split(/\r?\n|,/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function extractApiError(err: unknown, fallback: string): string {
  if (axios.isAxiosError<{ message?: string }>(err)) {
    return err.response?.data?.message || fallback;
  }
  return fallback;
}

export function MentorDashboard() {
  const { hasPermission } = useAuth();
  const canReadStudents = hasPermission(PERMISSIONS.MENTOR_STUDENTS_READ);
  const canReadFeedback = hasPermission(PERMISSIONS.MENTOR_FEEDBACK_READ);

  const [searchInput, setSearchInput] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [page, setPage] = useState(1);
  const [totalStudents, setTotalStudents] = useState(0);
  const limit = 12;

  const [students, setStudents] = useState<StudentRosterItem[]>([]);
  const [rosterLoading, setRosterLoading] = useState(false);
  const [rosterError, setRosterError] = useState<string | null>(null);

  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(
    null
  );
  const [performance, setPerformance] =
    useState<StudentPerformanceData | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  const [standaloneFeedback, setStandaloneFeedback] = useState<
    MentorFeedbackItem[]
  >([]);
  const [standaloneLoading, setStandaloneLoading] = useState(false);

  // Feedback form state
  const [editingFeedbackId, setEditingFeedbackId] = useState<string | null>(
    null
  );
  const [rating, setRating] = useState<number>(5);
  const [interviewId, setInterviewId] = useState<string>("");
  const [comment, setComment] = useState<string>("");
  const [strengthsText, setStrengthsText] = useState<string>("");
  const [improvementsText, setImprovementsText] = useState<string>("");
  const [actionItemsText, setActionItemsText] = useState<string>("");
  const [savingFeedback, setSavingFeedback] = useState(false);
  const [feedbackNotice, setFeedbackNotice] = useState<string | null>(null);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);

  const loadRoster = useCallback(async () => {
    if (!canReadStudents) return;
    setRosterLoading(true);
    setRosterError(null);
    try {
      const { data } = await axiosInstance.get<{
        students: StudentRosterItem[];
        total: number;
      }>("/api/mentor/students", {
        params: { q: searchQuery, page, limit },
      });
      const list = data.students || [];
      setStudents(list);
      setTotalStudents(data.total ?? list.length);
      setSelectedStudentId((prev) => {
        if (prev && list.some((s) => (s.id || s._id) === prev)) return prev;
        return list[0] ? list[0].id || list[0]._id || null : null;
      });
    } catch (err) {
      setRosterError(extractApiError(err, "Failed to load student roster."));
    } finally {
      setRosterLoading(false);
    }
  }, [canReadStudents, searchQuery, page]);

  const loadStudentPerformance = useCallback(
    async (studentId: string) => {
      if (!canReadStudents || !studentId) return;
      setDetailLoading(true);
      setDetailError(null);
      try {
        const { data } = await axiosInstance.get<StudentPerformanceData>(
          `/api/mentor/students/${studentId}/performance`
        );
        setPerformance(data);
      } catch (err) {
        setDetailError(
          extractApiError(err, "Failed to load student performance details.")
        );
      } finally {
        setDetailLoading(false);
      }
    },
    [canReadStudents]
  );

  const loadStandaloneFeedback = useCallback(async () => {
    if (canReadStudents || !canReadFeedback) return;
    setStandaloneLoading(true);
    try {
      const { data } = await axiosInstance.get<{
        feedback: MentorFeedbackItem[];
      }>("/api/mentor/feedback");
      setStandaloneFeedback(data.feedback || []);
    } catch (err) {
      setDetailError(extractApiError(err, "Failed to load mentor feedback."));
    } finally {
      setStandaloneLoading(false);
    }
  }, [canReadStudents, canReadFeedback]);

  useEffect(() => {
    if (!canReadStudents) return;
    const id = window.setTimeout(() => {
      void loadRoster();
    }, 0);
    return () => window.clearTimeout(id);
  }, [canReadStudents, loadRoster]);

  useEffect(() => {
    if (!canReadStudents || !selectedStudentId) return;
    const id = window.setTimeout(() => {
      void loadStudentPerformance(selectedStudentId);
    }, 0);
    return () => window.clearTimeout(id);
  }, [canReadStudents, selectedStudentId, loadStudentPerformance]);

  useEffect(() => {
    if (canReadStudents || !canReadFeedback) return;
    const id = window.setTimeout(() => {
      void loadStandaloneFeedback();
    }, 0);
    return () => window.clearTimeout(id);
  }, [canReadStudents, canReadFeedback, loadStandaloneFeedback]);

  const resetForm = () => {
    setEditingFeedbackId(null);
    setRating(5);
    setInterviewId("");
    setComment("");
    setStrengthsText("");
    setImprovementsText("");
    setActionItemsText("");
  };

  const startEditFeedback = (item: MentorFeedbackItem) => {
    const interviewIdStr =
      typeof item.interviewId === "object" && item.interviewId !== null
        ? item.interviewId._id || ""
        : item.interviewId || "";
    setEditingFeedbackId(item._id);
    setRating(item.rating);
    setInterviewId(interviewIdStr);
    setComment(item.comment);
    setStrengthsText((item.strengths || []).join(", "));
    setImprovementsText((item.improvements || []).join(", "));
    setActionItemsText((item.actionItems || []).join(", "));
    setFeedbackNotice(null);
    setFeedbackError(null);
  };

  const handleSaveFeedback = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStudentId) return;
    if (!comment.trim()) {
      setFeedbackError("Feedback comment is required.");
      return;
    }

    setSavingFeedback(true);
    setFeedbackError(null);
    setFeedbackNotice(null);

    const payload = {
      rating: Number(rating),
      comment: comment.trim(),
      strengths: parseListInput(strengthsText),
      improvements: parseListInput(improvementsText),
      actionItems: parseListInput(actionItemsText),
      ...(interviewId ? { interviewId } : {}),
    };

    try {
      if (editingFeedbackId) {
        await axiosInstance.patch(
          `/api/mentor/feedback/${editingFeedbackId}`,
          payload
        );
        setFeedbackNotice("Feedback updated successfully.");
      } else {
        await axiosInstance.post("/api/mentor/feedback", {
          studentId: selectedStudentId,
          ...payload,
        });
        setFeedbackNotice("Feedback submitted successfully.");
      }
      resetForm();
      await Promise.all([
        loadStudentPerformance(selectedStudentId),
        loadRoster(),
      ]);
    } catch (err) {
      setFeedbackError(extractApiError(err, "Failed to save feedback."));
    } finally {
      setSavingFeedback(false);
    }
  };

  const handleDeleteFeedback = async (feedbackId: string) => {
    if (!selectedStudentId) return;
    setFeedbackError(null);
    setFeedbackNotice(null);
    try {
      await axiosInstance.delete(`/api/mentor/feedback/${feedbackId}`);
      if (editingFeedbackId === feedbackId) {
        resetForm();
      }
      setFeedbackNotice("Feedback deleted.");
      await Promise.all([
        loadStudentPerformance(selectedStudentId),
        loadRoster(),
      ]);
    } catch (err) {
      setFeedbackError(extractApiError(err, "Failed to delete feedback."));
    }
  };

  const totalPages = Math.max(1, Math.ceil(totalStudents / limit));

  return (
    <div className="min-h-screen bg-background py-6 sm:py-10 px-4 sm:px-6 lg:px-8">
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-primary/10 border border-primary/20 text-xs font-semibold text-primary mb-2">
              <Users className="w-3.5 h-3.5" />
              Mentor Workspace
            </div>
            <h1 className="text-2xl sm:text-3xl font-black text-foreground">
              Mentor Hub
            </h1>
            <p className="text-sm text-muted-foreground mt-1">
              Review student interview performance, placement readiness, and
              deliver structured coaching feedback.
            </p>
          </div>
        </div>

        {/* Fallback view if user only has mentor:feedback:read without mentor:students:read */}
        {!canReadStudents && canReadFeedback && (
          <Card className="p-5 sm:p-6 border border-border/60 space-y-4">
            <h2 className="text-lg font-bold text-foreground">
              Submitted Mentor Feedback
            </h2>
            {standaloneLoading ? (
              <p className="text-sm text-muted-foreground">Loading feedback…</p>
            ) : standaloneFeedback.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No mentor feedback records found.
              </p>
            ) : (
              <div className="space-y-3">
                {standaloneFeedback.map((fb) => {
                  const studentName =
                    typeof fb.studentId === "object" && fb.studentId?.name
                      ? fb.studentId.name
                      : "Student";
                  return (
                    <div
                      key={fb._id}
                      className="p-4 rounded-xl border border-border/60 bg-muted/20 space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-sm text-foreground">
                          {studentName}
                        </span>
                        <span className="text-xs font-semibold text-amber-600 dark:text-amber-400">
                          ★ {fb.rating}/5
                        </span>
                      </div>
                      <p className="text-sm text-foreground/90">{fb.comment}</p>
                      <p className="text-xs text-muted-foreground">
                        {new Date(fb.createdAt).toLocaleDateString()}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        )}

        {/* Main Roster + Detail View */}
        {canReadStudents && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left Column: Student Roster */}
            <Card className="lg:col-span-5 p-4 sm:p-5 border border-border/60 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-bold text-foreground flex items-center gap-2">
                  <UserCheck className="w-4 h-4 text-primary" />
                  Student Roster ({totalStudents})
                </h2>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  setPage(1);
                  setSearchQuery(searchInput.trim());
                }}
                className="flex gap-2"
              >
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
                  <Input
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                    placeholder="Search students by name or email…"
                    className="pl-9 text-sm h-9"
                  />
                </div>
                <Button type="submit" size="sm" variant="outline" className="h-9">
                  Search
                </Button>
              </form>

              {rosterError && (
                <div className="p-3 rounded-lg bg-destructive/10 text-destructive text-xs">
                  {rosterError}
                </div>
              )}

              {rosterLoading ? (
                <div className="space-y-2.5">
                  {[1, 2, 3].map((n) => (
                    <div
                      key={n}
                      className="h-20 rounded-xl bg-muted/50 animate-pulse"
                    />
                  ))}
                </div>
              ) : students.length === 0 ? (
                <div className="p-8 text-center border border-dashed border-border rounded-xl">
                  <p className="text-sm font-medium text-foreground">
                    No students found
                  </p>
                  <p className="text-xs text-muted-foreground mt-1">
                    Try adjusting your search query.
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {students.map((student) => {
                    const sid = student.id || student._id || "";
                    const isSelected = sid === selectedStudentId;
                    return (
                      <button
                        key={sid}
                        type="button"
                        onClick={() => {
                          setSelectedStudentId(sid);
                          resetForm();
                          setFeedbackNotice(null);
                          setFeedbackError(null);
                        }}
                        className={`w-full text-left p-3.5 rounded-xl border transition-all ${
                          isSelected
                            ? "border-primary bg-primary/5 shadow-sm"
                            : "border-border/60 hover:border-primary/40 hover:bg-muted/30"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-semibold text-sm text-foreground truncate">
                              {student.name}
                            </p>
                            <p className="text-xs text-muted-foreground truncate">
                              {student.email}
                            </p>
                          </div>
                          {student.isActive === false && (
                            <span className="text-[10px] px-2 py-0.5 rounded-full bg-destructive/10 text-destructive border border-destructive/20 font-semibold flex-shrink-0">
                              Disabled
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-2 mt-2.5 text-[11px] text-muted-foreground">
                          <span className="px-2 py-0.5 rounded-full bg-muted border border-border/50">
                            Interviews: {student.stats?.completedInterviews ?? 0}
                          </span>
                          <span className="px-2 py-0.5 rounded-full bg-muted border border-border/50">
                            Avg:{" "}
                            {student.stats?.averageInterviewScore !== null &&
                            student.stats?.averageInterviewScore !== undefined
                              ? `${student.stats.averageInterviewScore}%`
                              : "N/A"}
                          </span>
                          <span className="px-2 py-0.5 rounded-full bg-muted border border-border/50">
                            Readiness:{" "}
                            {student.stats?.readinessScore !== null &&
                            student.stats?.readinessScore !== undefined
                              ? `${student.stats.readinessScore}%`
                              : "N/A"}
                          </span>
                          <span className="px-2 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20">
                            Feedback: {student.stats?.feedbackCount ?? 0}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}

              {totalPages > 1 && (
                <div className="flex items-center justify-between pt-2 border-t border-border/40 text-xs">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    Previous
                  </Button>
                  <span className="text-muted-foreground">
                    Page {page} of {totalPages}
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={page >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  >
                    Next
                  </Button>
                </div>
              )}
            </Card>

            {/* Right Column: Student Performance + Feedback */}
            <div className="lg:col-span-7 space-y-6">
              {!selectedStudentId ? (
                <Card className="p-10 text-center border border-border/60">
                  <p className="text-sm text-muted-foreground">
                    Select a student from the roster to inspect their
                    performance and provide feedback.
                  </p>
                </Card>
              ) : detailLoading ? (
                <Card className="p-10 text-center border border-border/60">
                  <div className="w-8 h-8 mx-auto rounded-full border-4 border-primary border-t-transparent animate-spin mb-3" />
                  <p className="text-sm text-muted-foreground">
                    Loading student performance…
                  </p>
                </Card>
              ) : detailError ? (
                <Card className="p-6 border border-destructive/30 bg-destructive/5 text-destructive text-sm">
                  {detailError}
                </Card>
              ) : performance ? (
                <>
                  {/* Student Overview & KPIs */}
                  <Card className="p-5 sm:p-6 border border-border/60 space-y-5">
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                      <div>
                        <h2 className="text-xl font-black text-foreground">
                          {performance.student.name}
                        </h2>
                        <p className="text-xs text-muted-foreground">
                          {performance.student.email}
                        </p>
                      </div>
                      {performance.summary.latestReadinessCategory && (
                        <span className="self-start sm:self-auto text-xs font-semibold px-3 py-1 rounded-full bg-primary/10 text-primary border border-primary/20">
                          {performance.summary.latestReadinessCategory}
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      <div className="p-3 rounded-xl bg-muted/40 border border-border/50">
                        <p className="text-[11px] text-muted-foreground">
                          Interviews
                        </p>
                        <p className="text-xl font-black text-foreground">
                          {performance.summary.completedInterviews ?? 0}
                        </p>
                      </div>
                      <div className="p-3 rounded-xl bg-muted/40 border border-border/50">
                        <p className="text-[11px] text-muted-foreground">
                          Avg Score
                        </p>
                        <p className="text-xl font-black text-primary">
                          {performance.summary.averageInterviewScore !== null &&
                          performance.summary.averageInterviewScore !== undefined
                            ? `${performance.summary.averageInterviewScore}%`
                            : "N/A"}
                        </p>
                      </div>
                      <div className="p-3 rounded-xl bg-muted/40 border border-border/50">
                        <p className="text-[11px] text-muted-foreground">
                          Readiness
                        </p>
                        <p className="text-xl font-black text-foreground">
                          {performance.summary.latestReadinessScore !== null &&
                          performance.summary.latestReadinessScore !== undefined
                            ? `${performance.summary.latestReadinessScore}%`
                            : "N/A"}
                        </p>
                      </div>
                      <div className="p-3 rounded-xl bg-muted/40 border border-border/50">
                        <p className="text-[11px] text-muted-foreground">
                          Arena Tier
                        </p>
                        <p className="text-base font-bold text-foreground truncate">
                          {performance.summary.arenaRank ||
                            performance.arenaProfile?.rankTier ||
                            "Unranked"}
                        </p>
                      </div>
                    </div>

                    {/* Readiness & Arena Snapshot */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-border/40 text-xs">
                      <div className="space-y-1.5">
                        <p className="font-semibold text-foreground flex items-center gap-1.5">
                          <TrendingUp className="w-3.5 h-3.5 text-primary" />
                          Readiness Profile
                        </p>
                        {performance.readinessProfile ? (
                          <div className="text-muted-foreground space-y-1">
                            <p className="capitalize">
                              Track:{" "}
                              <span className="font-medium text-foreground">
                                {performance.readinessProfile.candidateTrack ||
                                  "fresher"}
                              </span>
                            </p>
                            <p>
                              Skills assessed:{" "}
                              {performance.readinessProfile.skillAssessments
                                ?.length ?? 0}
                            </p>
                          </div>
                        ) : (
                          <p className="text-muted-foreground">
                            No readiness evaluation yet.
                          </p>
                        )}
                      </div>
                      <div className="space-y-1.5">
                        <p className="font-semibold text-foreground flex items-center gap-1.5">
                          <Award className="w-3.5 h-3.5 text-amber-500" />
                          Arena Standing
                        </p>
                        {performance.arenaProfile ? (
                          <div className="text-muted-foreground space-y-1">
                            <p>
                              Points:{" "}
                              <span className="font-medium text-foreground">
                                {performance.arenaProfile.totalPoints ?? 0} XP
                              </span>{" "}
                              · Streak:{" "}
                              {performance.arenaProfile.currentStreak ?? 0}d
                            </p>
                            <p>
                              Completed:{" "}
                              {performance.arenaProfile.stats?.totalCompleted ??
                                0}{" "}
                              challenges
                            </p>
                          </div>
                        ) : (
                          <p className="text-muted-foreground">
                            No arena activity yet.
                          </p>
                        )}
                      </div>
                    </div>
                  </Card>

                  {/* Recent Interviews Breakdown */}
                  <Card className="p-5 sm:p-6 border border-border/60 space-y-4">
                    <h3 className="text-base font-bold text-foreground flex items-center gap-2">
                      <ClipboardList className="w-4 h-4 text-primary" />
                      Interview Breakdown ({performance.interviews.length})
                    </h3>
                    {performance.interviews.length === 0 ? (
                      <p className="text-xs text-muted-foreground">
                        This student has not completed any mock interviews yet.
                      </p>
                    ) : (
                      <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
                        {performance.interviews.map((inv, idx) => {
                          const invId = inv._id || inv.id || String(idx);
                          return (
                            <div
                              key={invId}
                              className="p-3 rounded-xl bg-muted/30 border border-border/50 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                            >
                              <div>
                                <p className="font-semibold text-foreground">
                                  {inv.domain}
                                  {inv.company && inv.company !== "General"
                                    ? ` · ${inv.company}`
                                    : ""}
                                </p>
                                <p className="text-muted-foreground">
                                  {inv.createdAt || inv.date
                                    ? new Date(
                                        inv.createdAt || inv.date || ""
                                      ).toLocaleDateString()
                                    : "—"}{" "}
                                  · {inv.duration} min
                                </p>
                              </div>
                              <span className="self-start sm:self-auto px-2.5 py-1 rounded-full bg-primary/10 text-primary font-bold">
                                {inv.score}%
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </Card>

                  {/* Feedback Form (mentor:feedback:write) */}
                  <PermissionGate permission={PERMISSIONS.MENTOR_FEEDBACK_WRITE}>
                    <Card className="p-5 sm:p-6 border border-border/60 space-y-4">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-base font-bold text-foreground flex items-center gap-2">
                          <MessageSquarePlus className="w-4 h-4 text-primary" />
                          {editingFeedbackId
                            ? "Edit Coaching Feedback"
                            : "Add Coaching Feedback"}
                        </h3>
                        {editingFeedbackId && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={resetForm}
                            className="text-xs"
                          >
                            Cancel Edit
                          </Button>
                        )}
                      </div>

                      {feedbackNotice && (
                        <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/25 text-emerald-700 dark:text-emerald-300 text-xs flex items-center gap-2">
                          <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
                          {feedbackNotice}
                        </div>
                      )}
                      {feedbackError && (
                        <div className="p-3 rounded-lg bg-destructive/10 border border-destructive/25 text-destructive text-xs">
                          {feedbackError}
                        </div>
                      )}

                      <form onSubmit={handleSaveFeedback} className="space-y-4">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <div>
                            <label className="block text-xs font-semibold text-foreground mb-1.5">
                              Rating (1–5)
                            </label>
                            <div className="flex items-center gap-1.5">
                              {[1, 2, 3, 4, 5].map((star) => (
                                <button
                                  key={star}
                                  type="button"
                                  onClick={() => setRating(star)}
                                  className={`p-1.5 rounded-lg border transition-colors ${
                                    rating >= star
                                      ? "bg-amber-500/15 border-amber-500/40 text-amber-500"
                                      : "border-border text-muted-foreground"
                                  }`}
                                  aria-label={`Rate ${star} out of 5`}
                                >
                                  <Star className="w-4 h-4 fill-current" />
                                </button>
                              ))}
                              <span className="ml-2 text-xs font-semibold text-muted-foreground">
                                {rating}/5
                              </span>
                            </div>
                          </div>

                          <div>
                            <label
                              htmlFor="mentor-interview-select"
                              className="block text-xs font-semibold text-foreground mb-1.5"
                            >
                              Link Interview (Optional)
                            </label>
                            <select
                              id="mentor-interview-select"
                              value={interviewId}
                              onChange={(e) => setInterviewId(e.target.value)}
                              className="w-full h-9 rounded-md border border-input bg-background px-3 text-xs text-foreground"
                            >
                              <option value="">General Feedback</option>
                              {performance.interviews.map((inv, idx) => {
                                const id = inv._id || inv.id || "";
                                if (!id) return null;
                                return (
                                  <option key={id || idx} value={id}>
                                    {inv.domain} ({inv.score}%)
                                  </option>
                                );
                              })}
                            </select>
                          </div>
                        </div>

                        <div>
                          <label
                            htmlFor="mentor-comment"
                            className="block text-xs font-semibold text-foreground mb-1.5"
                          >
                            Coaching Summary & Comment
                          </label>
                          <textarea
                            id="mentor-comment"
                            rows={3}
                            required
                            value={comment}
                            onChange={(e) => setComment(e.target.value)}
                            placeholder="Share clear, actionable coaching guidance for this student…"
                            className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          />
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                          <div>
                            <label className="block text-xs font-semibold text-foreground mb-1">
                              Strengths (comma-separated)
                            </label>
                            <Input
                              value={strengthsText}
                              onChange={(e) => setStrengthsText(e.target.value)}
                              placeholder="Clear explanations, System design"
                              className="text-xs h-9"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-semibold text-foreground mb-1">
                              Improvements
                            </label>
                            <Input
                              value={improvementsText}
                              onChange={(e) =>
                                setImprovementsText(e.target.value)
                              }
                              placeholder="Time complexity, Edge cases"
                              className="text-xs h-9"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-semibold text-foreground mb-1">
                              Action Items
                            </label>
                            <Input
                              value={actionItemsText}
                              onChange={(e) =>
                                setActionItemsText(e.target.value)
                              }
                              placeholder="Practice 3 SQL queries daily"
                              className="text-xs h-9"
                            />
                          </div>
                        </div>

                        <div className="flex justify-end">
                          <Button
                            type="submit"
                            disabled={savingFeedback}
                            className="rounded-full bg-gradient-to-r from-primary to-accent text-white text-xs px-6"
                          >
                            {savingFeedback
                              ? "Saving…"
                              : editingFeedbackId
                                ? "Update Feedback"
                                : "Submit Feedback"}
                          </Button>
                        </div>
                      </form>
                    </Card>
                  </PermissionGate>

                  {/* Feedback History */}
                  <PermissionGate permission={PERMISSIONS.MENTOR_FEEDBACK_READ}>
                    <Card className="p-5 sm:p-6 border border-border/60 space-y-4">
                      <h3 className="text-base font-bold text-foreground">
                        Feedback History ({performance.feedback.length})
                      </h3>
                      {performance.feedback.length === 0 ? (
                        <p className="text-xs text-muted-foreground">
                          No mentor feedback recorded for this student yet.
                        </p>
                      ) : (
                        <div className="space-y-3">
                          {performance.feedback.map((item) => (
                            <div
                              key={item._id}
                              className="p-4 rounded-xl bg-muted/25 border border-border/50 space-y-2"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex items-center gap-2">
                                  <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30">
                                    ★ {item.rating}/5
                                  </span>
                                  <span className="text-xs text-muted-foreground">
                                    {new Date(
                                      item.createdAt
                                    ).toLocaleDateString()}
                                  </span>
                                </div>
                                <PermissionGate
                                  permission={PERMISSIONS.MENTOR_FEEDBACK_WRITE}
                                >
                                  <div className="flex items-center gap-1.5">
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="sm"
                                      onClick={() => startEditFeedback(item)}
                                      className="h-7 px-2 text-xs"
                                    >
                                      <Edit3 className="w-3.5 h-3.5 mr-1" />
                                      Edit
                                    </Button>
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="sm"
                                      onClick={() =>
                                        void handleDeleteFeedback(item._id)
                                      }
                                      className="h-7 px-2 text-xs text-destructive hover:text-destructive hover:bg-destructive/10"
                                    >
                                      <Trash2 className="w-3.5 h-3.5 mr-1" />
                                      Delete
                                    </Button>
                                  </div>
                                </PermissionGate>
                              </div>

                              <p className="text-sm text-foreground leading-relaxed">
                                {item.comment}
                              </p>

                              {((item.strengths && item.strengths.length > 0) ||
                                (item.improvements &&
                                  item.improvements.length > 0) ||
                                (item.actionItems &&
                                  item.actionItems.length > 0)) && (
                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-2 border-t border-border/40 text-xs">
                                  {item.strengths &&
                                    item.strengths.length > 0 && (
                                      <div>
                                        <p className="font-semibold text-emerald-600 dark:text-emerald-400">
                                          Strengths
                                        </p>
                                        <ul className="list-disc list-inside text-muted-foreground">
                                          {item.strengths.map((s, idx) => (
                                            <li key={idx}>{s}</li>
                                          ))}
                                        </ul>
                                      </div>
                                    )}
                                  {item.improvements &&
                                    item.improvements.length > 0 && (
                                      <div>
                                        <p className="font-semibold text-amber-600 dark:text-amber-400">
                                          Improvements
                                        </p>
                                        <ul className="list-disc list-inside text-muted-foreground">
                                          {item.improvements.map((s, idx) => (
                                            <li key={idx}>{s}</li>
                                          ))}
                                        </ul>
                                      </div>
                                    )}
                                  {item.actionItems &&
                                    item.actionItems.length > 0 && (
                                      <div>
                                        <p className="font-semibold text-primary">
                                          Action Items
                                        </p>
                                        <ul className="list-disc list-inside text-muted-foreground">
                                          {item.actionItems.map((s, idx) => (
                                            <li key={idx}>{s}</li>
                                          ))}
                                        </ul>
                                      </div>
                                    )}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </Card>
                  </PermissionGate>
                </>
              ) : null}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
