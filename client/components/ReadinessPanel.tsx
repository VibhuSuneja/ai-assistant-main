"use client";

import { useEffect, useState } from "react";
import axiosInstance from "@/lib/axios";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PermissionGate } from "@/components/rbac/PermissionGate";
import { useAuth } from "@/hooks/useAuth";
import { PERMISSIONS } from "@/lib/rbac";

type CandidateTrack = "fresher" | "internship" | "experienced";

interface SkillAssessment {
  skill: string;
  rating: number;
}

interface ReadinessSnapshot {
  _id?: string;
  overallScore: number;
  category:
    | "Placement Ready"
    | "High Potential Candidate"
    | "Needs Improvement";
  candidateTrack: CandidateTrack;
  breakdown: {
    interviewScore: number;
    resumeScore: number;
    skillScore: number;
  };
  weakTechnicalAreas: string[];
  communicationGaps: string[];
  missingIndustrySkills: string[];
  roadmap: {
    technologies: string[];
    projects: string[];
    certifications: string[];
    interviewTopics: string[];
  };
  interviewsCount: number;
  createdAt: string;
}

interface ReadinessProfile {
  candidateTrack: CandidateTrack;
  skillAssessments: SkillAssessment[];
  resumeSnapshot?: {
    summary?: string;
    experienceLevel?: string;
    skillsDetected?: string[];
  };
  snapshots: ReadinessSnapshot[];
}

const TRACK_LABELS: { value: CandidateTrack; label: string }[] = [
  { value: "fresher", label: "Fresher" },
  { value: "internship", label: "Internship Seeker" },
  { value: "experienced", label: "Experienced" },
];

const CATEGORY_STYLES: Record<string, string> = {
  "Placement Ready":
    "bg-green-500/15 text-green-600 dark:text-green-400 border-green-500/30",
  "High Potential Candidate":
    "bg-blue-500/15 text-blue-600 dark:text-blue-400 border-blue-500/30",
  "Needs Improvement":
    "bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30",
};

export function ReadinessPanel() {
  const { hasPermission } = useAuth();
  const canWriteReadiness = hasPermission(PERMISSIONS.READINESS_WRITE);
  const [profile, setProfile] = useState<ReadinessProfile | null>(null);
  const [track, setTrack] = useState<CandidateTrack>("fresher");
  const [skills, setSkills] = useState<SkillAssessment[]>([]);
  const [newSkill, setNewSkill] = useState("");
  const [newRating, setNewRating] = useState(3);
  const [loading, setLoading] = useState(true);
  const [evaluating, setEvaluating] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const loadProfile = async () => {
      try {
        const { data } = await axiosInstance.get("/api/readiness");
        if (!active) return;
        if (data?.profile) {
          setProfile(data.profile);
          setTrack(data.profile.candidateTrack || "fresher");
          setSkills(data.profile.skillAssessments || []);
        }
      } catch (err) {
        console.error("Failed to load readiness profile:", err);
        if (active) setError("Could not load readiness profile.");
      } finally {
        if (active) setLoading(false);
      }
    };
    void loadProfile();
    return () => {
      active = false;
    };
  }, []);

  const handleAddSkill = () => {
    const trimmed = newSkill.trim();
    if (!trimmed) return;
    if (skills.some((s) => s.skill.toLowerCase() === trimmed.toLowerCase())) {
      return;
    }
    setSkills((prev) => [...prev, { skill: trimmed, rating: newRating }]);
    setNewSkill("");
    setNewRating(3);
  };

  const handleRemoveSkill = (skillName: string) => {
    setSkills((prev) => prev.filter((s) => s.skill !== skillName));
  };

  const handleEvaluate = async () => {
    try {
      setEvaluating(true);
      setError("");
      const { data } = await axiosInstance.post("/api/readiness/evaluate", {
        candidateTrack: track,
        skillAssessments: skills,
      });
      if (data?.profile) {
        setProfile(data.profile);
      }
    } catch (err) {
      console.error("Failed to evaluate readiness:", err);
      setError("Failed to evaluate placement readiness. Please try again.");
    } finally {
      setEvaluating(false);
    }
  };

  if (loading) {
    return (
      <Card className="p-8 border border-border/50 text-center text-sm text-muted-foreground">
        Loading Placement Readiness Engine...
      </Card>
    );
  }

  const snapshots = profile?.snapshots || [];
  const latest =
    snapshots.length > 0 ? snapshots[snapshots.length - 1] : null;

  return (
    <div className="space-y-6">
      {/* Configuration Card */}
      <Card className="p-6 border border-border/50 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h3 className="text-lg font-bold text-foreground">
              AI Placement Readiness Engine
            </h3>
            <p className="text-xs text-muted-foreground">
              Combines your resume analysis, interview performance, and skill
              self-assessment.
            </p>
          </div>
          <PermissionGate permission={PERMISSIONS.READINESS_WRITE}>
            <Button
              onClick={handleEvaluate}
              disabled={evaluating}
              className="bg-gradient-to-r from-primary to-accent text-white rounded-full px-5 text-xs"
            >
              {evaluating
                ? "Evaluating..."
                : latest
                  ? "Re-Evaluate Readiness"
                  : "Evaluate Placement Readiness"}
            </Button>
          </PermissionGate>
        </div>

        {error && (
          <p className="text-xs text-destructive font-medium">{error}</p>
        )}

        {/* Track Selector */}
        <div className="space-y-2">
          <p className="text-xs font-semibold text-foreground">
            Candidate Track
          </p>
          <div className="flex flex-wrap gap-2">
            {TRACK_LABELS.map((t) => (
              <button
                key={t.value}
                type="button"
                disabled={!canWriteReadiness}
                onClick={() => canWriteReadiness && setTrack(t.value)}
                className={`text-xs px-3.5 py-1.5 rounded-full border font-medium transition-all disabled:opacity-60 disabled:cursor-not-allowed ${
                  track === t.value
                    ? "bg-primary text-primary-foreground border-primary"
                    : "border-border text-muted-foreground hover:border-primary/50 hover:text-foreground"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {/* Skill Assessment Input */}
        <div className="space-y-2">
          <p className="text-xs font-semibold text-foreground">
            Skill Self-Assessment (1 = Beginner, 5 = Expert)
          </p>
          <PermissionGate permission={PERMISSIONS.READINESS_WRITE}>
            <div className="flex flex-col sm:flex-row gap-2">
              <Input
                value={newSkill}
                onChange={(e) => setNewSkill(e.target.value)}
                placeholder="Add skill (e.g., React, DSA, SQL)"
                className="text-xs h-9"
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleAddSkill();
                  }
                }}
              />
              <select
                value={newRating}
                onChange={(e) => setNewRating(Number(e.target.value))}
                aria-label="Skill rating"
                className="h-9 rounded-md border border-input bg-background px-3 text-xs text-foreground"
              >
                {[1, 2, 3, 4, 5].map((r) => (
                  <option key={r} value={r}>
                    Rating: {r}/5
                  </option>
                ))}
              </select>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleAddSkill}
                className="h-9 text-xs"
              >
                + Add Skill
              </Button>
            </div>
          </PermissionGate>
          {skills.length > 0 && (
            <div className="flex flex-wrap gap-2 pt-2">
              {skills.map((s) => (
                <span
                  key={s.skill}
                  className="inline-flex items-center gap-1.5 text-xs px-3 py-1 rounded-full bg-muted border border-border/60 text-foreground"
                >
                  {s.skill} · {s.rating}/5
                  <PermissionGate permission={PERMISSIONS.READINESS_WRITE}>
                    <button
                      type="button"
                      onClick={() => handleRemoveSkill(s.skill)}
                      className="text-muted-foreground hover:text-destructive ml-1"
                      aria-label={`Remove ${s.skill}`}
                    >
                      ✕
                    </button>
                  </PermissionGate>
                </span>
              ))}
            </div>
          )}
        </div>
      </Card>

      {/* Latest Readiness Snapshot */}
      {latest && (
        <>
          <Card className="p-6 border border-border/50 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div>
                <p className="text-xs text-muted-foreground uppercase tracking-wider font-semibold">
                  Overall Placement Readiness
                </p>
                <div className="flex items-baseline gap-3 mt-1">
                  <span className="text-4xl font-black text-foreground">
                    {latest.overallScore}%
                  </span>
                  <span
                    className={`text-xs font-semibold px-3 py-1 rounded-full border ${
                      CATEGORY_STYLES[latest.category] || ""
                    }`}
                  >
                    {latest.category}
                  </span>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3 text-center">
                <div className="p-2.5 rounded-lg bg-muted/40 border border-border/50">
                  <p className="text-sm font-bold text-foreground">
                    {latest.breakdown.interviewScore}%
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    Interviews
                  </p>
                </div>
                <div className="p-2.5 rounded-lg bg-muted/40 border border-border/50">
                  <p className="text-sm font-bold text-foreground">
                    {latest.breakdown.resumeScore}%
                  </p>
                  <p className="text-[11px] text-muted-foreground">Resume</p>
                </div>
                <div className="p-2.5 rounded-lg bg-muted/40 border border-border/50">
                  <p className="text-sm font-bold text-foreground">
                    {latest.breakdown.skillScore}%
                  </p>
                  <p className="text-[11px] text-muted-foreground">Skills</p>
                </div>
              </div>
            </div>

            {/* Gaps */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-4 border-t border-border/40 text-xs">
              <div>
                <p className="font-semibold text-foreground mb-1.5">
                  Weak Technical Areas
                </p>
                <ul className="list-disc list-inside text-muted-foreground space-y-1">
                  {latest.weakTechnicalAreas.map((item, i) => (
                    <li key={i}>{item}</li>
                  ))}
                </ul>
              </div>
              <div>
                <p className="font-semibold text-foreground mb-1.5">
                  Communication Gaps
                </p>
                <ul className="list-disc list-inside text-muted-foreground space-y-1">
                  {latest.communicationGaps.map((item, i) => (
                    <li key={i}>{item}</li>
                  ))}
                </ul>
              </div>
              <div>
                <p className="font-semibold text-foreground mb-1.5">
                  Missing Industry Skills
                </p>
                <ul className="list-disc list-inside text-muted-foreground space-y-1">
                  {latest.missingIndustrySkills.map((item, i) => (
                    <li key={i}>{item}</li>
                  ))}
                </ul>
              </div>
            </div>
          </Card>

          {/* Personalized Roadmap */}
          <Card className="p-6 border border-border/50 space-y-4">
            <h4 className="text-sm font-bold text-foreground">
              Personalized Improvement Roadmap ({latest.candidateTrack} track)
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div className="p-3.5 rounded-lg bg-muted/30 border border-border/50">
                <p className="font-semibold text-foreground mb-1.5">
                  Technologies to Learn
                </p>
                <ul className="list-disc list-inside text-muted-foreground space-y-1">
                  {latest.roadmap.technologies.map((t, i) => (
                    <li key={i}>{t}</li>
                  ))}
                </ul>
              </div>
              <div className="p-3.5 rounded-lg bg-muted/30 border border-border/50">
                <p className="font-semibold text-foreground mb-1.5">
                  Recommended Projects
                </p>
                <ul className="list-disc list-inside text-muted-foreground space-y-1">
                  {latest.roadmap.projects.map((p, i) => (
                    <li key={i}>{p}</li>
                  ))}
                </ul>
              </div>
              <div className="p-3.5 rounded-lg bg-muted/30 border border-border/50">
                <p className="font-semibold text-foreground mb-1.5">
                  Certifications
                </p>
                <ul className="list-disc list-inside text-muted-foreground space-y-1">
                  {latest.roadmap.certifications.map((c, i) => (
                    <li key={i}>{c}</li>
                  ))}
                </ul>
              </div>
              <div className="p-3.5 rounded-lg bg-muted/30 border border-border/50">
                <p className="font-semibold text-foreground mb-1.5">
                  Interview Topics to Practice
                </p>
                <ul className="list-disc list-inside text-muted-foreground space-y-1">
                  {latest.roadmap.interviewTopics.map((topic, i) => (
                    <li key={i}>{topic}</li>
                  ))}
                </ul>
              </div>
            </div>
          </Card>
        </>
      )}

      {/* Historical Tracking */}
      {snapshots.length > 0 && (
        <Card className="p-6 border border-border/50 space-y-3">
          <h4 className="text-sm font-bold text-foreground">
            Readiness History ({snapshots.length} evaluations)
          </h4>
          <div className="space-y-2">
            {[...snapshots].reverse().map((snap, idx) => (
              <div
                key={snap._id || idx}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-lg bg-muted/30 border border-border/40 text-xs"
              >
                <div className="flex items-center gap-2">
                  <span className="font-bold text-foreground">
                    {snap.overallScore}%
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full border text-[11px] font-medium ${
                      CATEGORY_STYLES[snap.category] || ""
                    }`}
                  >
                    {snap.category}
                  </span>
                  <span className="text-muted-foreground capitalize">
                    · {snap.candidateTrack}
                  </span>
                </div>
                <span className="text-muted-foreground">
                  {snap.interviewsCount} interviews ·{" "}
                  {new Date(snap.createdAt).toLocaleDateString()}
                </span>
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}
