/**
 * Pure helpers for the Monaco SQL editor (monaco-sql-editor.tsx), kept free of Monaco and React so
 * monaco-support.test.ts can run them under plain Node.
 */
import { PARAM_PATTERN, quoteIdent, type Table } from "./params.ts";

export type Suggestion = {
  label: string;
  /** What gets typed in: column names are quoted when they need it. */
  insertText: string;
  kind: "table" | "column" | "keyword" | "function";
  detail: string;
  /** Sorts tables and columns ahead of keywords. */
  sortText: string;
};

/** DuckDB words worth suggesting. Not exhaustive: Monaco's own SQL tokenizer handles highlighting. */
export const KEYWORDS = [
  "SELECT", "FROM", "WHERE", "GROUP BY", "ORDER BY", "HAVING", "LIMIT", "OFFSET", "JOIN", "LEFT JOIN", "INNER JOIN",
  "FULL JOIN", "CROSS JOIN", "ON", "USING", "AS", "AND", "OR", "NOT", "IN", "IS NULL", "IS NOT NULL", "LIKE", "ILIKE",
  "BETWEEN", "CASE", "WHEN", "THEN", "ELSE", "END", "DISTINCT", "UNION", "UNION ALL", "EXCEPT", "INTERSECT", "WITH",
  "ASC", "DESC", "NULLS FIRST", "NULLS LAST", "OVER", "PARTITION BY", "QUALIFY", "FILTER", "WINDOW",
];
export const FUNCTIONS = [
  "COUNT", "SUM", "AVG", "MIN", "MAX", "MEDIAN", "STDDEV", "ROUND", "COALESCE", "NULLIF", "CAST", "TRY_CAST",
  "DATE_TRUNC", "DATE_PART", "STRFTIME", "STRPTIME", "NOW", "CURRENT_DATE", "LOWER", "UPPER", "TRIM", "LENGTH",
  "CONCAT", "SUBSTRING", "REPLACE", "REGEXP_MATCHES", "ROW_NUMBER", "RANK", "DENSE_RANK", "LAG", "LEAD",
  "STRING_AGG", "LIST", "APPROX_COUNT_DISTINCT", "PERCENTILE_CONT",
];

/** Everything to offer in the suggestion list: the workspace's tables and columns first, then SQL words. */
export function completionItems(tables: Table[]): Suggestion[] {
  const out: Suggestion[] = [];
  const seenColumns = new Map<string, Suggestion>();
  for (const t of tables) {
    out.push({ label: t.table, insertText: t.table, kind: "table", detail: `${t.dataset_name} · ${t.row_count.toLocaleString("en")} rows`, sortText: `0${t.table}` });
    for (const c of t.columns) {
      const existing = seenColumns.get(c.name);
      // One entry per column name; say which tables have it.
      if (existing) existing.detail += `, ${t.table}`;
      else {
        const s: Suggestion = { label: c.name, insertText: quoteIdent(c.name), kind: "column", detail: `${c.type} · ${t.table}`, sortText: `1${c.name}` };
        seenColumns.set(c.name, s);
        out.push(s);
      }
    }
  }
  for (const k of KEYWORDS) out.push({ label: k, insertText: k, kind: "keyword", detail: "keyword", sortText: `2${k}` });
  for (const f of FUNCTIONS) out.push({ label: f, insertText: f, kind: "function", detail: "function", sortText: `3${f}` });
  return out;
}

const unquote = (w: string) => (w.startsWith('"') && w.endsWith('"') && w.length > 1 ? w.slice(1, -1).replace(/""/g, '"') : w);

/** Markdown lines for hovering `word`: a table's dataset and size, or a column's type and the tables it's in. */
export function hoverFor(word: string, tables: Table[]): string[] | null {
  const w = unquote(word);
  const table = tables.find((t) => t.table === w);
  if (table)
    return [
      `**${table.table}** (table)`,
      `Dataset: ${table.dataset_name} · ${table.row_count.toLocaleString("en")} rows · ${table.columns.length} columns`,
    ];
  const hits = tables.flatMap((t) => t.columns.filter((c) => c.name === w || c.name.toLowerCase() === w.toLowerCase()).map((c) => ({ t, c })));
  if (!hits.length) return null;
  const { c } = hits[0];
  const lines = [`**${c.name}** (${c.type})`, `In ${hits.map((h) => h.t.table).join(", ")}`];
  if (c.empty_ratio) lines.push(`${Math.round(c.empty_ratio * 100)}% empty`);
  return lines;
}

/**
 * The identifier under a 1-based `column`: a whole `"quoted name"` (which can hold spaces) or a bare word.
 * Returns 1-based start/end columns (end exclusive), like Monaco's ranges.
 */
export function wordAt(line: string, column: number): { word: string; start: number; end: number } | null {
  const i = column - 1;
  for (const m of line.matchAll(/"(?:[^"]|"")*"/g)) {
    if (i >= m.index && i < m.index + m[0].length) return { word: m[0], start: m.index + 1, end: m.index + 1 + m[0].length };
  }
  for (const m of line.matchAll(/[A-Za-z_][A-Za-z0-9_]*/g)) {
    if (i >= m.index && i <= m.index + m[0].length) return { word: m[0], start: m.index + 1, end: m.index + 1 + m[0].length };
  }
  return null;
}

/** 1-based line/column ranges of every `{{param}}`, for the highlight. */
export function paramRanges(text: string): { line: number; start: number; end: number }[] {
  const out: { line: number; start: number; end: number }[] = [];
  const re = new RegExp(PARAM_PATTERN, "g");
  text.split("\n").forEach((line, i) => {
    for (const m of line.matchAll(re)) out.push({ line: i + 1, start: m.index + 1, end: m.index + 1 + m[0].length });
  });
  return out;
}

/** "#rgb", "#rrggbb", "rgb(r, g, b)" or "rgb(r g b)" → "#rrggbb" (Monaco themes can't use CSS variables). */
export function cssColorToHex(value: string, fallback: string): string {
  const v = value.trim();
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(v);
  if (short) return `#${short.slice(1).map((d) => d + d).join("")}`.toLowerCase();
  if (/^#[0-9a-f]{6}$/i.test(v)) return v.toLowerCase();
  if (/^#[0-9a-f]{8}$/i.test(v)) return v.slice(0, 7).toLowerCase();
  const rgb = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/i.exec(v);
  if (rgb) return `#${rgb.slice(1, 4).map((n) => Math.min(255, Number(n)).toString(16).padStart(2, "0")).join("")}`;
  return fallback;
}
