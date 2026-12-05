import type { StatusTone } from "@/components/app/status";

import type { Dataset } from "./api";

const HOUR = 3_600_000;

/** How long a synced dataset may go without a sync before it counts as stale: its cadence plus slack. */
const STALE_AFTER: Record<string, number> = { hourly: 2 * HOUR, daily: 26 * HOUR };

/** A dataset's freshness from its sync settings. Uploads (no schedule) are never stale. */
export function freshnessOf(d: Dataset, now = Date.now()): { tone: StatusTone; label: string } {
  if (d.sync_started_at && !d.sync_finished_at) return { tone: "running", label: "Syncing" };
  if (d.sync_error) return { tone: "failed", label: "Sync failed" };
  const limit = d.refresh ? STALE_AFTER[d.refresh] : undefined;
  if (limit && d.last_synced_at && now - Date.parse(d.last_synced_at) > limit) return { tone: "stale", label: "Stale" };
  if (d.refresh && d.refresh !== "manual") return { tone: "success", label: "Fresh" };
  return { tone: "idle", label: d.last_synced_at ? "Manual" : "Static" };
}
