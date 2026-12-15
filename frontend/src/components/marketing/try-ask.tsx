"use client";

import { ArrowUpRight, Sparkle } from "lucide-react";
import dynamic from "next/dynamic";
import { useEffect, useState } from "react";

import type { ParticleAgentState } from "@/components/ui/particle-agent";
import { cn } from "@/lib/utils";

// WebGL, client-only, and only on pages that show it.
const ParticleAgent = dynamic(
  () => import("@/components/ui/particle-agent").then((m) => m.ParticleAgent),
  { ssr: false },
);

export type TryQuestion = { q: string; answer: string; panel: React.ReactNode };

/**
 * What the scripted demo is doing, in order: the question types itself, Vyuham reads it, checks its columns,
 * filters and dates against the tables, draws the chart, then rests. The figure above the box shows each step.
 */
type Phase = "typing" | "thinking" | "checking" | "drawing" | "rest";
const NEXT: Partial<Record<Phase, [Phase, number]>> = {
  thinking: ["checking", 1100],
  checking: ["drawing", 1500],
  drawing: ["rest", 1600],
};
const FIGURE: Record<Phase, ParticleAgentState> = {
  typing: "listening",
  thinking: "thinking",
  checking: "review",
  drawing: "analyse",
  rest: "idle",
};

/**
 * A scripted "ask" box for the no-login demo: pick a question, it types itself, then the canned answer and
 * the matching sample chart appear. No AI call; everything is sample data.
 */
export function TryAsk({ questions }: { questions: TryQuestion[] }) {
  const [active, setActive] = useState(0);
  const [typed, setTyped] = useState(questions[0]?.q ?? "");
  const [phase, setPhase] = useState<Phase>("rest");
  const current = questions[active];
  const done = phase === "drawing" || phase === "rest";

  // Typing, a character at a time.
  useEffect(() => {
    if (phase !== "typing") return;
    const reduce = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    if (reduce) {
      setTyped(current.q);
      setPhase("rest");
      return;
    }
    let i = 0;
    const id = window.setInterval(() => {
      i += 1;
      setTyped(current.q.slice(0, i));
      if (i >= current.q.length) {
        window.clearInterval(id);
        setPhase("thinking");
      }
    }, 22);
    return () => window.clearInterval(id);
  }, [current, phase]);

  // Then each step after the last.
  useEffect(() => {
    const next = NEXT[phase];
    if (!next) return;
    const id = window.setTimeout(() => setPhase(next[0]), next[1]);
    return () => window.clearTimeout(id);
  }, [phase]);

  function pick(i: number) {
    if (i === active && phase === "rest") return;
    setActive(i);
    setTyped("");
    setPhase("typing");
  }

  return (
    <div className="flex flex-col gap-6">
      <div
        role="group"
        aria-label="Sample questions"
        className="-mx-1 flex flex-wrap gap-2 px-1"
      >
        {questions.map((item, i) => (
          <button
            key={item.q}
            type="button"
            onClick={() => pick(i)}
            aria-pressed={i === active}
            className={cn(
              "min-h-11 rounded-full border px-4 text-left text-[14px] transition-colors",
              i === active
                ? "border-primary/70 bg-primary/15 text-white"
                : "border-white/10 bg-white/[0.04] text-white/70 hover:border-white/25 hover:text-white",
            )}
          >
            {item.q}
          </button>
        ))}
      </div>

      <div className="relative">
        <ParticleAgent
          state={FIGURE[phase]}
          particles={20000}
          className="pointer-events-auto relative mx-auto -mb-16 h-[220px] w-full max-w-[420px] sm:-mb-20 sm:h-[280px]"
        />
        <div className="glass-strong relative rounded-[24px] p-3 sm:p-4">
          <div className="flex items-center gap-3 rounded-[16px] border border-primary/60 bg-black/40 px-4 py-3">
            <Sparkle
              className="size-5 shrink-0 text-highlight"
              strokeWidth={2}
              aria-hidden
            />
            <span
              className="min-w-0 flex-1 text-[15px] text-white"
              aria-live="polite"
            >
              {typed}
              {phase === "typing" && (
                <span
                  className="ml-0.5 inline-block h-4 w-px animate-pulse bg-white align-middle"
                  aria-hidden
                />
              )}
            </span>
            {(phase === "thinking" || phase === "checking") && (
              <span
                role="status"
                className="shrink-0 text-[13px] text-white/55"
              >
                {phase === "thinking"
                  ? "Reading the question"
                  : "Checking columns, filters and dates"}
              </span>
            )}
          </div>

          <div
            className={cn(
              "transition-opacity duration-300",
              done ? "opacity-100" : "opacity-0",
            )}
            aria-hidden={!done}
          >
            <p className="flex items-start gap-2 px-2 pb-4 pt-5 text-[17px] font-medium tracking-tight text-white sm:text-xl">
              <ArrowUpRight
                className="mt-1 size-5 shrink-0 text-highlight"
                strokeWidth={2.4}
                aria-hidden
              />
              {current.answer}
            </p>
            <div className="min-w-0">{current.panel}</div>
          </div>
        </div>
      </div>
      <p className="text-center text-[13px] text-white/40">
        Sample data. Answers here are scripted to show how it works.
      </p>
    </div>
  );
}
