/** How far along a connector is. Mirrors backend/app/connectors/catalog.py. */
export type ConnectorStatus = "available" | "beta" | "coming_soon" | "on_request";

export const STATUS_LABEL: Record<ConnectorStatus, string> = {
  available: "Available",
  beta: "Beta",
  coming_soon: "Coming Soon",
  on_request: "On request",
};
const ORDER = Object.keys(STATUS_LABEL) as ConnectorStatus[];

/** Whether people can connect it today. The others can only be asked for. */
export const isConnectable = (status: ConnectorStatus) => status === "available" || status === "beta";

/** What works first, then what's planned, then what people can ask for. Each group keeps the catalog's order. */
export const byStatus = <T extends { status: ConnectorStatus }>(list: readonly T[]) =>
  [...list].sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status));

export const matches = (c: { name: string; description: string }, query: string) =>
  `${c.name} ${c.description}`.toLowerCase().includes(query.trim().toLowerCase());
