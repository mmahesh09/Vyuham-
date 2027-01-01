"use client";

import { History, Loader2, Sparkle } from "lucide-react";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import type { ParticleAgentState } from "@/components/ui/particle-agent";

import { ChartBody, InsightHeadline } from "@/features/dashboards/insight-card";

import { AnswerWorkPanel } from "./answer-work";
import { useAsk, useAskFeedback, useAskSuggestions } from "./ask-api";
import { clearQuestions, rememberQuestion, useRecentQuestions } from "./recent-questions";
import { SaveToDashboard } from "./save-to-dashboard";

// WebGL, client-only, loaded only where the figure is shown.
const ParticleAgent = dynamic(() => import("@/components/ui/particle-agent").then((m) => m.ParticleAgent), { ssr: false });

/** A short state the figure holds after a question settles: the chart being drawn, or the failure. */
type Beat = "analyse" | "error" | null;

/**
 * Home's question box: the AI reads the question when it's set up (keyword matching otherwise), each answer a chart you can save.
 * With `figure`, a particle figure beside the box shows what is happening: listening while you type, thinking while the
 * question runs, then a moment of drawing (or the error) before it rests.
 */
export function AskBox({ figure = false, onAnswered }: { figure?: boolean; onAnswered?: (question: string) => void } = {}) {
  const params = useSearchParams();
  const [q, setQ] = useState(params.get("q") ?? "");
  const ask = useAsk();
  const suggestions = useAskSuggestions();
  const recent = useRecentQuestions();
  const asked = useRef<string | null>(null);
  const [focused, setFocused] = useState(false);
  const [beat, setBeat] = useState<Beat>(null);
  const beatTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(beatTimer.current), []);
  const flash = (next: Exclude<Beat, null>, ms: number) => {
    window.clearTimeout(beatTimer.current);
    setBeat(next);
    beatTimer.current = window.setTimeout(() => setBeat(null), ms);
  };
  const run = (question: string) => {
    window.clearTimeout(beatTimer.current);
    setBeat(null);
    ask.mutate(question, {
      onSuccess: (a) => {
        if (a.answered) {
          rememberQuestion(question);
          onAnswered?.(question);
        }
        flash("analyse", 1800);
      },
      onError: () => flash("error", 2200),
    });
  };
  const agent: ParticleAgentState = ask.isPending ? "thinking" : (beat ?? (focused ? "listening" : "idle"));

  // A question passed in from the command menu (?q=…) is asked straight away.
  useEffect(() => {
    const fromUrl = params.get("q");
    if (fromUrl && asked.current !== fromUrl) {
      asked.current = fromUrl;
      setQ(fromUrl);
      run(fromUrl);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run only when the ?q= value changes
  }, [params]);

  const submit = (question: string) => {
    if (question.trim().length < 2) return;
    setQ(question);
    const asking = question.trim();
    run(asking);
  };
  const answer = ask.data;

  return (
    <div className="flex flex-col gap-2.5">
      {figure && (
        <ParticleAgent
          state={agent}
          particles={9000}
          className="relative mx-auto -mb-6 hidden h-[170px] w-full max-w-[260px] sm:block"
        />
      )}
      <form
        data-tour="ask"
        onSubmit={(e) => {
          e.preventDefault();
          submit(q);
        }}
        className="relative flex flex-wrap items-center gap-1.5 rounded-lg border border-line-strong bg-surface p-1 pl-1 transition-colors focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/20"
      >
        <label htmlFor="ask" className="sr-only">
          Ask a question about your data
        </label>
        <input
          id="ask"
          type="text"
          value={q}
          maxLength={300}
          onChange={(e) => setQ(e.target.value)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          placeholder="e.g. Top 5 clients by revenue this year"
          className="h-8 min-w-0 flex-[1_1_260px] bg-transparent px-2.5 text-[13.5px] text-text placeholder:text-faint focus:outline-none"
        />
        <button
          type="submit"
          disabled={ask.isPending}
          className="flex h-8 items-center gap-1.5 rounded-md bg-primary px-3 text-[13px] font-medium text-primary-foreground transition-colors hover:bg-[color-mix(in_oklch,var(--primary),black_10%)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-highlight disabled:opacity-70"
        >
          {ask.isPending ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <Sparkle className="size-3.5" strokeWidth={2} aria-hidden />}
          Ask
        </button>
      </form>

      {!!suggestions.data?.length && (
        <ul className="flex flex-wrap gap-1.5" aria-label="Example questions">
          {suggestions.data.map((s) => (
            <li key={s}>
              <button
                type="button"
                onClick={() => submit(s)}
                className="flex h-6 items-center rounded border border-line bg-surface px-2 text-[12px] text-muted transition-colors hover:border-line-strong hover:text-text"
              >
                {s}
              </button>
            </li>
          ))}
        </ul>
      )}

      {recent.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="flex items-center gap-1.5 text-[12.5px] text-faint">
            <History className="size-3.5" aria-hidden /> Recent
          </span>
          <ul className="contents" aria-label="Your recent questions">
            {recent.map((r) => (
              <li key={r}>
                <button
                  type="button"
                  onClick={() => submit(r)}
                  className="flex h-6 max-w-[280px] items-center rounded bg-surface-2 px-2 text-[12px] text-muted transition-colors hover:bg-line hover:text-text"
                  title={r}
                >
                  <span className="truncate">{r}</span>
                </button>
              </li>
            ))}
          </ul>
          <button type="button" onClick={clearQuestions} className="h-6 px-1 text-[12px] text-faint hover:text-text hover:underline">
            Clear
          </button>
        </div>
      )}

      <div aria-live="polite">
        {ask.isError && <p className="text-sm text-accent">{ask.error.message}</p>}
        {answer && !answer.answered && (
          <div className="flex flex-col gap-3 rounded-lg border border-dashed border-line-strong p-4">
            <p className="text-[13.5px] text-muted">{answer.message}</p>
            {answer.ai_note && <p className="text-[12px] text-faint">{answer.ai_note}</p>}
            {!!answer.suggestions.length && (
              <div className="flex flex-wrap gap-2">
                {answer.suggestions.map((s) => (
                  <button key={s} type="button" onClick={() => submit(s)} className="rounded border border-line px-2 py-1 text-[12.5px] text-highlight hover:bg-surface-2">
                    {s}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        {answer?.answered && answer.spec && (
          <article className="flex flex-col gap-1.5 rounded-lg border border-line bg-surface p-4" aria-label="Answer">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex min-w-0 flex-col gap-1.5">
                <InsightHeadline insight={answer.insight} fallback={answer.spec.title} />
                <p className="pl-6 text-[14px] text-muted">{answer.insight?.note}</p>
              </div>
              <SaveToDashboard spec={answer.spec} />
            </div>
            <ChartBody spec={answer.spec} rows={answer.rows} />
            <p className="mt-3 text-[12px] text-faint">
              {answer.answered_by === "ai" ? "Read by AI as" : "Read as"} {answer.understood.join(", ")}, from {answer.dataset_name}
              {dateRange(answer.date_from, answer.date_to)}. Not what you meant? Try naming the column.
            </p>
            {answer.ai_note && <p className="text-[12px] text-faint">{answer.ai_note}</p>}
            {answer.ai_action_id && <AiFeedback key={answer.ai_action_id} actionId={answer.ai_action_id} />}
            {answer.work && answer.dataset_id && (
              <AnswerWorkPanel work={answer.work} datasetId={answer.dataset_id} datasetName={answer.dataset_name ?? "your data"} />
            )}
          </article>
        )}
      </div>
    </div>
  );
}

function dateRange(from: string | null, to: string | null) {
  if (from && to) return ` (${from} to ${to})`;
  if (from) return ` (from ${from})`;
  if (to) return ` (up to ${to})`;
  return "";
}

/** Was the AI's reading right? Feeds the AI action log, so wrong readings can be found and fixed. */
function AiFeedback({ actionId }: { actionId: string }) {
  const feedback = useAskFeedback();
  if (feedback.isSuccess) return <p className="text-[12px] text-faint">Thanks, noted.</p>;
  return (
    <div className="flex items-center gap-2 text-[12px] text-faint">
      <span>Did the AI read this right?</span>
      {[
        { right: true, label: "Yes" },
        { right: false, label: "No" },
      ].map((b) => (
        <button
          key={b.label}
          type="button"
          disabled={feedback.isPending}
          onClick={() => feedback.mutate({ actionId, right: b.right })}
          className="rounded border border-line px-1.5 py-0.5 text-muted transition-colors hover:border-line-strong hover:text-text disabled:opacity-60"
        >
          {b.label}
        </button>
      ))}
      {feedback.isError && <span className="text-accent">{feedback.error.message}</span>}
    </div>
  );
}
