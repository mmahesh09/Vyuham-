import type { Pipeline } from "@/features/platform/api";

export const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

export const localZone = () => (typeof Intl !== "undefined" ? Intl.DateTimeFormat().resolvedOptions().timeZone : "UTC");

/** "manual", "every hour", "daily at 06:00 (Asia/Kolkata)", "Mondays at 09:00 (UTC)". */
export function scheduleText(p: Pick<Pipeline, "schedule" | "hour" | "weekday" | "timezone">): string {
  if (p.schedule === "manual") return "manual";
  if (p.schedule === "hourly") return "every hour";
  const at = `${String(p.hour).padStart(2, "0")}:00 (${p.timezone})`;
  return p.schedule === "weekly" ? `${DAYS[p.weekday]}s at ${at}` : `daily at ${at}`;
}
