/** The kinds of feedback people pick, and the support category each is filed under (backend/app/support_schemas.py). */
export const FEEDBACK_KINDS = {
  bug: { label: "Bug report", category: "bug" },
  feature: { label: "Feature request", category: "feature" },
  usability: { label: "Usability feedback", category: "feature" },
  general: { label: "General feedback", category: "feature" },
} as const;
export type FeedbackKind = keyof typeof FEEDBACK_KINDS;

const MAX = 90;

/** The kind goes in the subject, so the staff inbox tells all four apart; then the start of the message. */
export function feedbackSubject(kind: FeedbackKind, body: string) {
  const line = body.trim().replace(/\s+/g, " ");
  return `${FEEDBACK_KINDS[kind].label}: ${line.length > MAX ? `${line.slice(0, MAX - 1).trimEnd()}…` : line}`;
}
