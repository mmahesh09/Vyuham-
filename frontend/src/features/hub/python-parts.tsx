import { Status, type StatusTone } from "@/components/app/status";

import type { EnvironmentStatus, Overview, Vulnerability } from "./python-api";
import { InlineAlert } from "@/components/app/inline-alert";

export const ENVIRONMENT: Record<EnvironmentStatus, { tone: StatusTone; label: string }> = {
  draft: { tone: "idle", label: "Not installed" },
  queued: { tone: "queued", label: "Waiting to install" },
  running: { tone: "running", label: "Installing" },
  failed: { tone: "failed", label: "Install failed" },
  ready: { tone: "success", label: "Installed" },
  changed: { tone: "warning", label: "Changed since install" },
};
export const EnvironmentState = ({ status }: { status: EnvironmentStatus }) => <Status {...ENVIRONMENT[status]} />;

/** Installing needs a separate service that not every Vyuham has. Say so before someone fills in a list. */
export function RunnerNote({ runner }: { runner: Overview["runner"] }) {
  if (runner === "ready") return null;
  return (
    <InlineAlert tone="info">
      {runner === "none"
        ? "This server has no package runner, so environments can be planned, checked and exported here, but not installed. Self-hosted Vyuham can add one."
        : "The package runner isn't answering right now. You can still plan, check and export environments."}
    </InlineAlert>
  );
}

export function Vulnerabilities({ found }: { found: Vulnerability[] }) {
  if (!found.length) return null;
  return (
    <ul className="flex flex-col gap-1.5 text-[12.5px]">
      {found.map((v, n) => (
        <li key={v.id ?? n} className="text-muted">
          {v.link ? (
            <a href={v.link} target="_blank" rel="noopener noreferrer" className="font-mono text-accent underline underline-offset-4">
              {v.id}
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
          ) : (
            <span className="font-mono text-accent">{v.id ?? "Known problem"}</span>
          )}{" "}
          {v.summary} {v.fixed_in.length > 0 && <span className="text-faint">Fixed in {v.fixed_in.join(", ")}.</span>}
        </li>
      ))}
    </ul>
  );
}
