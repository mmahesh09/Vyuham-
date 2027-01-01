/** Jobs as the API returns them (backend/app/job_history.py), and how they read on screen. No imports, so it's easy to test. */

export const KINDS = ["sync", "pipeline", "refresh", "quality"] as const;
export type JobKind = (typeof KINDS)[number];
export const STATUSES = ["running", "queued", "waiting", "completed", "failed", "cancelled", "skipped"] as const;
export type JobStatus = (typeof STATUSES)[number];

export type Job = {
  kind: JobKind;
  id: string;
  target_id: string;
  name: string;
  status: string;
  trigger: string;
  started_by: string | null;
  created_at: string;
  started_at: string | null;
  /** An automatic retry, waiting until then. */
  starts_at: string | null;
  finished_at: string | null;
  duration_ms: number | null;
  rows_read: number | null;
  rows_written: number | null;
  rows_rejected: number | null;
  error: string | null;
};
export type JobStep = { id: string; name: string; status: string; rows: number | null; duration_ms: number | null; error: string | null; logs: string[] };
export type JobDetail = Job & { attempt: number; steps: JobStep[]; notes: string[] };

export const KIND_LABEL: Record<JobKind, string> = { sync: "Sync", pipeline: "Pipeline", refresh: "Table refresh", quality: "Quality check" };

const STATUS_LABEL: Record<string, string> = {
  queued: "Queued", waiting: "Waiting", running: "Running", completed: "Completed", failed: "Failed", cancelled: "Cancelled", skipped: "Skipped",
  pending: "Not started", not_run: "Not part of this run",
};
export const statusLabel = (status: string) => STATUS_LABEL[status] ?? status;

/** A person stopping a job isn't a failure, so it isn't red. */
export const statusTone = (status: string) =>
  status === "completed" ? "success" : status === "failed" ? "failed" : status === "running" ? "running" : status === "waiting" ? "warning" : "queued";

const TRIGGER_LABEL: Record<string, string> = {
  manual: "By hand", schedule: "Schedule", retry: "Retry", backfill: "Backfill", create: "First load", refresh: "After new data",
};
export function startedBy(job: Pick<Job, "kind" | "trigger" | "started_by">) {
  if (job.started_by) return job.trigger === "backfill" ? `${job.started_by}, backfill` : job.started_by;
  if (job.trigger === "upstream") return job.kind === "pipeline" ? "Another pipeline" : "New data in its source";
  return TRIGGER_LABEL[job.trigger] ?? job.trigger;
}

export const isActive = (job: Pick<Job, "status">) => job.status === "running" || job.status === "queued";

/** Where the thing that ran lives. */
export const jobHref = (job: Pick<Job, "kind" | "target_id">) =>
  ({ sync: `/data/${job.target_id}`, quality: `/data/${job.target_id}?tab=quality`, pipeline: `/pipelines/${job.target_id}`, refresh: `/dynamic-tables/${job.target_id}` })[job.kind];

/** The request that runs this again. It goes to the route that started it, which checks who may. */
export function runAgain(job: Job, steps: JobStep[] = []): { label: string; path: string; body?: unknown } | null {
  if (isActive(job) || job.status === "waiting") return null;
  if (job.kind === "sync") return { label: "Sync again", path: `/datasets/${job.target_id}/sync` };
  if (job.kind === "quality") return { label: "Check again", path: `/datasets/${job.target_id}/quality/run` };
  if (job.kind === "refresh") return { label: "Refresh again", path: `/dynamic-tables/${job.target_id}/refresh`, body: { full: false } };
  const failed = steps.filter((s) => s.status === "failed").map((s) => s.id);
  if (job.status === "failed" && failed.length)
    return {
      label: failed.length === 1 ? "Run again from the failed step" : "Run again from the failed steps",
      path: `/pipelines/${job.target_id}/runs`,
      body: { retry_of: job.id, only_steps: failed },
    };
  return { label: "Run again", path: `/pipelines/${job.target_id}/runs`, body: {} };
}

/** "42 s", "1 min 34 s": whole units, as on a clock. */
export function duration(ms: number | null | undefined) {
  if (ms == null) return "–";
  if (ms < 1000) return `${ms} ms`;
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return s % 60 ? `${m} min ${s % 60} s` : `${m} min`;
  return m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${Math.floor(m / 60)} h`;
}

/** How long it took, or has been running so far. */
export const jobDuration = (job: Pick<Job, "status" | "duration_ms" | "started_at">, now = Date.now()) =>
  job.status === "running" && job.started_at ? duration(Math.max(0, now - Date.parse(job.started_at))) : duration(job.duration_ms);

/** "12 min ago", "Yesterday", and "in 4 min" for what hasn't started. */
export function when(at: string | null, now = Date.now()) {
  if (!at) return "–";
  const s = Math.round((now - Date.parse(at)) / 1000);
  const ahead = s < 0;
  const n = Math.abs(s);
  const text = n < 60 ? null : n < 3600 ? `${Math.floor(n / 60)} min` : n < 86_400 ? `${Math.floor(n / 3600)} h` : `${Math.floor(n / 86_400)} d`;
  if (!text) return ahead ? "in under a minute" : "Just now";
  return ahead ? `in ${text}` : `${text} ago`;
}

/** When a waiting retry begins. Once its time has come it goes as soon as a worker is free. */
export const starts = (at: string, now = Date.now()) => (Date.parse(at) > now ? `Starts ${when(at, now)}` : "Starts soon");
