"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/hooks/useAuth";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

const COMPANIES = [
  "General",
  "Google",
  "Amazon",
  "Microsoft",
  "TCS",
  "Infosys",
  "Startup",
];

const DOMAINS = [
  { label: "JavaScript/Node.js", emoji: "🟨", desc: "Async, closures, event loop, APIs" },
  { label: "React", emoji: "⚛️", desc: "Hooks, state, rendering, performance" },
  { label: "Python", emoji: "🐍", desc: "Data structures, OOP, async, scripting" },
  { label: "Data Science", emoji: "📊", desc: "ML, statistics, pandas, modeling" },
  { label: "DevOps", emoji: "⚙️", desc: "CI/CD, Docker, Kubernetes, cloud" },
  { label: "System Design", emoji: "🏗️", desc: "Scalability, caching, distributed systems" },
  { label: "Database Design", emoji: "🗄️", desc: "SQL, indexing, normalization, NoSQL" },
  { label: "General", emoji: "🎯", desc: "Mixed technical & problem-solving" },
];

export default function PracticePage() {
  const router = useRouter();
  const { isLoggedIn, isLoading } = useAuth();
  const [selectedCompany, setSelectedCompany] = useState("General");

  useEffect(() => {
    if (!isLoading && !isLoggedIn) {
      router.push("/login");
    }
  }, [isLoggedIn, isLoading, router]);

  if (isLoading || !isLoggedIn) return null;

  const handleStart = (domain: string) => {
    router.push(
      `/interview?domain=${encodeURIComponent(domain)}&company=${encodeURIComponent(selectedCompany)}`,
    );
  };

  return (
    <div className="min-h-screen bg-background py-8 px-4 sm:px-6 lg:px-8">
      <div className="max-w-5xl mx-auto space-y-8">
        <div>
          <h1 className="text-2xl sm:text-3xl font-black text-foreground">
            Practice Interview
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Select a target company style and technical domain to start an
            adaptive AI interview.
          </p>
        </div>

        <Card className="p-5 sm:p-6 border border-border/60 space-y-3">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            AI Recruiter Company Simulator
          </p>
          <div className="flex flex-wrap gap-2">
            {COMPANIES.map((comp) => (
              <button
                key={comp}
                type="button"
                onClick={() => setSelectedCompany(comp)}
                className={`text-xs sm:text-sm px-3.5 py-1.5 rounded-full border font-medium transition-all ${
                  selectedCompany === comp
                    ? "bg-primary text-primary-foreground border-primary"
                    : "border-border text-muted-foreground hover:border-primary/50 hover:text-foreground"
                }`}
              >
                {comp}
              </button>
            ))}
          </div>
        </Card>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {DOMAINS.map((d) => (
            <Card
              key={d.label}
              className="p-5 border border-border/60 hover:border-primary/50 transition-all flex flex-col justify-between gap-4"
            >
              <div>
                <div className="text-2xl mb-2">{d.emoji}</div>
                <h2 className="text-base font-bold text-foreground">
                  {d.label}
                </h2>
                <p className="text-xs text-muted-foreground mt-1">{d.desc}</p>
              </div>
              <Button
                onClick={() => handleStart(d.label)}
                className="w-full rounded-full bg-gradient-to-r from-primary to-accent text-white text-xs"
              >
                Start {selectedCompany !== "General" ? `${selectedCompany} ` : ""}
                Interview
              </Button>
            </Card>
          ))}
        </div>
      </div>
    </div>
  );
}
