import type { NavFigureKind as Kind } from "@/content/navigation";

const COLS = 24, ROWS = 13, STEP = 10;

/** What each cell of the grid is: 0 unlit, 1 lit, 2 the orange part. */
const CELL: Record<Kind, (x: number, y: number) => 0 | 1 | 2> = {
  // Six tiles of one workspace
  platform: (x, y) => {
    const tx = x % 8, ty = y % 7;
    if (tx === 7 || ty === 6) return 0;
    const edge = tx === 0 || tx === 6 || ty === 0 || ty === 5;
    return x > 15 && y < 6 ? 2 : edge ? 1 : 0;
  },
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
  // A table with one column masked
  governance: (x, y) => {
    if (y % 2) return 0;
    if (x >= 10 && x <= 14) return y > 0 ? 2 : 1;
    return (x <= 7 && (y === 0 || x < 4 + ((y * 3) % 5))) || (x >= 17 && (y === 0 || x < 20 + ((y * 5) % 4))) ? 1 : 0;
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
  // A stack of disks
  databases: (x, y) => {
    const from = y === 0 || y === 12 ? 7 : 5;
    if (x < from || x > 23 - from) return 0;
    if (y % 4 === 0) return y === 4 ? 2 : 1;
    return x === 5 || x === 18 ? 1 : 0;
  },
  // Shelves, one box picked out
  warehouses: (x, y) => {
    const shelf = Math.floor(y / 4), box = Math.floor(x / 5);
    if (y % 4 === 3 || y === 12) return 1;
    if (x % 5 === 4 || x > 23 || (box * 3 + shelf * 2) % 4 === 0 || y % 4 === 0) return 0;
    return box === 2 && shelf === 1 ? 2 : 1;
  },
  // Two files, one shared
  storage: (x, y) => {
    const left = x < 12, at = left ? x - 1 : x - 13;
    if (at < 0 || at > 9) return 0;
    const line = y > 3 && y < 11 && y % 2 === 0 && at > 1 && at < 8;
    return at === 0 || at === 9 || y === 0 || y === 12 || line ? (left ? 1 : 2) : 0;
  },
  // A spark
  models: (x, y) => {
    const dx = Math.abs(x - 11.5), dy = Math.abs(y - 6);
    if (dx * dy < 5 && dx < 7 && dx + dy < 8) return 2;
    return dx > 8 && (dx + dy * 2) % 4 < 1 ? 1 : 0;
  },
  // A page: its heading, then the words
  guide: (x, y) => (y % 2 ? 0 : y === 0 ? (x < 12 ? 2 : 0) : x < [0, 0, 22, 24, 20, 23, 13][y / 2] ? 1 : 0),
  // A call out, and the answer back
  api: (x, y) => {
    if ((y === 3 && x > 1 && x < 22) || (x + Math.abs(y - 3) === 21 && Math.abs(y - 3) < 4)) return 1;
    return (y === 9 && x > 1 && x < 22) || (x - Math.abs(y - 9) === 2 && Math.abs(y - 9) < 4) ? 2 : 0;
  },
  // One alert, sent to three places
  webhooks: (x, y) => {
    if (x < 10) return y === 6 ? 2 : 0;
    const bend = Math.max(0, 16 - x);
    return y === 6 || y === Math.min(6, 1 + bend) || y === Math.max(6, 11 - bend) ? 1 : 0;
  },
  // Releases down a line, the newest on top
  changelog: (x, y) => {
    const row = y % 5, first = y < 3;
    if (x < 3) return row < 3 ? (first ? 2 : 1) : x === 1 ? 1 : 0;
    return (row === 0 && x > 5 && x < 16) || (row === 2 && x > 5 && x < 23) ? (first && row === 0 ? 2 : 1) : 0;
  },
  // </>
  developers: (x, y) => {
    const rise = Math.abs(y - 6);
    if (rise < 6 && [2 + rise, 3 + rise, 20 - rise, 21 - rise].includes(x) && (x < 8 || x > 15)) return 1;
    const slash = Math.round(14 - y * 0.45);
    return x === slash || x === slash - 1 ? 2 : 0;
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
