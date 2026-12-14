"use client";

import axios from "axios";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useAuth } from "@/hooks/useAuth";
import axiosInstance from "@/lib/axios";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ReadinessPanel } from "@/components/ReadinessPanel";
import { ProtectedRoute } from "@/components/rbac/ProtectedRoute";
import { PermissionGate } from "@/components/rbac/PermissionGate";
import { PERMISSIONS } from "@/lib/rbac";

interface Interview {
  id: string;
  date: string;
  score: number;
  duration: number;
  topic: string;
}

interface InterviewTurnDetail {
  turnNumber: number;
  topic: string;
  difficulty: number;
  status?: string;
  score: number;
  decision: string;
  feedback?: string;
}

interface SelectedInterviewDetail {
  domain: string;
  score: number;
  duration: number;
  feedback?: string;
  finalReport?: {
    summary?: string;
    skippedCount?: number;
    repeatedCount?: number;
    companyName?: string;
    meetsCompanyStandard?: boolean;
    passingBar?: number;
    companyFeedback?: string;
    strengths?: string[];
    improvements?: string[];
  };
  turns?: InterviewTurnDetail[];
}

interface ReceivedFeedbackItem {
  _id: string;
  rating: number;
  comment: string;
  strengths?: string[];
  improvements?: string[];
  actionItems?: string[];
  createdAt: string;
  mentorId?: {
    _id?: string;
    name?: string;
    email?: string;
  } | string;
}

interface ResumeAnalysis {
  summary: string;
  strengths: string[];
  recommendedDomains: { label: string; reason: string; confidence: number }[];
  experienceLevel: "Junior" | "Mid" | "Senior";
  skillsDetected: string[];
}

const INTERVIEW_DOMAINS = [
  {
    label: "JavaScript/Node.js",
    icon: "🟨",
    desc: "ES6+, async, Node runtime",
  },
  { label: "React", icon: "⚛️", desc: "Hooks, state, lifecycle" },
  { label: "Python", icon: "🐍", desc: "OOP, data structures, stdlib" },
  { label: "Data Science", icon: "📊", desc: "ML, pandas, statistics" },
  { label: "DevOps", icon: "⚙️", desc: "CI/CD, Docker, Kubernetes" },
  { label: "System Design", icon: "🏗️", desc: "Scalability, architecture" },
  { label: "Database Design", icon: "🗄️", desc: "SQL, NoSQL, indexing" },
  { label: "General", icon: "🎯", desc: "Behavioural & fundamentals" },
];

function ResumePanel({
  onDomainSelect,
}: {
  onDomainSelect: (d: string) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [analysis, setAnalysis] = useState<ResumeAnalysis | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [step, setStep] = useState<"upload" | "analyzing" | "results">(
    "upload"
  );
  const [analyzingStep, setAnalyzingStep] = useState(0);

  const analyzingSteps = [
    "Reading your resume…",
    "Detecting skills & technologies…",
    "Mapping to interview domains…",
    "Generating recommendations…",
  ];

  const handleFile = (f: File) => {
    const allowed = [
      "application/pdf",
      "text/plain",
      "application/msword",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ];
    if (!allowed.includes(f.type)) {
      setError("Please upload a PDF, DOC, DOCX, or TXT file.");
      return;
    }
    if (f.size > 5 * 1024 * 1024) {
      setError("File must be under 5MB.");
      return;
    }
    setFile(f);
    setError(null);
    setAnalysis(null);
    setStep("upload");
  };

  const handleAnalyze = async () => {
    if (!file) return;
    setStep("analyzing");
    setError(null);
    let idx = 0;
    const interval = setInterval(() => {
      idx = (idx + 1) % analyzingSteps.length;
      setAnalyzingStep(idx);
    }, 1100);
    try {
      const formData = new FormData();
      formData.append("resume", file);
      const { data } = await axiosInstance.post<{ analysis: ResumeAnalysis }>(
        "/api/resume/analyze",
        formData,
        {
          headers: { "Content-Type": "multipart/form-data" },
        }
      );
      setAnalysis(data.analysis);
      setStep("results");
    } catch (err: unknown) {
      const msg = axios.isAxiosError<{ message?: string }>(err)
        ? err.response?.data?.message || "Failed to analyze resume."
        : "Failed to analyze resume.";
      setError(msg);
      setStep("upload");
    } finally {
      clearInterval(interval);
    }
  };

  const reset = () => {
    setFile(null);
    setAnalysis(null);
    setError(null);
    setStep("upload");
  };

  return (
    <Card className="border border-border/50 overflow-hidden">
      <div className="px-5 py-4 border-b border-border/40 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-primary/20 to-accent/20 border border-primary/20 flex items-center justify-center text-lg">
            📄
          </div>
          <div>
            <p className="text-sm font-bold text-foreground">
              AI Resume Analysis
            </p>
            <p className="text-xs text-muted-foreground">
              Upload your resume · Get domain recommendations
            </p>
          </div>
        </div>
        {step === "results" && (
          <button
            onClick={reset}
            className="text-xs text-muted-foreground hover:text-foreground border border-border/60 px-3 py-1 rounded-full transition-colors"
          >
            Upload new ↑
          </button>
        )}
      </div>

      <div className="p-5">
        {step === "upload" && (
          <div className="space-y-4">
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                const f = e.dataTransfer.files[0];
                if (f) handleFile(f);
              }}
              onClick={() => fileRef.current?.click()}
              className={`relative border-2 border-dashed rounded-xl p-8 text-center cursor-pointer transition-all duration-200 ${
                dragging
                  ? "border-primary bg-primary/5 scale-[1.01]"
                  : file
                    ? "border-primary/40 bg-primary/[0.03]"
                    : "border-border/50 hover:border-primary/40 hover:bg-muted/30"
              }`}
            >
              <input
                ref={fileRef}
                type="file"
                accept=".pdf,.doc,.docx,.txt"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleFile(f);
                }}
              />

              {file ? (
                <div className="flex items-center justify-center gap-3">
                  <div className="w-12 h-12 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center text-2xl">
                    📋
                  </div>
                  <div className="text-left">
                    <p className="text-sm font-semibold text-foreground truncate max-w-[200px]">
                      {file.name}
                    </p>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {(file.size / 1024).toFixed(0)} KB ·{" "}
                      {file.type.includes("pdf") ? "PDF" : "Document"}
                    </p>
                  </div>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      reset();
                    }}
                    className="ml-1 w-7 h-7 rounded-full bg-muted hover:bg-muted/60 flex items-center justify-center text-xs text-muted-foreground flex-shrink-0"
                  >
                    ✕
                  </button>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="text-4xl mb-3">☁️</div>
                  <p className="text-sm font-semibold text-foreground">
                    Drop your resume here
                  </p>
                  <p className="text-xs text-muted-foreground">
                    or click to browse · PDF, DOC, DOCX, TXT · Max 5 MB
                  </p>
                </div>
              )}
            </div>

            {error && (
              <p className="text-xs text-destructive bg-destructive/10 border border-destructive/20 px-3 py-2.5 rounded-xl">
                ⚠️ {error}
              </p>
            )}

            {!file && (
              <div className="grid grid-cols-2 gap-2">
                {[
                  {
                    icon: "🔍",
                    label: "Skills Detection",
                    desc: "Frameworks, languages, tools",
                  },
                  {
                    icon: "📊",
                    label: "Experience Level",
                    desc: "Junior / Mid / Senior",
                  },
                  {
                    icon: "🎯",
                    label: "Domain Matching",
                    desc: "Best-fit interview areas",
                  },
                  {
                    icon: "💪",
                    label: "Strength Analysis",
                    desc: "Your competitive edge",
                  },
                ].map((item) => (
                  <div
                    key={item.label}
                    className="flex items-start gap-2 p-3 rounded-xl bg-muted/30 border border-border/40"
                  >
                    <span className="text-base flex-shrink-0">{item.icon}</span>
                    <div>
                      <p className="text-xs font-semibold text-foreground">
                        {item.label}
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        {item.desc}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <Button
              onClick={() => void handleAnalyze()}
              disabled={!file}
              className="w-full rounded-xl bg-gradient-to-r from-primary to-accent hover:opacity-90 text-white font-semibold py-5 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              🤖 Analyse Resume with AI
            </Button>
          </div>
        )}

        {step === "analyzing" && (
          <div className="py-10 flex flex-col items-center gap-6">
            <div className="relative w-16 h-16">
              <div className="absolute inset-0 rounded-full border-4 border-primary/20" />
              <div className="absolute inset-0 rounded-full border-4 border-primary border-t-transparent animate-spin" />
              <div className="absolute inset-0 flex items-center justify-center text-2xl">
                🤖
              </div>
            </div>
            <div className="text-center space-y-1.5">
              <p className="text-sm font-bold text-foreground">
                Groq AI is reading your resume…
              </p>
              <p className="text-xs text-muted-foreground transition-all duration-300">
                {analyzingSteps[analyzingStep]}
              </p>
            </div>
            <div className="w-64 bg-border/50 rounded-full h-1.5 overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-primary to-accent rounded-full animate-pulse"
                style={{ width: "70%" }}
              />
            </div>
            <p className="text-[11px] text-muted-foreground">
              This usually takes 5–10 seconds
            </p>
          </div>
        )}

        {step === "results" && analysis && (
          <div className="space-y-5">
            <div className="p-4 bg-gradient-to-br from-primary/5 to-accent/5 border border-primary/20 rounded-xl">
              <div className="flex items-center gap-2 mb-2">
                <span className="text-lg">🧠</span>
                <p className="text-xs font-bold text-foreground">AI Summary</p>
                <span
                  className={`ml-auto text-xs font-bold px-2 py-0.5 rounded-full border ${
                    analysis.experienceLevel === "Senior"
                      ? "bg-purple-500/10 text-purple-500 border-purple-500/20"
                      : analysis.experienceLevel === "Mid"
                        ? "bg-blue-500/10 text-blue-500 border-blue-500/20"
                        : "bg-green-500/10 text-green-600 border-green-500/20"
                  }`}
                >
                  {analysis.experienceLevel} Level
                </span>
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed">
                {analysis.summary}
              </p>
            </div>

            {analysis.skillsDetected.length > 0 && (
              <div>
                <p className="text-xs font-bold text-foreground mb-2">
                  🛠 Skills Detected
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {analysis.skillsDetected.map((skill) => (
                    <span
                      key={skill}
                      className="text-xs bg-primary/10 text-primary border border-primary/20 px-2.5 py-0.5 rounded-full font-medium"
                    >
                      {skill}
                    </span>
                  ))}
                </div>
              </div>
            )}

            <div>
              <p className="text-xs font-bold text-foreground mb-2.5">
                🎯 Recommended Interview Domains
              </p>
              <div className="space-y-2">
                {analysis.recommendedDomains.map((rec, i) => {
                  const meta = INTERVIEW_DOMAINS.find(
                    (d) => d.label === rec.label
                  );
                  return (
                    <button
                      key={rec.label}
                      onClick={() => onDomainSelect(rec.label)}
                      className="w-full flex items-center gap-3 p-3.5 rounded-xl border border-border/60 hover:border-primary hover:bg-primary/5 transition-all group text-left"
                    >
                      <div className="flex-shrink-0 w-10 h-10 rounded-xl bg-muted/50 border border-border/40 flex items-center justify-center text-xl group-hover:border-primary/30 transition-colors">
                        {meta?.icon || "🎯"}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 mb-0.5">
                          {i === 0 && (
                            <span className="text-[10px] bg-gradient-to-r from-primary to-accent text-white font-bold px-2 py-0.5 rounded-full">
                              TOP PICK
                            </span>
                          )}
                          <p className="text-sm font-semibold text-foreground truncate">
                            {rec.label}
                          </p>
                        </div>
                        <p className="text-xs text-muted-foreground truncate">
                          {rec.reason}
                        </p>
                      </div>
                      <div className="flex flex-col items-end gap-1 flex-shrink-0">
                        <p className="text-xs font-bold text-primary">
                          {rec.confidence}%
                        </p>
                        <div className="w-14 h-1.5 bg-border rounded-full overflow-hidden">
                          <div
                            className="h-full bg-gradient-to-r from-primary to-accent rounded-full"
                            style={{ width: `${rec.confidence}%` }}
                          />
                        </div>
                      </div>
                      <span className="text-primary opacity-0 group-hover:opacity-100 transition-opacity text-sm ml-1">
                        →
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {analysis.strengths.length > 0 && (
              <div className="p-4 bg-green-500/5 border border-green-500/20 rounded-xl">
                <p className="text-xs font-bold text-green-600 dark:text-green-400 mb-2.5">
                  ✅ Your Strengths
                </p>
                <ul className="space-y-1.5">
                  {analysis.strengths.map((s) => (
                    <li
                      key={s}
                      className="text-xs text-muted-foreground flex items-start gap-2"
                    >
                      <span className="text-green-500 mt-0.5 flex-shrink-0">
                        •
                      </span>
                      {s}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <p className="text-[11px] text-muted-foreground text-center">
              Click any domain above to start a tailored interview session
            </p>
          </div>
        )}
      </div>
    </Card>
  );
}

function DashboardContent() {
  const router = useRouter();
  const { user, hasPermission } = useAuth();
  const canReadInterviews = hasPermission(PERMISSIONS.INTERVIEWS_READ);
  const canReadReports = hasPermission(PERMISSIONS.REPORTS_READ);
  const canWriteReadiness = hasPermission(PERMISSIONS.READINESS_WRITE);
  const canReadFeedbackOwn = hasPermission(PERMISSIONS.FEEDBACK_READ_OWN);

  const [interviews, setInterviews] = useState<Interview[]>([]);
  const [dataLoading, setDataLoading] = useState(canReadInterviews);
  const [receivedFeedback, setReceivedFeedback] = useState<
    ReceivedFeedbackItem[]
  >([]);
  const [feedbackLoading, setFeedbackLoading] = useState(canReadFeedbackOwn);
  const [showDomainSelector, setShowDomainSelector] = useState(false);
  const [hoveredDomain, setHoveredDomain] = useState<string | null>(null);
  const [filterDomain, setFilterDomain] = useState<string>("All");
  const [selectedTab, setSelectedTab] = useState<
    "history" | "resume" | "readiness" | null
  >(null);
  const [selectedInterview, setSelectedInterview] =
    useState<SelectedInterviewDetail | null>(null);
  const [reportLoading, setReportLoading] = useState(false);
  const [selectedCompany, setSelectedCompany] = useState<string>("General");

  const defaultTab: "history" | "resume" | "readiness" = canReadInterviews
    ? "history"
    : canReadReports
      ? "readiness"
      : canWriteReadiness
        ? "resume"
        : "history";

  const activeTab: "history" | "resume" | "readiness" =
    selectedTab &&
    ((selectedTab === "history" && canReadInterviews) ||
      (selectedTab === "resume" && canWriteReadiness) ||
      (selectedTab === "readiness" && canReadReports))
      ? selectedTab
      : defaultTab;

  useEffect(() => {
    let active = true;
    if (canReadInterviews) {
      axiosInstance
        .get<{ interviews?: Interview[] }>("/api/interviews")
        .then(({ data }) => {
          if (active) setInterviews(data.interviews || []);
        })
        .catch((error) => {
          console.error("Failed to fetch interviews:", error);
        })
        .finally(() => {
          if (active) setDataLoading(false);
        });
    }

    if (canReadFeedbackOwn) {
      axiosInstance
        .get<{ feedback?: ReceivedFeedbackItem[] }>(
          "/api/mentor/feedback/received"
        )
        .then(({ data }) => {
          if (active) setReceivedFeedback(data.feedback || []);
        })
        .catch((error) => {
          console.error("Failed to fetch received mentor feedback:", error);
        })
        .finally(() => {
          if (active) setFeedbackLoading(false);
        });
    }

    return () => {
      active = false;
    };
  }, [canReadInterviews, canReadFeedbackOwn]);

  const handleSelectDomain = (domain: string, companyOverride?: string) => {
    const company = companyOverride || selectedCompany;
    router.push(
      `/interview?domain=${encodeURIComponent(domain)}&company=${encodeURIComponent(company)}`
    );
  };

  const avgScore = interviews.length
    ? Math.round(
        interviews.reduce((s, i) => s + i.score, 0) / interviews.length
      )
    : null;
  const totalMinutes = interviews.reduce((s, i) => s + i.duration, 0);
  const bestScore = interviews.length
    ? Math.max(...interviews.map((i) => i.score))
    : null;
  const recentScores = [...interviews].slice(-6).map((i) => i.score);
  const uniqueDomains = [
    "All",
    ...Array.from(new Set(interviews.map((i) => i.topic))),
  ];
  const filtered =
    filterDomain === "All"
      ? interviews
      : interviews.filter((i) => i.topic === filterDomain);

  return (
    <div className="min-h-screen bg-background">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 md:py-12 space-y-8">
        {/* ── Header ── */}
        <section className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <p className="text-sm text-muted-foreground font-medium mb-1">
              👋 Welcome back{user?.name ? `, ${user.name.split(" ")[0]}` : ""}
            </p>
            <h1 className="text-3xl md:text-4xl font-black text-foreground">
              Your Dashboard
            </h1>
          </div>
          <PermissionGate permission={PERMISSIONS.INTERVIEWS_WRITE}>
            <Button
              size="lg"
              onClick={() => setShowDomainSelector(true)}
              className="bg-gradient-to-r from-primary to-accent hover:opacity-90 text-white rounded-full px-6 font-semibold shadow-md hover:shadow-lg transition-all self-start sm:self-auto"
            >
              ⚡ New Interview
            </Button>
          </PermissionGate>
        </section>

        <PermissionGate permission={PERMISSIONS.INTERVIEWS_READ}>
          <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              {
                label: "Total Sessions",
                value: interviews.length.toString(),
                sub: `${interviews.length} session${interviews.length !== 1 ? "s" : ""}`,
                icon: "📋",
                accent: false,
              },
              {
                label: "Average Score",
                value: avgScore !== null ? `${avgScore}%` : "—",
                sub:
                  avgScore !== null
                    ? avgScore >= 80
                      ? "Excellent 🔥"
                      : avgScore >= 60
                        ? "Good 👍"
                        : "Keep going 💪"
                    : "No data yet",
                icon: "📊",
                accent: true,
              },
              {
                label: "Best Score",
                value: bestScore !== null ? `${bestScore}%` : "—",
                sub: bestScore !== null ? "Personal best" : "No data yet",
                icon: "🏆",
                accent: false,
              },
              {
                label: "Practice Time",
                value:
                  totalMinutes >= 60
                    ? `${Math.floor(totalMinutes / 60)}h ${totalMinutes % 60}m`
                    : `${totalMinutes}m`,
                sub: "Total invested",
                icon: "⏱",
                accent: false,
              },
            ].map((stat, i) => (
              <Card
                key={i}
                className={`p-5 border ${
                  stat.accent
                    ? "border-primary/30 bg-primary/[0.03]"
                    : "border-border/50"
                } hover:border-primary/40 transition-colors`}
              >
                <div className="flex items-start justify-between mb-3">
                  <p className="text-xs text-muted-foreground font-medium">
                    {stat.label}
                  </p>
                  <span className="text-lg">{stat.icon}</span>
                </div>
                <p
                  className={`text-2xl font-black mb-0.5 ${
                    stat.accent
                      ? "bg-gradient-to-r from-primary to-accent bg-clip-text text-transparent"
                      : "text-foreground"
                  }`}
                >
                  {stat.value}
                </p>
                <p className="text-xs text-muted-foreground">{stat.sub}</p>
              </Card>
            ))}
          </section>

          {recentScores.length >= 2 && (
            <Card className="p-5 border border-border/50">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm font-semibold text-foreground mb-0.5">
                    Score Trend
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Last {recentScores.length} sessions
                  </p>
                </div>
                <div className="flex items-end gap-3">
                  <MiniSparkline scores={recentScores} />
                  <div className="text-right">
                    <p className="text-xs text-muted-foreground">Latest</p>
                    <p className="text-sm font-bold text-primary">
                      {recentScores[recentScores.length - 1]}%
                    </p>
                  </div>
                </div>
              </div>
            </Card>
          )}
        </PermissionGate>

        {/* Mentor Feedback Received (feedback:read:own) */}
        <PermissionGate permission={PERMISSIONS.FEEDBACK_READ_OWN}>
          <Card className="p-5 border border-border/50 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-foreground">
                  🎓 Mentor Feedback Received
                </h2>
                <p className="text-xs text-muted-foreground">
                  Coaching notes and action items from your mentors
                </p>
              </div>
              <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20">
                {receivedFeedback.length}
              </span>
            </div>

            {feedbackLoading ? (
              <p className="text-xs text-muted-foreground">
                Loading mentor feedback…
              </p>
            ) : receivedFeedback.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                No mentor feedback received yet.
              </p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {receivedFeedback.map((fb) => {
                  const mentorName =
                    typeof fb.mentorId === "object" && fb.mentorId?.name
                      ? fb.mentorId.name
                      : "Mentor";
                  return (
                    <div
                      key={fb._id}
                      className="p-4 rounded-xl bg-muted/30 border border-border/50 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-foreground">
                          {mentorName}
                        </span>
                        <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30">
                          ★ {fb.rating}/5
                        </span>
                      </div>
                      <p className="text-xs text-foreground/90 leading-relaxed">
                        {fb.comment}
                      </p>
                      {fb.actionItems && fb.actionItems.length > 0 && (
                        <div className="pt-1 text-[11px] text-muted-foreground">
                          <span className="font-semibold text-primary">
                            Action items:
                          </span>{" "}
                          {fb.actionItems.join(" · ")}
                        </div>
                      )}
                      <p className="text-[11px] text-muted-foreground">
                        {new Date(fb.createdAt).toLocaleDateString()}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        </PermissionGate>

        <section>
          <div className="flex items-center gap-1 mb-6 border-b border-border/50 overflow-x-auto">
            <PermissionGate permission={PERMISSIONS.INTERVIEWS_READ}>
              <button
                onClick={() => setSelectedTab("history")}
                className={`px-4 py-2.5 text-sm font-semibold border-b-2 -mb-px transition-all whitespace-nowrap ${
                  activeTab === "history"
                    ? "border-primary text-primary"
                    : "border-transparent text-muted-foreground hover:text-foreground"
                }`}
              >
                📋 Interview History
              </button>
            </PermissionGate>
            <PermissionGate permission={PERMISSIONS.READINESS_WRITE}>
              <button
                onClick={() => setSelectedTab("resume")}
                className={`px-4 py-2.5 text-sm font-semibold border-b-2 -mb-px transition-all whitespace-nowrap ${
                  activeTab === "resume"
                    ? "border-primary text-primary"
                    : "border-transparent text-muted-foreground hover:text-foreground"
                }`}
              >
                📄 Resume Analysis
              </button>
            </PermissionGate>
            <PermissionGate permission={PERMISSIONS.REPORTS_READ}>
              <button
                onClick={() => setSelectedTab("readiness")}
                className={`px-4 py-2.5 text-sm font-semibold border-b-2 -mb-px transition-all whitespace-nowrap ${
                  activeTab === "readiness"
                    ? "border-primary text-primary"
                    : "border-transparent text-muted-foreground hover:text-foreground"
                }`}
              >
                🎯 Placement Readiness
              </button>
            </PermissionGate>
          </div>

          {activeTab === "history" && (
            <PermissionGate permission={PERMISSIONS.INTERVIEWS_READ}>
            <div>
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-4">
                <p className="text-sm text-muted-foreground">
                  Your recent practice sessions
                </p>
                {uniqueDomains.length > 1 && (
                  <div className="flex flex-wrap gap-2">
                    {uniqueDomains.map((d) => (
                      <button
                        key={d}
                        onClick={() => setFilterDomain(d)}
                        className={`text-xs px-3 py-1.5 rounded-full border font-medium transition-all ${
                          filterDomain === d
                            ? "bg-primary text-primary-foreground border-primary"
                            : "border-border text-muted-foreground hover:border-primary/50 hover:text-foreground"
                        }`}
                      >
                        {d}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {dataLoading ? (
                <div className="space-y-3">
                  {[1, 2, 3].map((i) => (
                    <Card key={i} className="p-5 border border-border/50">
                      <div className="animate-pulse flex gap-4">
                        <div className="w-10 h-10 rounded-xl bg-muted flex-shrink-0" />
                        <div className="flex-1 space-y-2">
                          <div className="h-4 bg-muted rounded w-1/3" />
                          <div className="h-3 bg-muted rounded w-1/2" />
                        </div>
                        <div className="w-16 h-8 bg-muted rounded-full" />
                      </div>
                    </Card>
                  ))}
                </div>
              ) : filtered.length === 0 && interviews.length === 0 ? (
                <Card className="p-12 text-center border-2 border-dashed border-border">
                  <div className="text-5xl mb-4">📝</div>
                  <h3 className="text-lg font-bold text-foreground mb-2">
                    No sessions yet
                  </h3>
                  <p className="text-sm text-muted-foreground mb-5 max-w-xs mx-auto">
                    Start a practice interview or upload your resume for
                    personalised domain suggestions.
                  </p>
                  <div className="flex flex-col sm:flex-row gap-2 justify-center">
                    <PermissionGate permission={PERMISSIONS.INTERVIEWS_WRITE}>
                      <Button
                        onClick={() => setShowDomainSelector(true)}
                        className="bg-gradient-to-r from-primary to-accent hover:opacity-90 text-white rounded-full px-5 text-sm"
                      >
                        ⚡ Start Interview
                      </Button>
                    </PermissionGate>
                    <PermissionGate permission={PERMISSIONS.READINESS_WRITE}>
                      <Button
                        variant="outline"
                        onClick={() => setSelectedTab("resume")}
                        className="rounded-full px-5 text-sm"
                      >
                        📄 Analyse Resume
                      </Button>
                    </PermissionGate>
                  </div>
                </Card>
              ) : filtered.length === 0 ? (
                <Card className="p-8 text-center border border-border/50">
                  <p className="text-muted-foreground text-sm">
                    No sessions for &quot;{filterDomain}&quot;
                  </p>
                </Card>
              ) : (
                <div className="space-y-3">
                  {[...filtered].reverse().map((interview) => {
                    const meta = INTERVIEW_DOMAINS.find(
                      (d) => d.label === interview.topic
                    );
                    return (
                      <Card
                        key={interview.id}
                        className="p-5 border border-border/50 hover:border-primary/40 hover:shadow-sm transition-all group"
                      >
                        <div className="flex items-center gap-4">
                          <div className="w-11 h-11 rounded-xl bg-muted/50 border border-border/60 flex items-center justify-center text-xl flex-shrink-0 group-hover:border-primary/30 transition-colors">
                            {meta?.icon || "🎯"}
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 mb-1 flex-wrap">
                              <p className="font-semibold text-foreground text-sm truncate">
                                {interview.topic}
                              </p>
                              <ScoreBadge score={interview.score} />
                            </div>
                            <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-muted-foreground">
                              <span>
                                📅{" "}
                                {new Date(interview.date).toLocaleDateString(
                                  "en-IN",
                                  {
                                    day: "numeric",
                                    month: "short",
                                    year: "numeric",
                                  }
                                )}
                              </span>
                              <span>⏱ {interview.duration} min</span>
                            </div>
                          </div>
                          <div className="hidden md:flex flex-col items-end gap-1 w-28">
                            <p className="text-xs text-muted-foreground">
                              Score
                            </p>
                            <div className="w-full h-1.5 bg-border rounded-full overflow-hidden">
                              <div
                                className="h-full bg-gradient-to-r from-primary to-accent rounded-full"
                                style={{ width: `${interview.score}%` }}
                              />
                            </div>
                            <p className="text-xs font-semibold text-foreground">
                              {interview.score}%
                            </p>
                          </div>
                          <div className="flex items-center gap-2 flex-shrink-0">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={async () => {
                                try {
                                  setReportLoading(true);
                                  const { data } = await axiosInstance.get<{
                                    interview: SelectedInterviewDetail;
                                  }>(`/api/interviews/${interview.id}`);
                                  setSelectedInterview(data.interview);
                                } catch (err) {
                                  console.error(
                                    "Failed to load interview details:",
                                    err
                                  );
                                } finally {
                                  setReportLoading(false);
                                }
                              }}
                              className="rounded-full text-xs border-border/60 hidden sm:flex"
                            >
                              {reportLoading ? "Loading..." : "Details"}
                            </Button>
                            <PermissionGate
                              permission={PERMISSIONS.INTERVIEWS_WRITE}
                            >
                              <Button
                                size="sm"
                                className="rounded-full text-xs bg-gradient-to-r from-primary to-accent hover:opacity-90 text-white"
                                onClick={() =>
                                  handleSelectDomain(interview.topic)
                                }
                              >
                                Retake
                              </Button>
                            </PermissionGate>
                          </div>
                        </div>
                      </Card>
                    );
                  })}
                </div>
              )}
            </div>
            </PermissionGate>
          )}

          {activeTab === "resume" && canWriteReadiness && (
            <PermissionGate permission={PERMISSIONS.READINESS_WRITE}>
              <ResumePanel onDomainSelect={handleSelectDomain} />
            </PermissionGate>
          )}
          {activeTab === "readiness" && (
            <PermissionGate permission={PERMISSIONS.REPORTS_READ}>
              <ReadinessPanel />
            </PermissionGate>
          )}
        </section>
      </div>

      {selectedInterview && (
        <div
          className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50 p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelectedInterview(null);
          }}
        >
          <Card className="w-full max-w-2xl max-h-[85vh] overflow-y-auto p-6 border border-border shadow-2xl space-y-4">
            <div className="flex items-start justify-between">
              <div>
                <h2 className="text-xl font-black text-foreground">
                  {selectedInterview.domain} — Adaptive Progression Report
                </h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Score: {selectedInterview.score}% · Duration:{" "}
                  {selectedInterview.duration} min
                  {selectedInterview.finalReport &&
                    ` · Skipped: ${selectedInterview.finalReport.skippedCount ?? 0} · Repeated: ${selectedInterview.finalReport.repeatedCount ?? 0}`}
                </p>
              </div>
              <button
                onClick={() => setSelectedInterview(null)}
                className="w-8 h-8 rounded-full bg-muted hover:bg-muted/80 flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors text-sm"
              >
                ✕
              </button>
            </div>

            {(selectedInterview.finalReport?.summary ||
              selectedInterview.feedback) && (
              <p className="text-sm text-muted-foreground leading-relaxed">
                {selectedInterview.finalReport?.summary ||
                  selectedInterview.feedback}
              </p>
            )}

            {selectedInterview.finalReport?.companyName && (
              <div
                className={`p-3 rounded-lg border text-xs ${
                  selectedInterview.finalReport.meetsCompanyStandard
                    ? "bg-green-500/10 border-green-500/30 text-green-700 dark:text-green-400"
                    : "bg-amber-500/10 border-amber-500/30 text-amber-700 dark:text-amber-400"
                }`}
              >
                <p className="font-semibold">
                  {selectedInterview.finalReport.meetsCompanyStandard
                    ? `Meets ${selectedInterview.finalReport.companyName} Standard`
                    : `Below ${selectedInterview.finalReport.companyName} Standard`}{" "}
                  (Bar: {selectedInterview.finalReport.passingBar}%)
                </p>
                {selectedInterview.finalReport.companyFeedback && (
                  <p className="mt-1 opacity-90">
                    {selectedInterview.finalReport.companyFeedback}
                  </p>
                )}
              </div>
            )}

            {Array.isArray(selectedInterview.turns) &&
              selectedInterview.turns.length > 0 && (
                <div className="space-y-3">
                  <p className="text-sm font-semibold text-foreground">
                    Question-by-Question Progression
                  </p>
                  {selectedInterview.turns.map((turn) => (
                    <div
                      key={turn.turnNumber}
                      className="p-3 rounded-lg bg-muted/40 border border-border/50 space-y-1.5"
                    >
                      <div className="flex justify-between text-xs">
                        <span className="font-semibold text-foreground">
                          Q{turn.turnNumber} · {turn.topic} (Diff{" "}
                          {turn.difficulty}/5
                          {turn.status === "skipped" ? " · Skipped" : ""})
                        </span>
                        <span className="font-semibold text-primary">
                          {turn.score}/10 ({turn.decision})
                        </span>
                      </div>
                      <div className="h-1.5 bg-border rounded-full overflow-hidden">
                        <div
                          className="h-full bg-gradient-to-r from-primary to-accent rounded-full"
                          style={{ width: `${turn.score * 10}%` }}
                        />
                      </div>
                      {turn.feedback && (
                        <p className="text-xs text-muted-foreground">
                          {turn.feedback}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}

            {selectedInterview.finalReport &&
              ((selectedInterview.finalReport.strengths?.length ?? 0) > 0 ||
                (selectedInterview.finalReport.improvements?.length ?? 0) >
                  0) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-border/40 text-xs">
                  <div>
                    <p className="font-semibold text-foreground mb-1">
                      Strengths
                    </p>
                    <ul className="list-disc list-inside text-muted-foreground space-y-0.5">
                      {selectedInterview.finalReport.strengths?.map(
                        (s, idx) => (
                          <li key={idx}>{s}</li>
                        )
                      )}
                    </ul>
                  </div>
                  <div>
                    <p className="font-semibold text-foreground mb-1">
                      Areas to Improve
                    </p>
                    <ul className="list-disc list-inside text-muted-foreground space-y-0.5">
                      {selectedInterview.finalReport.improvements?.map(
                        (imp, idx) => (
                          <li key={idx}>{imp}</li>
                        )
                      )}
                    </ul>
                  </div>
                </div>
              )}
          </Card>
        </div>
      )}

      {showDomainSelector && (
        <div
          className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50 p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowDomainSelector(false);
          }}
        >
          <Card className="w-full max-w-xl p-6 border border-border shadow-2xl">
            <div className="flex items-start justify-between mb-6">
              <div>
                <h2 className="text-xl font-black text-foreground mb-1">
                  Pick a Domain
                </h2>
                <p className="text-sm text-muted-foreground">
                  Choose what you want to practice today
                </p>
              </div>
              <button
                onClick={() => setShowDomainSelector(false)}
                className="w-8 h-8 rounded-full bg-muted hover:bg-muted/80 flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors text-sm"
              >
                ✕
              </button>
            </div>

            <div className="mb-4">
              <p className="text-xs font-semibold text-foreground mb-2">
                AI Recruiter Company Simulator
              </p>
              <div className="flex flex-wrap gap-1.5">
                {[
                  "General",
                  "Google",
                  "Amazon",
                  "Microsoft",
                  "TCS",
                  "Infosys",
                  "Startup",
                ].map((comp) => (
                  <button
                    key={comp}
                    type="button"
                    onClick={() => setSelectedCompany(comp)}
                    className={`text-xs px-3 py-1 rounded-full border font-medium transition-all ${
                      selectedCompany === comp
                        ? "bg-primary text-primary-foreground border-primary"
                        : "border-border text-muted-foreground hover:border-primary/50 hover:text-foreground"
                    }`}
                  >
                    {comp}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 mb-5">
              {INTERVIEW_DOMAINS.map((domain) => (
                <button
                  key={domain.label}
                  onMouseEnter={() => setHoveredDomain(domain.label)}
                  onMouseLeave={() => setHoveredDomain(null)}
                  onClick={() => {
                    setShowDomainSelector(false);
                    handleSelectDomain(domain.label);
                  }}
                  className={`flex items-center gap-3 p-3.5 rounded-xl border text-left transition-all duration-150 ${
                    hoveredDomain === domain.label
                      ? "border-primary bg-primary/5 shadow-sm"
                      : "border-border/60 hover:border-primary/40"
                  }`}
                >
                  <span className="text-2xl flex-shrink-0">{domain.icon}</span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-foreground truncate">
                      {domain.label}
                    </p>
                    <p className="text-xs text-muted-foreground truncate">
                      {domain.desc}
                    </p>
                  </div>
                  <span
                    className={`ml-auto text-primary transition-opacity text-xs ${hoveredDomain === domain.label ? "opacity-100" : "opacity-0"}`}
                  >
                    →
                  </span>
                </button>
              ))}
            </div>

            <Button
              variant="ghost"
              className="w-full rounded-xl text-muted-foreground hover:text-foreground text-sm"
              onClick={() => setShowDomainSelector(false)}
            >
              Cancel
            </Button>
          </Card>
        </div>
      )}
    </div>
  );
}

function ScoreBadge({ score }: { score: number }) {
  const color =
    score >= 80
      ? "bg-green-500/10 text-green-600 border-green-500/20 dark:text-green-400"
      : score >= 60
        ? "bg-blue-500/10 text-blue-600 border-blue-500/20 dark:text-blue-400"
        : "bg-orange-500/10 text-orange-600 border-orange-500/20 dark:text-orange-400";
  return (
    <span
      className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border text-xs font-bold ${color}`}
    >
      {score >= 80 ? "🟢" : score >= 60 ? "🔵" : "🟠"} {score}%
    </span>
  );
}

function MiniSparkline({ scores }: { scores: number[] }) {
  if (scores.length < 2) return null;
  const max = Math.max(...scores, 100);
  const min = Math.min(...scores, 0);
  const range = max - min || 1;
  const w = 80;
  const h = 28;
  const pts = scores
    .map(
      (s, i) =>
        `${(i / (scores.length - 1)) * w},${h - ((s - min) / range) * h}`
    )
    .join(" ");
  return (
    <svg
      width={w}
      height={h}
      viewBox={`0 0 ${w} ${h}`}
      className="overflow-visible"
    >
      <polyline
        points={pts}
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        className="text-primary"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {scores.map((s, i) => {
        const x = (i / (scores.length - 1)) * w;
        const y = h - ((s - min) / range) * h;
        return (
          <circle key={i} cx={x} cy={y} r="2.5" className="fill-primary" />
        );
      })}
    </svg>
  );
}

export default function DashboardPage() {
  return (
    <ProtectedRoute
      anyOfPermissions={[PERMISSIONS.INTERVIEWS_READ, PERMISSIONS.REPORTS_READ]}
    >
      <DashboardContent />
    </ProtectedRoute>
  );
}
