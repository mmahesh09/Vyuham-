import type { Category, Plugin, Stability } from "./api";

export type Filters = { q?: string; category?: string | null; status?: Stability | "available" | null };

export const isUsable = (p: Pick<Plugin, "status">) => p.status !== "planned";
export const inCategory = (p: Pick<Plugin, "category" | "more_categories">, id: string) => p.category === id || p.more_categories.includes(id);

/** How well a plugin answers a search: 0 is no match. A name that starts with the words beats one that only mentions them. */
export function score(p: Pick<Plugin, "name" | "description" | "keywords">, query: string): number {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const name = p.name.toLowerCase();
  const text = `${name} ${p.keywords.join(" ")} ${p.description}`.toLowerCase();
  if (!words.length || !words.every((w) => text.includes(w))) return 0;
  const phrase = words.join(" ");
  if (name === phrase) return 5;
  if (name.split(/\s+/).some((_, i, parts) => parts.slice(i).join(" ").startsWith(phrase))) return 4;
  if (p.keywords.some((k) => k.toLowerCase().startsWith(phrase))) return 3;
  return name.includes(phrase) ? 2 : 1;
}

/** What works today first, then the best match, then by name. */
export function select(plugins: Plugin[], { q = "", category, status }: Filters): Plugin[] {
  const searching = q.trim() !== "";
  return plugins
    .map((p) => ({ p, s: score(p, q) }))
    .filter(({ p, s }) => (!searching || s > 0) && (!category || inCategory(p, category)) && (!status || (status === "available" ? isUsable(p) : p.status === status)))
    .sort((a, b) => Number(isUsable(b.p)) - Number(isUsable(a.p)) || b.s - a.s || a.p.name.localeCompare(b.p.name))
    .map(({ p }) => p);
}

/** Categories that have something in them, with how much of it works today. */
export function countByCategory(categories: Category[], plugins: Plugin[]) {
  return categories
    .map((c) => {
      const all = select(plugins, { category: c.id });
      return { ...c, plugins: all, ready: all.filter(isUsable).length };
    })
    .filter((c) => c.plugins.length > 0);
}

/** Two or three characters for a plugin without a mark of its own: the vendor's name would make half of them the same. */
export function letters(name: string): string {
  if (name.startsWith("dbt ")) return "dbt";
  if (name.startsWith("SQL Server")) return "MS";
  const words = name.replace(/^(amazon|aws|azure|apache|google|microsoft)\s+/i, "").split(/\s+/);
  const picked = words.length > 1 ? words[0][0] + words[1][0] : words[0].slice(0, 2);
  return picked[0].toUpperCase() + (words.length > 1 ? picked[1].toUpperCase() : picked[1].toLowerCase());
}
