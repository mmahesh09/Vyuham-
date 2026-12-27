/**
 * The question engine behind the public demo (/try). It runs in the visitor's browser over the sample shop's 5,475
 * orders (public/demo/orders.json: no names, emails or phone numbers), so every total, chart and row is worked out
 * on the spot. Like the product with AI off, it reads questions by rules and says so when it can't.
 */

export type Order = { id: number; day: number; channel: string; region: string; product: string; quantity: number; status: string; revenue: number };
export type Shop = { orders: Order[]; start: number; values: Record<Dimension, string[]> };

export const MEASURES = { revenue: "Revenue", orders: "Orders", average: "Average order", units: "Units sold" } as const;
export const GROUPS = { month: "Month", channel: "Channel", region: "Region", product: "Product", status: "Status" } as const;
export type Measure = keyof typeof MEASURES;
export type Group = keyof typeof GROUPS;
export type Dimension = Exclude<Group, "month">;
export const DIMENSIONS: Dimension[] = ["channel", "region", "product", "status"];

/** What a question asks for. `from` and `to` are days since the first order, both included. */
export type Plan = {
  measure: Measure;
  group: Group;
  filters: Partial<Record<Dimension, string>>;
  from: number;
  to: number;
  period: string;
  top: number;
  lowest: boolean;
};
export type Part = { key: string; label: string; value: number; orders: Order[] };
export type Answer = { parts: Part[]; total: number; used: Order[]; headline: string; sql: string };

const DAY = 86_400_000;
const CODE = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-_";
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
export const LAST_DAY = 364;
export const EVERYTHING = { from: 0, to: LAST_DAY, period: "all 12 months" };

type Packed = { start: string; firstId: number; channel: string[]; region: string[]; product: string[]; price: number[]; status: string[]; rows: string };

/** Six characters an order: day (2), channel and region, product, quantity, status. */
export function unpack(data: Packed): Shop {
  const orders: Order[] = [];
  const at = (i: number) => CODE.indexOf(data.rows[i]);
  for (let i = 0; i < data.rows.length; i += 6) {
    const place = at(i + 2);
    const product = at(i + 3);
    const quantity = at(i + 4);
    orders.push({
      id: data.firstId + i / 6,
      day: at(i) * 64 + at(i + 1),
      channel: data.channel[place >> 2],
      region: data.region[place & 3],
      product: data.product[product],
      quantity,
      status: data.status[at(i + 5)],
      revenue: data.price[product] * quantity,
    });
  }
  return { orders, start: Date.parse(`${data.start}T00:00:00Z`), values: { channel: data.channel, region: data.region, product: data.product, status: data.status } };
}

export const dateOf = (shop: Shop, day: number) => new Date(shop.start + day * DAY);
const iso = (shop: Shop, day: number) => dateOf(shop, day).toISOString().slice(0, 10);
export const showDate = (shop: Shop, day: number) =>
  dateOf(shop, day).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** The days of a calendar month in the sample year, which runs December 2025 to November 2026. */
function monthDays(shop: Shop, month: number) {
  const year = month === 11 ? 2025 : 2026;
  return {
    from: (Date.UTC(year, month, 1) - shop.start) / DAY,
    to: (Date.UTC(year, month + 1, 0) - shop.start) / DAY,
    period: `${MONTHS[month][0].toUpperCase()}${MONTHS[month].slice(1)} ${year}`,
  };
}

const WORDS: [RegExp, Partial<Plan>][] = [
  [/\b(average|avg|mean|typical|aov)\b/, { measure: "average" }],
  [/\b(units?|quantity|items?|pieces)\b/, { measure: "units" }],
  [/\b(revenue|sales|money|earn\w*|income|turnover)\b/, { measure: "revenue" }],
  [/\b(orders?|how many|count|number of|purchases)\b/, { measure: "orders" }],
];
const BY: [RegExp, Group][] = [
  [/\b(months?|monthly|over time|trend|growth)\b/, "month"],
  [/\b(channels?|source|marketing)\b/, "channel"],
  [/\b(regions?|area|where|zone)\b/, "region"],
  [/\b(products?|items?|selling|sellers?)\b/, "product"],
  [/\b(status|refund\w*|paid)\b/, "status"],
];

/** Things people ask that the sample has no answer to. Refusing beats answering a different question. */
const CANNOT = /\b(profit\w*|margin\w*|costs?|customers?|clients?|who|cit(y|ies)|countr(y|ies)|stock|inventory|discounts?|why|forecast\w*|predict\w*|next|will|weeks?|weekly|days?|daily|hours?|today|yesterday|years?|yearly|stores?|categor\w+|brands?)\b/;

/** Reads a question. Returns null when nothing in it matches the sample, so the screen can say what it does understand. */
export function read(shop: Shop, question: string): Plan | null {
  const q = question.toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, " ");

  const filters: Plan["filters"] = {};
  for (const dim of DIMENSIONS)
    for (const value of shop.values[dim]) {
      const words = value.toLowerCase();
      const last = words.split(" ").at(-1)!;
      if (new RegExp(`\\b(${words}|${dim === "product" ? `${last}s?` : words})\\b`).test(q)) filters[dim] = value;
    }
  if (/\brefund/.test(q)) filters.status = "refunded";

  let range: Pick<Plan, "from" | "to" | "period"> = EVERYTHING;
  const named = MONTHS.findIndex((m) => new RegExp(`\\b(${m}|${m.slice(0, 3)})\\b`).test(m === "may" ? (/\b(in|for|during|by) may\b/.exec(q)?.[0] ?? "") : q));
  const recent = /\blast (\d+) (day|week|month)s?\b/.exec(q);
  if (named >= 0) range = monthDays(shop, named);
  else if (/\b(last|this|latest) month\b/.test(q)) range = monthDays(shop, 10);
  else if (/\b(last|this) quarter\b/.test(q)) range = { from: monthDays(shop, 8).from, to: LAST_DAY, period: "September to November 2026" };
  else if (recent) {
    const days = Math.min(365, Number(recent[1]) * { day: 1, week: 7, month: 30 }[recent[2] as "day"]);
    if (days > 0) range = { from: LAST_DAY - days + 1, to: LAST_DAY, period: `the last ${recent[1]} ${recent[2]}${recent[1] === "1" ? "" : "s"}` };
  }

  const rest = q.replace(/\b(last|this|latest) (\d+ )?(day|week|month|quarter)s?\b/g, " ");
  if (CANNOT.test(rest)) return null;
  const counted = filters.product && /\bhow many\b/.test(q) && !/\borders?\b/.test(q);
  const measure = counted ? "units" : WORDS.find(([rx]) => rx.test(rest))?.[1].measure;

  // "by region" wins over a passing mention; a dimension already filtered to one value makes a poor split.
  const by = /\b(?:by|per|each|which|what|top \d*|best|worst|lowest|highest)\s+(?:selling\s+)?(\w+)/.exec(rest)?.[1] ?? "";
  const group =
    BY.find(([rx]) => rx.test(by))?.[1] ??
    BY.find(([rx, g]) => rx.test(rest) && !(g !== "month" && filters[g]))?.[1];
  if (!measure && !group && !Object.keys(filters).length && range === EVERYTHING) return null;

  const top = Number(/\b(?:top|bottom|best|worst) (\d+)\b/.exec(q)?.[1] ?? 0);
  return {
    measure: measure ?? "revenue",
    group: group ?? (range === EVERYTHING ? "month" : "channel"),
    filters,
    ...range,
    top,
    lowest: /\b(worst|lowest|bottom|least|smallest)\b/.test(q),
  };
}

/** The question as it was understood, so a misreading shows. */
export function reading(plan: Plan) {
  const only = Object.values(plan.filters).filter(Boolean);
  return [
    `${MEASURES[plan.measure]} by ${GROUPS[plan.group].toLowerCase()}`,
    only.length ? `${only.join(", ")} only` : "every order",
    plan.period,
    ...(plan.top && plan.group !== "month" ? [`${plan.lowest ? "lowest" : "top"} ${plan.top}`] : []),
  ].join(", ");
}

export type Check = { name: string; detail: string; ok: boolean };

/** The checks behind the "Checks" view. Each one is worked out from the plan, its SQL and the rows, so it can fail. */
export function check(shop: Shop, plan: Plan, answer: Answer): Check[] {
  const filters = Object.entries(plan.filters).filter(([, value]) => value) as [Dimension, string][];
  const missing = filters.filter(([dim, value]) => !shop.values[dim]?.includes(value)).map(([, value]) => value);
  const columns = new Set(["ordered_at", "revenue", "quantity", ...DIMENSIONS] as string[]);
  const named = [...(answer.sql.match(/sum\((\w+)\)|avg\((\w+)\)/g) ?? []).map((s) => s.slice(4, -1)), ...(plan.group === "month" ? ["ordered_at"] : [plan.group]), ...filters.map(([dim]) => dim)];
  const unknown = named.filter((name) => !columns.has(name));
  const charted = answer.parts.reduce((n, p) => n + p.orders.length, 0);
  const left = answer.used.length - charted;
  return [
    { name: "Reads only", detail: "One SELECT, with nothing that writes or deletes.", ok: /^SELECT\b[^;]*$/.test(answer.sql) && !/\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|TRUNCATE)\b/.test(answer.sql) },
    { name: "Columns exist", detail: unknown.length ? `Not in the orders table: ${unknown.join(", ")}.` : `${[...new Set(named)].join(", ")} found in the orders table.`, ok: !unknown.length },
    { name: "Filter values exist", detail: missing.length ? `Not in the data: ${missing.join(", ")}.` : filters.length ? `${filters.map(([, value]) => value).join(", ")} found in the data.` : "No filter was asked for.", ok: !missing.length },
    { name: "Dates are covered", detail: `The data runs from ${showDate(shop, 0)} to ${showDate(shop, LAST_DAY)}.`, ok: plan.from >= 0 && plan.to <= LAST_DAY && plan.from <= plan.to },
    {
      name: "Every order is counted once",
      detail: left ? `The bars hold ${charted.toLocaleString("en-US")} of the ${answer.used.length.toLocaleString("en-US")} orders that match. The rest fall outside the ${plan.lowest ? "lowest" : "top"} ${plan.top}.` : `The bars hold all ${charted.toLocaleString("en-US")} orders that match.`,
      ok: left === 0 || (left > 0 && plan.top > 0),
    },
  ];
}

export function measureOf(orders: Order[], measure: Measure) {
  if (measure === "orders") return orders.length;
  if (measure === "units") return orders.reduce((n, o) => n + o.quantity, 0);
  const revenue = orders.reduce((n, o) => n + o.revenue, 0);
  return measure === "revenue" ? revenue : orders.length ? revenue / orders.length : 0;
}

/** 807579 → "807.6k", as the app writes it. */
export function compact(value: number) {
  const [size, suffix] = value >= 1e6 ? [1e6, "M"] : value >= 1e4 ? [1e3, "k"] : [1, ""];
  return size === 1 ? Math.round(value).toLocaleString("en-US") : `${+(value / size).toFixed(1)}${suffix}`;
}

export function run(shop: Shop, plan: Plan): Answer {
  const wanted = Object.entries(plan.filters) as [Dimension, string][];
  const used = shop.orders.filter((o) => o.day >= plan.from && o.day <= plan.to && wanted.every(([dim, value]) => o[dim] === value));

  const groups = new Map<string, Order[]>();
  for (const o of used) {
    const key = plan.group === "month" ? iso(shop, o.day).slice(0, 7) : o[plan.group];
    const list = groups.get(key);
    if (list) list.push(o);
    else groups.set(key, [o]);
  }
  let parts: Part[] = [...groups].map(([key, orders]) => ({
    key,
    label: plan.group === "month" ? dateOf(shop, orders[0].day).toLocaleDateString("en-GB", { month: "short", timeZone: "UTC" }) : key,
    value: measureOf(orders, plan.measure),
    orders,
  }));
  if (plan.group === "month") parts.sort((a, b) => a.key.localeCompare(b.key));
  else parts.sort((a, b) => (plan.lowest ? a.value - b.value : b.value - a.value));
  if (plan.top && plan.group !== "month") parts = parts.slice(0, plan.top);

  const total = measureOf(used, plan.measure);
  return { parts, total, used, headline: headline(plan, parts, total), sql: sqlFor(shop, plan) };
}

function headline(plan: Plan, parts: Part[], total: number) {
  const name = MEASURES[plan.measure];
  const was = plan.measure === "orders" || plan.measure === "units" ? "were" : "was";
  if (!parts.length) return "No orders match that.";
  if (parts.length === 1) return `${name} ${was} ${compact(parts[0].value)} for ${plan.group === "month" ? plan.period : parts[0].key}.`;
  const ranked = [...parts].sort((a, b) => b.value - a.value);
  if (plan.group === "month") {
    const peak = ranked[0];
    const last = parts.at(-1)!;
    const before = parts.at(-2)!;
    const change = Math.round((last.value / before.value - 1) * 100);
    const move = change === 0 ? "level with" : `${change > 0 ? "up" : "down"} ${Math.abs(change)}% on`;
    return `${name} ${was} ${compact(last.value)} in ${last.label}, ${move} ${before.label}.${peak === last ? " That is the highest month." : ` The highest month was ${peak.label}.`}`;
  }
  const lead = plan.lowest ? ranked.at(-1)! : ranked[0];
  const rank = plan.lowest ? "lowest" : "highest";
  if (plan.measure === "average") return `${lead.key} has the ${rank} average order, ${compact(lead.value)}.`;
  return `${lead.key} is ${rank} with ${compact(lead.value)}, ${Math.round((lead.value / total) * 100)}% of the total.`;
}

const SQL_MEASURE: Record<Measure, string> = { revenue: "sum(revenue)", orders: "count(*)", average: "avg(revenue)", units: "sum(quantity)" };

function sqlFor(shop: Shop, plan: Plan) {
  const month = plan.group === "month";
  const where = [
    ...(plan.from > 0 || plan.to < LAST_DAY ? [`ordered_at BETWEEN '${iso(shop, plan.from)}' AND '${iso(shop, plan.to)}'`] : []),
    ...Object.entries(plan.filters).map(([dim, value]) => `${dim} = '${value}'`),
  ];
  return [
    `SELECT ${month ? "date_trunc('month', ordered_at) AS month" : plan.group}, ${SQL_MEASURE[plan.measure]} AS ${plan.measure}`,
    "FROM orders",
    ...(where.length ? [`WHERE ${where.join("\n  AND ")}`] : []),
    "GROUP BY 1",
    `ORDER BY ${month ? "1" : plan.lowest ? "2" : "2 DESC"}${plan.top && !month ? `\nLIMIT ${plan.top}` : ""}`,
  ].join("\n");
}
