import type { CSSProperties } from "react";

/* Shared marketing layout + type tokens (8px grid). Inter, tight display tracking, one container width. */
export const container = "mx-auto w-full max-w-[1240px] px-[clamp(20px,5vw,48px)]";
export const sectionY = "py-[clamp(72px,12vw,160px)]";
export const h2 = "text-balance text-[clamp(34px,4.6vw,60px)] font-semibold leading-[1.04] tracking-[-0.04em] text-white";
export const quiet = "text-faint"; // the second, quieter clause: same weight, hierarchy from colour
export const body = "text-[17px] leading-[1.7] text-muted";
export const card = "rounded-[14px] border border-line bg-surface";
export const delay = (ms: number) => ({ "--delay": `${ms}ms` }) as CSSProperties;
