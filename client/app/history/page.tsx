"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import axiosInstance from "@/lib/axios";
import { ProtectedRoute } from "@/components/rbac/ProtectedRoute";
import { PermissionGate } from "@/components/rbac/PermissionGate";
import { PERMISSIONS } from "@/lib/rbac";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

interface InterviewItem {
  id: string;
  topic: string;
  company?: string;
  score: number;
  duration: number;
  date: string;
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

interface InterviewDetail {
  domain: string;
  score: number;
  duration: number;
  finalReport?: {
    skippedCount?: number;
    repeatedCount?: number;
    companyName?: string;
    meetsCompanyStandard?: boolean;
    passingBar?: number;
    companyFeedback?: string;
  };
  turns?: InterviewTurnDetail[];
}

function HistoryContent() {
  const router = useRouter();
  const [interviews, setInterviews] = useState<InterviewItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterDomain, setFilterDomain] = useState("All");
  const [selectedInterview, setSelectedInterview] =
    useState<InterviewDetail | null>(null);
  const [detailsLoading, setDetailsLoading] = useState(false);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const { data } = await axiosInstance.get<{
          interviews?: InterviewItem[];
        }>("/api/interviews");
        if (active) {
          setInterviews(data.interviews || []);
        }
      } catch (err) {
        console.error("Failed to fetch interview history:", err);
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, []);

  const uniqueDomains = [
    "All",
    ...Array.from(new Set(interviews.map((i) => i.topic))),
  ];
  const filtered =
    filterDomain === "All"
      ? interviews
      : interviews.filter((i) => i.topic === filterDomain);

  const openDetails = async (id: string) => {
    try {
      setDetailsLoading(true);
      const { data } = await axiosInstance.get<{ interview: InterviewDetail }>(
        `/api/interviews/${id}`
      );
      setSelectedInterview(data.interview);
    } catch (err) {
      console.error("Failed to load interview details:", err);
    } finally {
      setDetailsLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-background py-8 px-4 sm:px-6 lg:px-8">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h1 className="text-2xl sm:text-3xl font-black text-foreground">
              Interview History
            </h1>
            <p className="text-sm text-muted-foreground mt-1">
              Review your past adaptive interviews, progression reports, and
              company verdicts.
            </p>
          </div>
          <PermissionGate permission={PERMISSIONS.INTERVIEWS_WRITE}>
            <Button
              onClick={() => router.push("/practice")}
              className="rounded-full bg-gradient-to-r from-primary to-accent text-white text-xs px-5 self-start sm:self-auto"
            >
              ⚡ New Interview
            </Button>
          </PermissionGate>
        </div>

        {uniqueDomains.length > 1 && (
          <div className="flex flex-wrap gap-2">
            {uniqueDomains.map((d) => (
              <button
                key={d}
                type="button"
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

        {loading ? (
          <Card className="p-8 text-center text-sm text-muted-foreground border border-border/60">
            Loading interview history...
          </Card>
        ) : filtered.length === 0 ? (
          <Card className="p-10 text-center border-2 border-dashed border-border space-y-3">
            <p className="text-base font-bold text-foreground">
              No completed interviews yet
            </p>
            <p className="text-xs text-muted-foreground">
              Start a practice interview to see your adaptive progression
              reports here.
            </p>
            <PermissionGate permission={PERMISSIONS.INTERVIEWS_WRITE}>
              <Button
                onClick={() => router.push("/practice")}
                className="rounded-full bg-gradient-to-r from-primary to-accent text-white text-xs px-5"
              >
                Start Practice
              </Button>
            </PermissionGate>
          </Card>
        ) : (
          <div className="space-y-3">
            {filtered.map((item) => (
              <Card
                key={item.id}
                className="p-4 sm:p-5 border border-border/60 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-sm sm:text-base font-bold text-foreground">
                      {item.topic}
                    </h2>
                    {item.company && item.company !== "General" && (
                      <span className="text-[11px] px-2.5 py-0.5 rounded-full bg-accent/15 border border-accent/30 text-foreground font-medium">
                        🏢 {item.company}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Score:{" "}
                    <span className="font-semibold text-foreground">
                      {item.score}%
                    </span>{" "}
                    · ⏱ {item.duration} min ·{" "}
                    {new Date(item.date).toLocaleDateString()}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={detailsLoading}
                    onClick={() => void openDetails(item.id)}
                    className="rounded-full text-xs border-border/60"
                  >
                    Details
                  </Button>
                  <PermissionGate permission={PERMISSIONS.INTERVIEWS_WRITE}>
                    <Button
                      size="sm"
                      onClick={() =>
                        router.push(
                          `/interview?domain=${encodeURIComponent(item.topic)}&company=${encodeURIComponent(item.company || "General")}`
                        )
                      }
                      className="rounded-full text-xs bg-gradient-to-r from-primary to-accent text-white"
                    >
                      Retake
                    </Button>
                  </PermissionGate>
                </div>
              </Card>
            ))}
          </div>
        )}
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
                <h2 className="text-lg sm:text-xl font-black text-foreground">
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
                className="w-8 h-8 rounded-full bg-muted hover:bg-muted/80 flex items-center justify-center text-muted-foreground hover:text-foreground text-sm"
              >
                ✕
              </button>
            </div>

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
                <div className="space-y-2.5">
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
          </Card>
        </div>
      )}
    </div>
  );
}

export default function HistoryPage() {
  return (
    <ProtectedRoute requiredPermissions={[PERMISSIONS.INTERVIEWS_READ]}>
      <HistoryContent />
    </ProtectedRoute>
  );
}
