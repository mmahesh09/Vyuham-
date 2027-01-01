// A relative path with its type, so Node can run grid.test.ts without the bundler.
import copy from "../../config/integrations.generated.json" with { type: "json" };

/** How far along an integration is. Worked out by backend/app/connectors/integrations.py, never written here. */
export type IntegrationStatus = "integrated" | "testing" | "not_integrated" | "unverified";
export type IntegrationStatuses = Record<string, IntegrationStatus>;

/** In the order the grid shows them. */
export const INTEGRATION_LABEL: Record<IntegrationStatus, string> = {
  integrated: "Integrated",
  testing: "Testing",
  unverified: "Not verified yet",
  not_integrated: "Not integrated",
};
const ORDER = Object.keys(INTEGRATION_LABEL) as IntegrationStatus[];

export type GridIntegration = Omit<(typeof copy.integrations)[number], "status"> & { status: IntegrationStatus };
export const GRID_CATEGORIES = copy.categories;
const ENTRIES = copy.integrations as GridIntegration[];

/** The statuses the evidence gave when the site was built, for when the API can't be reached. */
export const BUILT_STATUSES: IntegrationStatuses = Object.fromEntries(ENTRIES.map((e) => [e.integration_id, e.status]));

/** The API's statuses over the built ones. A value this site doesn't know claims nothing. */
export function mergeStatuses(live: Record<string, string> | null): IntegrationStatuses {
  const known = (v: string) => (ORDER.includes(v as IntegrationStatus) ? (v as IntegrationStatus) : "unverified");
  return Object.fromEntries(ENTRIES.map((e) => [e.integration_id, live && e.integration_id in live ? known(live[e.integration_id]) : e.status]));
}

/** Every integration with its status, what works first. */
export const gridEntries = (statuses: IntegrationStatuses): GridIntegration[] =>
  ENTRIES.map((e) => ({ ...e, status: statuses[e.integration_id] ?? "unverified" })).sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status));

export type GridFilter = { query: string; category: string; status: string };
export const filterGrid = (entries: GridIntegration[], { query, category, status }: GridFilter) => {
  const q = query.trim().toLowerCase();
  return entries.filter((e) => e.name.toLowerCase().includes(q) && (!category || e.category === category) && (!status || e.status === status));
};

/** Empty cells that finish the last row when the grid is `columns` wide. */
export const emptyCells = (count: number, columns: number) => (columns - (count % columns)) % columns;
