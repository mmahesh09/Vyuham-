"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { errorText, schedulePreview, type Pipeline, type RetryPolicy } from "@/features/platform/api";
import { useDebounced } from "@/lib/use-debounced";

/** "Every [15] [minutes|hours]", stored as minutes (5 to 1440: the server's limits). */
export function EveryField({ minutes, onChange }: { minutes: number; onChange: (minutes: number) => void }) {
  const [unit, setUnit] = useState<"minutes" | "hours">(minutes % 60 === 0 ? "hours" : "minutes");
  const per = unit === "hours" ? 60 : 1;
  return (
    <div className="flex flex-col gap-1 text-[12px] text-faint">
      <span id="every-label">Every</span>
      <div className="flex gap-2" role="group" aria-labelledby="every-label">
        <Input
          type="number" inputMode="numeric" className="w-[80px]" aria-label={`Number of ${unit}`}
          min={unit === "hours" ? 1 : 5} max={unit === "hours" ? 24 : 1440} step={1}
          value={Math.round(minutes / per)}
          onChange={(e) => onChange(Math.max(0, Math.round(Number(e.target.value) || 0)) * per)}
        />
        <NativeSelect
          value={unit} aria-label="Unit"
          onChange={(e) => {
            const next = e.target.value as "minutes" | "hours";
            setUnit(next);
            onChange(next === "hours" ? Math.max(60, Math.round(minutes / 60) * 60) : minutes);
          }}
        >
          <option value="minutes">minutes</option>
          <option value="hours">hours</option>
        </NativeSelect>
      </div>
    </div>
  );
}

/** How often a failed run is tried again by itself, and how long it waits (the server's limits: 5 times, 60 minutes). */
export function RetryField({ value, onChange }: { value: RetryPolicy | null; onChange: (v: RetryPolicy | null) => void }) {
  const delays = [...new Set([1, 5, 15, 30, 60, value?.delay_minutes ?? 5])].sort((a, b) => a - b);
  return (
    <div className="flex flex-col gap-1 text-[12px] text-faint">
      <span id="retry-label" title="Only failures that can clear up on their own, such as a database that couldn't be reached. Mistakes in a step aren't retried.">
        If a run fails
      </span>
      <div className="flex gap-2" role="group" aria-labelledby="retry-label">
        <NativeSelect
          value={value?.max_retries ?? 0} aria-label="Automatic retries"
          onChange={(e) => {
            const times = Number(e.target.value);
            onChange(times ? { max_retries: times, delay_minutes: value?.delay_minutes ?? 5 } : null);
          }}
        >
          <option value={0}>Don’t retry</option>
          {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n === 1 ? "Retry once" : `Retry ${n} times`}</option>)}
        </NativeSelect>
        {value && (
          <NativeSelect value={value.delay_minutes} aria-label="Wait before each retry" onChange={(e) => onChange({ ...value, delay_minutes: Number(e.target.value) })}>
            {delays.map((m) => <option key={m} value={m}>after {m} min</option>)}
          </NativeSelect>
        )}
      </div>
    </div>
  );
}

type Fields = { schedule: Pipeline["schedule"]; hour: number; weekday: number; timezone: string; intervalMinutes: number; cron: string };

const at = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** "Next runs: Thu 4 Dec, 09:30 · … (≈ 5 a day)", or why the schedule can't be saved. Worked out by the server. */
export function SchedulePreviewLine({ settings }: { settings: Fields }) {
  const body = useDebounced(
    {
      schedule: settings.schedule, hour: settings.hour, weekday: settings.weekday, timezone: settings.timezone,
      interval_minutes: settings.schedule === "interval" ? settings.intervalMinutes : null,
      cron: settings.schedule === "cron" ? settings.cron : null,
    },
    400,
  );
  const q = useQuery({
    queryKey: ["schedule-preview", body],
    queryFn: () => schedulePreview(body),
    enabled: body.schedule !== "manual",
    retry: false,
    staleTime: 60_000,
  });
  return (
    <p id="schedule-preview" aria-live="polite" className="basis-full text-[12px] text-faint">
      {q.isError ? (
        <span className="text-accent">{errorText(q.error).replace(/^Value error, /, "")}</span>
      ) : q.data ? (
        <>
          Next runs (your time): {q.data.next_runs.map(at).join(" · ")}
          {q.data.runs_per_day != null && q.data.runs_per_day > 1 && <> · ≈ {Math.round(q.data.runs_per_day)} runs a day</>}
        </>
      ) : (
        "Working out the next runs…"
      )}
    </p>
  );
}
