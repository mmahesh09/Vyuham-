import { LOGO_PIECES } from "@/components/layout/logo-shapes";

/** What the platform handles, as glyphs: bars, layers, a network, a table row and the Vyuham mark. Each fits a 24px box. */
const GLYPHS = [
  "M3 14h4v7H3zM10 9h4v12h-4zM17 3h4v18h-4z",
  "M12 2l10 5-10 5L2 7zM2 12l10 5 10-5v3l-10 5-10-5z",
  "M5 2a3 3 0 1 1 0 6 3 3 0 0 1 0-6zM5 16a3 3 0 1 1 0 6 3 3 0 0 1 0-6zM18 8a4 4 0 1 1 0 8 4 4 0 0 1 0-8z",
  "M2 4h20v4H2zM2 10h20v4H2zM2 16h20v4H2z",
];
const COLS = 11, ROWS = 7, STEP = 40;
/** The row the orange line passes through in each column: a trend that ends higher than it began. */
const TREND = [5, 5, 4, 5, 4, 3, 3, 2, 3, 1, 0];

/** Fills the space under the FAQ heading. Decoration only. */
export function GlyphField() {
  return (
    <svg viewBox={`0 0 ${COLS * STEP} ${ROWS * STEP}`} className="d-glyphs" aria-hidden>
      {Array.from({ length: COLS * ROWS }, (_, i) => {
        const col = i % COLS, row = Math.floor(i / COLS);
        const hot = row === TREND[col];
        const pick = (col + row * 2) % (GLYPHS.length + 1);
        return (
          <g key={i} transform={`translate(${col * STEP + 8} ${row * STEP + 8})`} data-hot={hot || undefined} opacity={hot || row > TREND[col] ? 1 : 0.4}>
            {pick < GLYPHS.length ? <path d={GLYPHS[pick]} /> : <path d={LOGO_PIECES.map((p) => p.d).join("")} transform="scale(0.03636)" />}
          </g>
        );
      })}
    </svg>
  );
}
