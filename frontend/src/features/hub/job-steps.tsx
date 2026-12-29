import { Check, X } from "lucide-react";

import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";

import type { Job } from "./api";

/** What the server is doing, step by step, as it reports it. */
export function JobSteps({ job }: { job: Job }) {
  const done = job.steps.filter((s) => s.status === "done").length;
  return (
    <div>
      <p role="status" className="sr-only">
        {job.error ?? `${done} of ${job.steps.length} steps done`}
      </p>
      <ol className="flex flex-col">
        {job.steps.map((s) => (
          <li key={s.id} className="grid grid-cols-[28px_minmax(0,1fr)] items-start border-b border-line py-2.5 text-[13.5px] last:border-b-0">
            <span className="flex h-5 items-center">
              {s.status === "done" && <Check className="size-4 text-success" aria-hidden />}
              {s.status === "failed" && <X className="size-4 text-destructive" aria-hidden />}
              {s.status === "running" && <Spinner className="size-4 text-highlight" aria-hidden />}
              {s.status === "waiting" && <span className="ml-1 size-2 rounded-full border border-line-strong" />}
            </span>
            <span className="min-w-0">
              <span className={cn(s.status === "waiting" ? "text-faint" : "text-text")}>{s.label}</span>
              <span className="sr-only">, {s.status}</span>
              {s.detail && <span className={cn("block text-[12.5px] leading-relaxed break-words", s.status === "failed" ? "text-accent" : "text-muted")}>{s.detail}</span>}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}
