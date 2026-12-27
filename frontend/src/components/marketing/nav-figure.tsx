import type { NavFigureKind as Kind } from "@/content/navigation";

const COLS = 24, ROWS = 13, STEP = 10;

/** What each cell of the grid is: 0 unlit, 1 lit, 2 the orange part. */
const CELL: Record<Kind, (x: number, y: number) => 0 | 1 | 2> = {
  // Bars that grow to the right; the last one is the answer
  analytics: (x, y) => {
    const height = [3, 5, 4, 7, 6, 9, 8, 13][Math.floor(x / 3)];
    return x % 3 === 2 || ROWS - y > height ? 0 : x > 20 ? 2 : 1;
  },
  // Three sources run in and leave as one pipeline
  engineering: (x, y) => {
    if (x > 13) return y === 6 ? 2 : 0;
    const bend = Math.max(0, x - 7);
    return y === 6 || y === Math.min(6, 1 + bend) || y === Math.max(6, 11 - bend) ? 1 : 0;
  },
  // Rows from a table, either side of the line the model learned
  learning: (x, y) => {
    const side = x - 6 - y;
    if (Math.abs(side) < 2) return 0;
    return (x * x * 3 + y * y * 5 + x * y * 2) % 7 > 2 ? 0 : side > 0 ? 2 : 1;
  },
  // Monthly cohorts: each row starts later, and the edge is this month
  saas: (x, y) => {
    const month = Math.floor(x / 3) + Math.floor(y / 2);
    return x % 3 === 2 || y % 2 || month > 7 ? 0 : month === 7 ? 2 : 1;
  },
  // A waterfall: income, what each cost takes away, and what is left
  finance: (x, y) => {
    const [top, bottom] = [[0, 12], [0, 2], [2, 5], [5, 6], [3, 6], [3, 5], [5, 7], [7, 12]][Math.floor(x / 3)];
    return x % 3 === 2 || y < top || y > bottom ? 0 : x > 20 ? 2 : 1;
  },
  // A funnel; the narrow end is what was won
  sales: (x, y) => {
    const step = Math.floor(y / 3);
    return y % 3 === 2 || y > 10 || Math.abs(x - 11.5) > 11.5 - step * 3 ? 0 : step === 3 ? 2 : 1;
  },
  // A reading that stays between its limits, until the day it doesn't
  operations: (x, y) => {
    if (x === 17) return y < 7 ? 2 : 0;
    return ((y === 3 || y === 11) && x % 2 === 0) || y === [7, 7, 6, 7, 8, 8, 7, 6][x % 8] ? 1 : 0;
  },
  // </>
  developers: (x, y) => {
    const rise = Math.abs(y - 6);
    if (rise < 6 && [2 + rise, 3 + rise, 20 - rise, 21 - rise].includes(x) && (x < 8 || x > 15)) return 1;
    const slash = Math.round(14 - y * 0.45);
    return x === slash || x === slash - 1 ? 2 : 0;
  },
  // Two pages of text with one line marked
  resources: (x, y) => {
    const line = y / 2;
    const width = x < 12 ? [10, 9, 10, 7, 10, 9, 5][line] : [10, 10, 8, 10, 9, 10, 7][line];
    return y % 2 || x % 12 >= width ? 0 : x > 11 && y === 4 ? 2 : 1;
  },
  // The mark: three pieces around an open centre
  company: (x, y) => {
    const [dx, dy] = [x - 11.5, y - 6];
    const far = Math.hypot(dx, dy);
    const turn = ((Math.atan2(dy, dx) / Math.PI) * 180 + 450) % 120;
    return far < 3.4 || far > 6.6 || turn < 14 || turn > 106 ? 0 : dy < 2 && dx > 0 ? 2 : 1;
  },
};

const path = (kind: Kind, want: number) => {
  let d = "";
  for (let y = 0; y < ROWS; y++)
    for (let x = 0; x < COLS; x++) if (CELL[kind](x, y) === want) d += `M${x * STEP + STEP / 2} ${y * STEP + STEP / 2}h0`;
  return d;
};

/** A page or a menu drawn in dots, for the navbar and the Solutions page. Each dot is a line of no length with a round cap. */
export function NavFigure({ kind }: { kind: Kind }) {
  return (
    <svg viewBox={`0 0 ${COLS * STEP} ${ROWS * STEP}`} className="n-figure" aria-hidden>
      <path d={path(kind, 0)} />
      <path d={path(kind, 1)} data-lit />
      <path d={path(kind, 2)} data-hot />
    </svg>
  );
}
