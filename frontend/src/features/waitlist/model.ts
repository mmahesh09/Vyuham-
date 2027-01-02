/** The early access waitlist. Mirrors backend/app/routers/waitlist.py. */
export const INTERESTS = [
  ["data_engineering", "Data Engineering"],
  ["data_analytics", "Data Analytics"],
  ["machine_learning", "Machine Learning"],
  ["ai_studio", "AI Studio"],
  ["agent_studio", "Agent Studio"],
  ["all", "All of Vyuham"],
] as const;
export const STATUSES = [
  ["pending", "Pending"],
  ["confirmed", "Confirmed"],
  ["invited", "Invited"],
  ["joined", "Joined"],
  ["unsubscribed", "Unsubscribed"],
] as const;
export type Interest = (typeof INTERESTS)[number][0];
export type WaitlistStatus = (typeof STATUSES)[number][0];

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** What is wrong with the address, or null. The backend checks it again. */
export function emailProblem(email: string): string | null {
  const v = email.trim();
  if (!v) return "Enter your email address.";
  return EMAIL.test(v) && v.length <= 254 ? null : "That doesn't look like an email address. Check it for typos.";
}

/** The link that led to the page, from `?from=`. */
export function sourceOf(search: string): "homepage" | "footer" | "direct" {
  const from = new URLSearchParams(search).get("from");
  return from === "homepage" || from === "footer" ? from : "direct";
}

/** What to tell a visitor when the API refused. `detail` is a sentence of ours, or a list of field errors. */
export async function problemOf(res: Response): Promise<string> {
  if (res.status === 429) return "Too many tries from your network. Wait an hour and try again.";
  const detail: unknown = (await res.json().catch(() => null))?.detail;
  if (res.status < 500 && typeof detail === "string") return detail;
  return res.status === 422 ? "Check what you entered and try again." : "That didn't work on our side. Try again in a minute.";
}
