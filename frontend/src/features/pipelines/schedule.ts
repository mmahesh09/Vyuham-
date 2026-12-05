import type { Pipeline } from "@/features/platform/api";

export const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

export const localZone = () => (typeof Intl !== "undefined" ? Intl.DateTimeFormat().resolvedOptions().timeZone : "UTC");

/** "manual", "every hour", "daily at 06:00 (Asia/Kolkata)", "Mondays at 09:00 (UTC)", "every 15 minutes (UTC)",
 * "on cron 30 9 * * 1-5 (UTC)". */
export function scheduleText(p: Pick<Pipeline, "schedule" | "hour" | "weekday" | "timezone"> & Partial<Pick<Pipeline, "interval_minutes" | "cron">>): string {
  if (p.schedule === "manual") return "manual";
  if (p.schedule === "hourly") return "every hour";
  if (p.schedule === "interval") return `every ${intervalText(p.interval_minutes ?? 60)} (${p.timezone})`;
  if (p.schedule === "cron") return `on cron ${p.cron ?? ""} (${p.timezone})`;
  const at = `${String(p.hour).padStart(2, "0")}:00 (${p.timezone})`;
  return p.schedule === "weekly" ? `${DAYS[p.weekday]}s at ${at}` : `daily at ${at}`;
}

/** 15 → "15 minutes", 120 → "2 hours", 90 → "90 minutes". */
export function intervalText(minutes: number): string {
  if (minutes % 60 === 0) return minutes === 60 ? "hour" : `${minutes / 60} hours`;
  return `${minutes} minutes`;
}
