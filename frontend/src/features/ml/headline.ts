import type { Model } from "./api";

const nf = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
export const formatScore = (n: number) => nf.format(n);

/** A share as a percentage that never rounds up to a perfect 100% (or down to 0%). */
export function percent(share: number): string {
  const p = share * 100;
  if (p > 99 && p < 100) return "over 99%";
  if (p > 0 && p < 1) return "under 1%";
  return `${Math.round(p)}%`;
}

/**
 * How good the model is, in plain words and always next to guessing. The backend decides whether guessing was beaten
 * from scores that treat every value equally, so plain accuracy can be lower than guessing on a lopsided column: then the
 * sentence uses the score that decided it.
 */
export function headline(m: Pick<Model, "target" | "task" | "result">): { title: string; detail: string } {
  const { metrics: s, baseline: b, beat_baseline } = m.result!;
  if (m.task === "classification") {
    const plain = s.accuracy > b.accuracy;
    const detail =
      plain || !beat_baseline
        ? `Right ${percent(s.accuracy)} of the time. Always guessing the most common value would be right ${percent(b.accuracy)} of the time.`
        : `It finds ${percent(s.balanced_accuracy)} of each value on average. Always guessing the most common value would find ${percent(b.balanced_accuracy)}.`;
    return { title: beat_baseline ? `This model can predict ${m.target}` : `This model didn't beat guessing`, detail };
  }
  const detail =
    s.mae < b.mae || !beat_baseline
      ? `Off by ${formatScore(s.mae)} on average. Always guessing the average would be off by ${formatScore(b.mae)}.`
      : `Its large misses are smaller: a typical error of ${formatScore(s.rmse)}, against ${formatScore(b.rmse)} for always guessing the average.`;
  return { title: beat_baseline ? `This model can predict ${m.target}` : `This model didn't beat guessing`, detail };
}
