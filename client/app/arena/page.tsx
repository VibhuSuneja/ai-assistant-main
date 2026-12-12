"use client";

import { useEffect, useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import axios from "axios";
import { useAuth } from "@/hooks/useAuth";
import { Navbar } from "@/components/Navbar";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Trophy,
  Flame,
  Award,
  Target,
  Clock,
  CheckCircle2,
  Sparkles,
  TrendingUp,
  Users,
  ArrowLeft,
  Send,
  Shield,
  Crown,
  Zap,
} from "lucide-react";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000";

type Category = "All" | "HR" | "Technical" | "Aptitude" | "Domain-Specific";
type Frequency = "all" | "daily" | "weekly";

interface ChallengeSummary {
  _id: string;
  title: string;
  description: string;
  category: string;
  frequency: "daily" | "weekly";
  difficulty: string;
  questionCount: number;
  maxScore: number;
  xpReward: number;
  endsAt: string;
  completed: boolean;
  userAttempt: {
    totalScore: number;
    xpEarned: number;
    completedAt: string;
  } | null;
}

interface ChallengeDetail extends ChallengeSummary {
  questions: {
    questionText: string;
    maxPoints: number;
    expectedFocus?: string;
  }[];
}

interface AttemptResult {
  totalScore: number;
  xpEarned: number;
  overallFeedback: string;
  answers: {
    questionIndex: number;
    answerText: string;
    score: number;
    feedback: string;
  }[];
}

interface LeaderboardEntry {
  rank: number;
  userId: string;
  name: string;
  totalPoints: number;
  rankTier: string;
  currentStreak: number;
  totalCompleted: number;
  averageScore: number;
  badgeCount: number;
  isCurrentUser: boolean;
}

interface ArenaProfileData {
  profile: {
    totalPoints: number;
    rankTier: string;
    currentStreak: number;
    longestStreak: number;
    badges: { id: string; name: string; description: string; icon: string; earnedAt: string }[];
    rankingHistory: {
      date: string;
      points: number;
      score: number;
      category: string;
      challengeTitle: string;
      rankPosition: number;
    }[];
    stats: {
      totalCompleted: number;
      averageScore: number;
      bestScore: number;
      categoryStats: Record<string, { completed: number; totalScore: number }>;
    };
  };
  rankPosition: number;
  totalPeers: number;
  tiers: { name: string; minPoints: number }[];
}

const Badge = ({
  children,
  className = "",
  variant = "default",
}: {
  children: React.ReactNode;
  className?: string;
  variant?: "default" | "secondary" | "outline";
}) => {
  const base =
    variant === "secondary"
      ? "bg-secondary text-secondary-foreground"
      : variant === "outline"
      ? "border border-border text-foreground"
      : "bg-primary text-primary-foreground";
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${base} ${className}`}>
      {children}
    </span>
  );
};

const TIER_COLORS: Record<string, string> = {
  Bronze: "bg-amber-700/15 text-amber-700 border-amber-700/30",
  Silver: "bg-slate-400/15 text-slate-600 border-slate-400/30",
  Gold: "bg-yellow-500/15 text-yellow-600 border-yellow-500/30",
  Platinum: "bg-cyan-500/15 text-cyan-600 border-cyan-500/30",
  Diamond: "bg-indigo-500/15 text-indigo-600 border-indigo-500/30",
  Grandmaster: "bg-rose-500/15 text-rose-600 border-rose-500/30",
};

const renderBadgeIcon = (icon: string) => {
  switch (icon) {
    case "flame":
      return <Flame className="w-5 h-5 text-orange-500" />;
    case "crown":
      return <Crown className="w-5 h-5 text-yellow-500" />;
    case "shield":
      return <Shield className="w-5 h-5 text-blue-500" />;
    case "target":
      return <Target className="w-5 h-5 text-emerald-500" />;
    case "zap":
      return <Zap className="w-5 h-5 text-amber-500" />;
    case "sparkles":
      return <Sparkles className="w-5 h-5 text-purple-500" />;
    default:
      return <Award className="w-5 h-5 text-primary" />;
  }
};

export default function ArenaPage() {
  const router = useRouter();
  const { isLoggedIn, isLoading: authLoading } = useAuth();

  const [activeTab, setActiveTab] = useState<"challenges" | "leaderboard" | "profile">("challenges");
  const [categoryFilter, setCategoryFilter] = useState<Category>("All");
  const [frequencyFilter, setFrequencyFilter] = useState<Frequency>("all");

  const [challenges, setChallenges] = useState<ChallengeSummary[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [myStanding, setMyStanding] = useState<{ rank: number; totalPoints: number; rankTier: string } | null>(null);
  const [profileData, setProfileData] = useState<ArenaProfileData | null>(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Active challenge modal/view state
  const [selectedChallenge, setSelectedChallenge] = useState<ChallengeDetail | null>(null);
  const [answers, setAnswers] = useState<Record<number, string>>({});
  const [attemptResult, setAttemptResult] = useState<AttemptResult | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [newlyEarnedBadges, setNewlyEarnedBadges] = useState<{ id: string; name: string; description: string }[]>([]);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  const getAuthHeaders = () => {
    const token = typeof window !== "undefined" ? localStorage.getItem("token") : null;
    return token ? { Authorization: `Bearer ${token}` } : {};
  };

  useEffect(() => {
    if (!authLoading && !isLoggedIn) {
      router.push("/login");
    }
  }, [authLoading, isLoggedIn, router]);

  const fetchArenaData = useCallback(async () => {
    if (!isLoggedIn) return;
    setLoading(true);
    setError(null);
    try {
      const headers = getAuthHeaders();
      const [chalRes, lbRes, profRes] = await Promise.all([
        axios.get(`${API_BASE}/api/arena/challenges`, {
          headers,
          params: { category: categoryFilter, frequency: frequencyFilter },
        }),
        axios.get(`${API_BASE}/api/arena/leaderboard`, {
          headers,
          params: { category: categoryFilter },
        }),
        axios.get(`${API_BASE}/api/arena/profile`, { headers }),
      ]);
      setChallenges(chalRes.data.challenges || []);
      setLeaderboard(lbRes.data.leaderboard || []);
      setMyStanding(lbRes.data.myStanding || null);
      setProfileData(profRes.data || null);
    } catch (err: unknown) {
      const msg = axios.isAxiosError(err) ? err.response?.data?.message || err.message : "Failed to load Arena";
      setError(msg);
    } finally {
      setLoading(false);
    }
  }, [isLoggedIn, categoryFilter, frequencyFilter]);

  useEffect(() => {
    fetchArenaData();
  }, [fetchArenaData]);

  // Timer while solving a challenge
  useEffect(() => {
    if (!selectedChallenge || attemptResult) return;
    const timer = setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [selectedChallenge, attemptResult]);

  const openChallenge = async (id: string) => {
    try {
      setError(null);
      const res = await axios.get(`${API_BASE}/api/arena/challenges/${id}`, {
        headers: getAuthHeaders(),
      });
      setSelectedChallenge(res.data.challenge);
      setAttemptResult(res.data.attempt || null);
      setAnswers({});
      setNewlyEarnedBadges([]);
      setElapsedSeconds(0);
    } catch (err: unknown) {
      const msg = axios.isAxiosError(err) ? err.response?.data?.message || err.message : "Failed to open challenge";
      setError(msg);
    }
  };

  const handleSubmitChallenge = async () => {
    if (!selectedChallenge) return;
    setSubmitting(true);
    setError(null);
    try {
      const payload = {
        answers: selectedChallenge.questions.map((_, idx) => ({
          questionIndex: idx,
          answerText: answers[idx] || "",
        })),
        timeTakenSeconds: elapsedSeconds,
      };
      const res = await axios.post(
        `${API_BASE}/api/arena/challenges/${selectedChallenge._id}/submit`,
        payload,
        { headers: getAuthHeaders() }
      );
      setAttemptResult(res.data.attempt);
      setNewlyEarnedBadges(res.data.newlyEarnedBadges || []);
      await fetchArenaData();
    } catch (err: unknown) {
      const msg = axios.isAxiosError(err) ? err.response?.data?.message || err.message : "Submission failed";
      setError(msg);
    } finally {
      setSubmitting(false);
    }
  };

  if (authLoading || (!isLoggedIn && loading)) {
    return (
      <div className="min-h-screen bg-background">
        <Navbar />
        <div className="max-w-7xl mx-auto px-4 py-12 text-center text-muted-foreground">
          Loading Peer Challenge Arena...
        </div>
      </div>
    );
  }

  // ── Challenge Solving / Results View ────────────────────────
  if (selectedChallenge) {
    return (
      <div className="min-h-screen bg-background">
        <Navbar />
        <main className="max-w-4xl mx-auto px-4 sm:px-6 py-8 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setSelectedChallenge(null);
                setAttemptResult(null);
              }}
            >
              <ArrowLeft className="w-4 h-4 mr-2" />
              Back to Arena
            </Button>
            {!attemptResult && (
              <div className="flex items-center gap-2 text-sm font-medium text-muted-foreground bg-muted px-3 py-1.5 rounded-full">
                <Clock className="w-4 h-4" />
                <span>
                  {Math.floor(elapsedSeconds / 60)}:{String(elapsedSeconds % 60).padStart(2, "0")}
                </span>
              </div>
            )}
          </div>

          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center gap-2 mb-2">
                <Badge variant="secondary">{selectedChallenge.category}</Badge>
                <Badge variant="outline" className="capitalize">
                  {selectedChallenge.frequency}
                </Badge>
                <Badge variant="outline">{selectedChallenge.difficulty}</Badge>
                <Badge className="bg-amber-500/15 text-amber-600 border-amber-500/30">
                  +{selectedChallenge.xpReward} XP
                </Badge>
              </div>
              <CardTitle className="text-xl sm:text-2xl">{selectedChallenge.title}</CardTitle>
              <CardDescription>{selectedChallenge.description}</CardDescription>
            </CardHeader>
          </Card>

          {error && (
            <div className="p-3 rounded-lg bg-destructive/10 text-destructive text-sm">{error}</div>
          )}

          {attemptResult && (
            <Card className="border-primary/40 bg-primary/5">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-lg">
                  <Trophy className="w-5 h-5 text-amber-500" />
                  Challenge Completed — Score: {attemptResult.totalScore}/100 (+{attemptResult.xpEarned} XP)
                </CardTitle>
                <CardDescription className="text-foreground/90">
                  {attemptResult.overallFeedback}
                </CardDescription>
              </CardHeader>
              {newlyEarnedBadges.length > 0 && (
                <CardContent className="pt-0">
                  <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2">
                    Newly Unlocked Badges
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {newlyEarnedBadges.map((b) => (
                      <Badge key={b.id} className="bg-emerald-500/15 text-emerald-600 border-emerald-500/30">
                        🏅 {b.name}
                      </Badge>
                    ))}
                  </div>
                </CardContent>
              )}
            </Card>
          )}

          <div className="space-y-4">
            {selectedChallenge.questions.map((q, idx) => {
              const evalItem = attemptResult?.answers?.find((a) => a.questionIndex === idx);
              return (
                <Card key={idx}>
                  <CardHeader className="pb-3">
                    <div className="flex items-start justify-between gap-2">
                      <CardTitle className="text-base font-semibold">
                        Q{idx + 1}. {q.questionText}
                      </CardTitle>
                      {evalItem && (
                        <Badge variant={evalItem.score >= 75 ? "default" : "secondary"}>
                          {evalItem.score}/100
                        </Badge>
                      )}
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    {attemptResult ? (
                      <>
                        <div className="p-3 rounded-md bg-muted/60 text-sm whitespace-pre-wrap">
                          <span className="font-medium text-muted-foreground block mb-1">Your Answer:</span>
                          {evalItem?.answerText || "(No answer provided)"}
                        </div>
                        <div className="p-3 rounded-md bg-primary/5 border border-primary/20 text-sm">
                          <span className="font-medium text-primary block mb-1">AI Feedback:</span>
                          {evalItem?.feedback}
                        </div>
                      </>
                    ) : (
                      <textarea
                        rows={4}
                        className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        placeholder="Write your structured interview response here..."
                        value={answers[idx] || ""}
                        onChange={(e) => setAnswers((prev) => ({ ...prev, [idx]: e.target.value }))}
                      />
                    )}
                  </CardContent>
                </Card>
              );
            })}
          </div>

          {!attemptResult && (
            <div className="flex justify-end">
              <Button size="lg" onClick={handleSubmitChallenge} disabled={submitting}>
                <Send className="w-4 h-4 mr-2" />
                {submitting ? "Evaluating with AI..." : "Submit Challenge"}
              </Button>
            </div>
          )}
        </main>
      </div>
    );
  }

  // ── Main Arena Hub ──────────────────────────────────────────
  const profile = profileData?.profile;

  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
        {/* Header & Quick Standing */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight flex items-center gap-2">
              <Trophy className="w-7 h-7 text-amber-500" />
              Peer Challenge Arena
            </h1>
            <p className="text-muted-foreground text-sm sm:text-base mt-1">
              Compete in daily & weekly AI-generated interview rounds, earn XP, unlock ranks, and climb the leaderboard.
            </p>
          </div>

          {profile && (
            <div className="flex flex-wrap items-center gap-3 bg-card border rounded-xl p-3 shadow-sm">
              <div className="px-2">
                <span className="text-xs text-muted-foreground block">Rank</span>
                <span className="font-bold text-base">#{profileData?.rankPosition || 1}</span>
              </div>
              <div className="h-8 w-px bg-border" />
              <div className="px-2">
                <span className="text-xs text-muted-foreground block">Tier</span>
                <Badge variant="outline" className={TIER_COLORS[profile.rankTier] || ""}>
                  {profile.rankTier}
                </Badge>
              </div>
              <div className="h-8 w-px bg-border" />
              <div className="px-2">
                <span className="text-xs text-muted-foreground block">Points</span>
                <span className="font-bold text-base">{profile.totalPoints} XP</span>
              </div>
              <div className="h-8 w-px bg-border" />
              <div className="px-2 flex items-center gap-1">
                <Flame className="w-4 h-4 text-orange-500" />
                <span className="font-bold text-base">{profile.currentStreak}d</span>
              </div>
            </div>
          )}
        </div>

        {/* Navigation Tabs */}
        <div className="flex flex-wrap gap-2 border-b pb-3">
          <Button
            variant={activeTab === "challenges" ? "default" : "ghost"}
            size="sm"
            onClick={() => setActiveTab("challenges")}
          >
            <Target className="w-4 h-4 mr-2" />
            Active Challenges
          </Button>
          <Button
            variant={activeTab === "leaderboard" ? "default" : "ghost"}
            size="sm"
            onClick={() => setActiveTab("leaderboard")}
          >
            <Users className="w-4 h-4 mr-2" />
            Leaderboard
          </Button>
          <Button
            variant={activeTab === "profile" ? "default" : "ghost"}
            size="sm"
            onClick={() => setActiveTab("profile")}
          >
            <Award className="w-4 h-4 mr-2" />
            My Stats & Badges
          </Button>
        </div>

        {error && (
          <div className="p-3 rounded-lg bg-destructive/10 text-destructive text-sm">{error}</div>
        )}

        {/* TAB 1: Active Challenges */}
        {activeTab === "challenges" && (
          <div className="space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex flex-wrap gap-1.5">
                {(["All", "HR", "Technical", "Aptitude", "Domain-Specific"] as Category[]).map((cat) => (
                  <Button
                    key={cat}
                    variant={categoryFilter === cat ? "secondary" : "outline"}
                    size="sm"
                    onClick={() => setCategoryFilter(cat)}
                  >
                    {cat}
                  </Button>
                ))}
              </div>
              <div className="flex gap-1.5">
                {(["all", "daily", "weekly"] as Frequency[]).map((freq) => (
                  <Button
                    key={freq}
                    variant={frequencyFilter === freq ? "secondary" : "outline"}
                    size="sm"
                    className="capitalize"
                    onClick={() => setFrequencyFilter(freq)}
                  >
                    {freq}
                  </Button>
                ))}
              </div>
            </div>

            {loading ? (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {[1, 2, 3].map((i) => (
                  <Card key={i} className="animate-pulse h-48" />
                ))}
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {challenges.map((c) => (
                  <Card key={c._id} className="flex flex-col justify-between hover:border-primary/40 transition-colors">
                    <CardHeader>
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                        <div className="flex items-center gap-1.5">
                          <Badge variant="secondary">{c.category}</Badge>
                          <Badge variant="outline" className="capitalize">
                            {c.frequency}
                          </Badge>
                        </div>
                        <Badge className="bg-amber-500/15 text-amber-600 border-amber-500/30">
                          +{c.xpReward} XP
                        </Badge>
                      </div>
                      <CardTitle className="text-lg leading-snug">{c.title}</CardTitle>
                      <CardDescription className="line-clamp-2">{c.description}</CardDescription>
                    </CardHeader>
                    <CardContent className="pt-0 space-y-3">
                      <div className="flex items-center justify-between text-xs text-muted-foreground">
                        <span>{c.questionCount} Questions</span>
                        <span>Difficulty: {c.difficulty}</span>
                      </div>
                      {c.completed && c.userAttempt ? (
                        <Button
                          variant="outline"
                          className="w-full border-emerald-500/40 text-emerald-600 hover:bg-emerald-500/10"
                          onClick={() => openChallenge(c._id)}
                        >
                          <CheckCircle2 className="w-4 h-4 mr-2" />
                          Completed ({c.userAttempt.totalScore}/100) — View
                        </Button>
                      ) : (
                        <Button className="w-full" onClick={() => openChallenge(c._id)}>
                          Enter Arena
                        </Button>
                      )}
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TAB 2: Leaderboard */}
        {activeTab === "leaderboard" && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap gap-1.5">
                {(["All", "HR", "Technical", "Aptitude", "Domain-Specific"] as Category[]).map((cat) => (
                  <Button
                    key={cat}
                    variant={categoryFilter === cat ? "secondary" : "outline"}
                    size="sm"
                    onClick={() => setCategoryFilter(cat)}
                  >
                    {cat}
                  </Button>
                ))}
              </div>
              {myStanding && (
                <div className="text-sm text-muted-foreground">
                  Your Standing: <span className="font-semibold text-foreground">#{myStanding.rank}</span> ({myStanding.totalPoints} XP)
                </div>
              )}
            </div>

            <Card>
              <CardContent className="p-0 overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-muted/50 text-muted-foreground border-b">
                    <tr>
                      <th className="py-3 px-4 font-medium">Rank</th>
                      <th className="py-3 px-4 font-medium">Candidate</th>
                      <th className="py-3 px-4 font-medium">Tier</th>
                      <th className="py-3 px-4 font-medium">Points</th>
                      <th className="py-3 px-4 font-medium">Avg Score</th>
                      <th className="py-3 px-4 font-medium">Streak</th>
                      <th className="py-3 px-4 font-medium">Completed</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {leaderboard.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-8 text-center text-muted-foreground">
                          No entries yet for this category. Be the first to compete!
                        </td>
                      </tr>
                    ) : (
                      leaderboard.map((entry) => (
                        <tr
                          key={entry.userId}
                          className={entry.isCurrentUser ? "bg-primary/5 font-medium" : "hover:bg-muted/30"}
                        >
                          <td className="py-3 px-4">
                            {entry.rank <= 3 ? (
                              <span className="font-bold text-amber-500">#{entry.rank}</span>
                            ) : (
                              `#${entry.rank}`
                            )}
                          </td>
                          <td className="py-3 px-4">
                            {entry.name} {entry.isCurrentUser && <Badge variant="secondary" className="ml-1 text-xs">You</Badge>}
                          </td>
                          <td className="py-3 px-4">
                            <Badge variant="outline" className={TIER_COLORS[entry.rankTier] || ""}>
                              {entry.rankTier}
                            </Badge>
                          </td>
                          <td className="py-3 px-4 font-semibold">{entry.totalPoints} XP</td>
                          <td className="py-3 px-4">{entry.averageScore}%</td>
                          <td className="py-3 px-4">
                            <span className="inline-flex items-center gap-1">
                              <Flame className="w-3.5 h-3.5 text-orange-500" />
                              {entry.currentStreak}d
                            </span>
                          </td>
                          <td className="py-3 px-4">{entry.totalCompleted}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </CardContent>
            </Card>
          </div>
        )}

        {/* TAB 3: My Stats & Badges */}
        {activeTab === "profile" && profile && (
          <div className="space-y-6">
            {/* Summary Cards */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <Card>
                <CardHeader className="pb-2">
                  <CardDescription>Total Completed</CardDescription>
                  <CardTitle className="text-2xl">{profile.stats.totalCompleted}</CardTitle>
                </CardHeader>
              </Card>
              <Card>
                <CardHeader className="pb-2">
                  <CardDescription>Average Score</CardDescription>
                  <CardTitle className="text-2xl">{profile.stats.averageScore}%</CardTitle>
                </CardHeader>
              </Card>
              <Card>
                <CardHeader className="pb-2">
                  <CardDescription>Best Score</CardDescription>
                  <CardTitle className="text-2xl">{profile.stats.bestScore}%</CardTitle>
                </CardHeader>
              </Card>
              <Card>
                <CardHeader className="pb-2">
                  <CardDescription>Longest Streak</CardDescription>
                  <CardTitle className="text-2xl flex items-center gap-1.5">
                    <Flame className="w-5 h-5 text-orange-500" />
                    {profile.longestStreak} days
                  </CardTitle>
                </CardHeader>
              </Card>
            </div>

            {/* Category Breakdown */}
            <Card>
              <CardHeader>
                <CardTitle className="text-lg">Category Performance</CardTitle>
              </CardHeader>
              <CardContent className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {(["HR", "Technical", "Aptitude", "Domain-Specific"] as const).map((cat) => {
                  const stat = profile.stats.categoryStats?.[cat] || { completed: 0, totalScore: 0 };
                  const avg = stat.completed > 0 ? Math.round(stat.totalScore / stat.completed) : 0;
                  return (
                    <div key={cat} className="p-3 rounded-lg border bg-muted/30">
                      <div className="font-medium text-sm">{cat}</div>
                      <div className="text-xs text-muted-foreground mt-1">
                        {stat.completed} completed • Avg {avg}%
                      </div>
                    </div>
                  );
                })}
              </CardContent>
            </Card>

            {/* Achievement Badges */}
            <Card>
              <CardHeader>
                <CardTitle className="text-lg flex items-center gap-2">
                  <Award className="w-5 h-5 text-primary" />
                  Achievement Badges ({profile.badges.length})
                </CardTitle>
              </CardHeader>
              <CardContent>
                {profile.badges.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    Complete your first challenge to start unlocking achievement badges!
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                    {profile.badges.map((b) => (
                      <div key={b.id} className="flex items-start gap-3 p-3 rounded-lg border bg-card">
                        <div className="p-2 rounded-md bg-muted">{renderBadgeIcon(b.icon)}</div>
                        <div>
                          <div className="font-semibold text-sm">{b.name}</div>
                          <div className="text-xs text-muted-foreground">{b.description}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Ranking History */}
            <Card>
              <CardHeader>
                <CardTitle className="text-lg flex items-center gap-2">
                  <TrendingUp className="w-5 h-5 text-primary" />
                  Ranking History
                </CardTitle>
              </CardHeader>
              <CardContent>
                {profile.rankingHistory.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No ranking history recorded yet.</p>
                ) : (
                  <div className="space-y-2">
                    {[...profile.rankingHistory].reverse().map((h, i) => (
                      <div
                        key={i}
                        className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-md border text-sm"
                      >
                        <div>
                          <span className="font-medium">{h.challengeTitle}</span>
                          <Badge variant="outline" className="ml-2 text-xs">
                            {h.category}
                          </Badge>
                        </div>
                        <div className="flex items-center gap-3 text-xs sm:text-sm">
                          <span>Score: {h.score}%</span>
                          <span className="font-semibold">Rank #{h.rankPosition}</span>
                          <span className="text-muted-foreground">{h.points} XP</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        )}
      </main>
    </div>
  );
}
