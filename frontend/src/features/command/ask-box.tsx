"use client";

import { History, Loader2, Sparkle } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { ChartBody, InsightHeadline } from "@/features/dashboards/insight-card";

import { AnswerWorkPanel } from "./answer-work";
import { useAsk, useAskSuggestions } from "./ask-api";
import { clearQuestions, rememberQuestion, useRecentQuestions } from "./recent-questions";
import { SaveToDashboard } from "./save-to-dashboard";

/** Home's question box: rule-based answers for now (AI next round), each one a chart you can save. */
export function AskBox() {
  const params = useSearchParams();
  const [q, setQ] = useState(params.get("q") ?? "");
  const ask = useAsk();
  const suggestions = useAskSuggestions();
  const recent = useRecentQuestions();
  const asked = useRef<string | null>(null);

  // A question passed in from the command menu (?q=…) is asked straight away.
  useEffect(() => {
    const fromUrl = params.get("q");
    if (fromUrl && asked.current !== fromUrl) {
      asked.current = fromUrl;
      setQ(fromUrl);
      ask.mutate(fromUrl, { onSuccess: (a) => a.answered && rememberQuestion(fromUrl) });
    }
  }, [params, ask]);

  const submit = (question: string) => {
    if (question.trim().length < 2) return;
    setQ(question);
    const asking = question.trim();
    ask.mutate(asking, { onSuccess: (a) => a.answered && rememberQuestion(asking) });
  };
  const answer = ask.data;

  return (
    <div className="flex flex-col gap-2.5">
      <form
        data-tour="ask"
        onSubmit={(e) => {
          e.preventDefault();
          submit(q);
        }}
        className="flex flex-wrap items-center gap-1.5 rounded-lg border border-line-strong bg-surface p-1 pl-1 transition-colors focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/20"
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
              Read as {answer.understood.join(", ")}, from {answer.dataset_name}
              {answer.date_from && answer.date_to ? ` (${answer.date_from} to ${answer.date_to})` : ""}. Not what you meant? Try naming the column.
            </p>
            {answer.work && answer.dataset_id && (
              <AnswerWorkPanel work={answer.work} datasetId={answer.dataset_id} datasetName={answer.dataset_name ?? "your data"} />
            )}
          </article>
        )}
      </div>
    </div>
  );
}
