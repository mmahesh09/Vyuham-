import { cn } from "@/lib/utils";

/** The one status vocabulary for runs, syncs, refreshes and checks. */
export type StatusTone = "success" | "running" | "queued" | "failed" | "warning" | "stale" | "paused" | "idle";

const DOT: Record<StatusTone, string> = {
  success: "bg-success",
  running: "bg-primary",
  queued: "bg-faint",
  failed: "bg-destructive",
  warning: "bg-warning",
  stale: "bg-warning",
  paused: "bg-line-strong",
  idle: "bg-line-strong",
};

const LABEL: Record<StatusTone, string> = {
  success: "Succeeded",
  running: "Running",
  queued: "Queued",
  failed: "Failed",
  warning: "Warning",
  stale: "Stale",
  paused: "Paused",
  idle: "Never run",
};

/** Maps the backend's run / refresh / sync status strings onto a tone. Unknown strings read as idle. */
export function toneOf(status: string | null | undefined): StatusTone {
  switch ((status ?? "").toLowerCase()) {
    case "success":
    case "succeeded":
    case "ok":
    case "passed":
    case "pass":
    case "completed":
    case "done":
    case "fresh":
    case "active":
      return "success";
    case "running":
    case "refreshing":
    case "syncing":
    case "in_progress":
      return "running";
    case "queued":
    case "pending":
    case "scheduled":
      return "queued";
    case "failed":
    case "failure":
    case "error":
    case "fail":
    case "cancelled":
    case "canceled":
      return "failed";
    case "warning":
    case "warn":
      return "warning";
    case "stale":
    case "late":
      return "stale";
    case "paused":
    case "disabled":
    case "suspended":
      return "paused";
    default:
      return "idle";
  }
}

/** A dot plus a word. `label` overrides the default word for the tone. */
export function Status({ tone, label, className }: { tone: StatusTone; label?: React.ReactNode; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 whitespace-nowrap text-[12.5px] text-muted", className)}>
      <span className={cn("size-1.5 shrink-0 rounded-full", DOT[tone], tone === "running" && "animate-pulse")} aria-hidden />
      {label ?? LABEL[tone]}
    </span>
  );
}

/** Just the dot, for dense places (canvas nodes, tree rows). Carries its meaning as a title. */
export function StatusDot({ tone, title, className }: { tone: StatusTone; title?: string; className?: string }) {
  return <span role="img" aria-label={title ?? LABEL[tone]} title={title ?? LABEL[tone]} className={cn("inline-block size-1.5 shrink-0 rounded-full", DOT[tone], className)} />;
}
