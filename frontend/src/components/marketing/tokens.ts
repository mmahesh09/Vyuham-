import type { CSSProperties } from "react";

/* Shared marketing layout + type tokens (direction C, 8px grid). Inter Tight headings, Inter text. */
export const container = "mx-auto w-full max-w-[1200px] px-[clamp(16px,4vw,32px)]";
export const sectionY = "py-[clamp(64px,8vw,112px)]";
export const h1 = "font-display text-balance text-[clamp(44px,7vw,84px)] font-semibold leading-[1.02] tracking-[-0.035em] text-text";
export const h2 = "font-display text-balance text-[clamp(32px,4vw,48px)] font-semibold leading-[1.06] tracking-[-0.03em] text-text";
export const h3 = "font-display text-[19px] font-semibold leading-snug tracking-[-0.02em] text-text";
/** The big one-line moments (a statement between sections). */
export const statement = h2;
export const quiet = "text-faint"; // the second, quieter clause: same weight, hierarchy from colour
export const body = "text-[16px] leading-[1.6] text-muted";
export const lede = "text-[18px] leading-[1.6] text-muted";
/** A raised panel: surface, hairline, 14px corners. */
export const card = "rounded-2xl border border-line bg-surface";
/** An inset well inside a card (code, a mini table, a pipeline step). */
export const well = "rounded-lg border border-line-strong bg-bg";
export const delay = (ms: number) => ({ "--delay": `${ms}ms` }) as CSSProperties;
/** The second, slanted line of a two-line headline (homepage). */
export const accentLine = "italic font-normal";
/** Pill-shaped button geometry (homepage hero). */
export const pill = "inline-flex h-11 items-center justify-center gap-2 rounded-full px-6 text-[15px] font-medium";
