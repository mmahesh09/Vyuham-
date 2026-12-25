"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api } from "@/lib/api/client";
import { datasetKeys, type Dataset } from "@/features/datasets/api";

/** Mirrors backend/app/schemas.py. The password is write-only: it is never returned. */
export type ConnectionKind = "postgres" | "mysql" | "sqlserver" | "redshift" | "trino";
export type SslMode = "require" | "verify-ca" | "verify-full" | "disable";
export type Refresh = "manual" | "hourly" | "daily";

export type ConnectionFields = {
  kind: ConnectionKind;
  host: string;
  port: number;
  database: string;
  username: string;
  ssl_mode: SslMode;
};

/** PEM text, write-only like the password. On an update, "" removes a stored certificate. */
export type CertificateFields = { ssl_ca?: string; ssl_cert?: string; ssl_key?: string };

export type Connection = ConnectionFields & {
  id: string;
  name: string;
  status: "ok" | "error";
  last_error: string | null;
  last_checked_at: string | null;
  disabled_at: string | null;
  created_at: string;
  dataset_count: number;
  has_ssl_ca: boolean;
  /** From the last check; null when the database couldn't tell us. */
  can_write: boolean | null;
  on_replica: boolean | null;
  read_only_sql: string | null;
  has_client_cert: boolean;
};

export type DbTable = { key: string; schema: string | null; name: string; kind: "table" | "view"; rows: number | null };
export type TestResult = {
  ok: boolean;
  message: string;
  table_count: number | null;
  view_count?: number | null;
  schema_count?: number | null;
  latency_ms?: number | null;
  can_write?: boolean | null;
  on_replica?: boolean | null;
  read_only_sql?: string | null;
};

/** What discovery recorded (connection_schemas / connection_tables). Mirrors CatalogOut. */
export type CatalogTable = {
  key: string;
  schema_name: string;
  name: string;
  kind: "table" | "view";
  rows: number | null;
  columns: ColumnInfo[] | null;
  columns_at: string | null;
};
export type Catalog = {
  connection_id: string;
  discovered_at: string | null;
  schemas: { name: string; table_count: number; view_count: number }[];
  tables: CatalogTable[];
};
export type TablePreview = { columns: string[]; rows: (string | number | boolean | null)[][] };

export type ColumnInfo = { name: string; type: string; nullable: boolean; primary_key: boolean };
/** What the server says about each database it can connect to (Connector.describe). */
export type DatabaseInfo = {
  kind: ConnectionKind;
  label: string;
  default_port: number;
  capabilities: { ssl_modes: SslMode[]; client_certificates?: boolean };
  /** From the connector catalog (backend/app/connectors/catalog.json). */
  status?: "available" | "beta" | null;
};

export const KIND_LABEL: Record<ConnectionKind, string> = { postgres: "PostgreSQL", mysql: "MySQL", sqlserver: "SQL Server", redshift: "Amazon Redshift", trino: "Trino" };
export const DEFAULT_PORT: Record<ConnectionKind, number> = { postgres: 5432, mysql: 3306, sqlserver: 1433, redshift: 5439, trino: 443 };
export const KIND_HINT: Record<ConnectionKind, string> = { postgres: "Supabase, Neon, RDS…", mysql: "MariaDB, PlanetScale…", sqlserver: "Azure SQL, RDS…", redshift: "Provisioned or serverless", trino: "Your own cluster" };
export const KIND_TINT: Record<ConnectionKind, string> = {
  postgres: "bg-sky-500/15 text-sky-400",
  mysql: "bg-amber-500/15 text-amber-400",
  sqlserver: "bg-rose-500/15 text-rose-400",
  redshift: "bg-violet-500/15 text-violet-400",
  trino: "bg-pink-500/15 text-pink-400",
};
export const SSL_LABEL: Record<SslMode, string> = {
  require: "Require (recommended)",
  "verify-ca": "Verify CA",
  "verify-full": "Verify certificate and host",
  disable: "Off",
};
const URL_SCHEMES: Record<string, ConnectionKind> = { postgres: "postgres", postgresql: "postgres", mysql: "mysql", mariadb: "mysql", sqlserver: "sqlserver", mssql: "sqlserver", redshift: "redshift", trino: "trino" };

export const connectionKeys = {
  all: ["connections"] as const,
  settings: ["connections", "settings"] as const,
  tables: (id: string) => ["connections", id, "tables"] as const,
  preview: (id: string, table: string) => ["connections", id, "preview", table] as const,
  columns: (id: string, table: string) => ["connections", id, "columns", table] as const,
  catalog: (id: string) => ["connections", id, "catalog"] as const,
};

/** Editors and owners only: the API doesn't show database details to viewers. */
export function useConnections(enabled = true) {
  return useQuery({ queryKey: connectionKeys.all, queryFn: () => api<Connection[]>("/connections"), enabled });
}

export function useConnectionSettings() {
  return useQuery({
    queryKey: connectionKeys.settings,
    queryFn: () => api<{ egress_ip: string | null; databases: DatabaseInfo[] }>("/connections/settings"),
    staleTime: Infinity,
  });
}

export function useTestConnection() {
  return useMutation({
    mutationFn: (body: ConnectionFields & CertificateFields & { password: string; connection_id?: string }) =>
      api<TestResult>("/connections/test", { method: "POST", body: JSON.stringify(body) }),
  });
}

export function useCreateConnection() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: ConnectionFields & CertificateFields & { name: string; password: string }) =>
      api<Connection>("/connections", { method: "POST", body: JSON.stringify(body) }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: connectionKeys.all }),
  });
}

export function useUpdateConnection(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: Partial<ConnectionFields> & CertificateFields & { name?: string; password?: string }) =>
      api<Connection>(`/connections/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: connectionKeys.all }),
  });
}

/** Turn a connection off (nothing contacts the database) or back on. */
export function useSetConnectionEnabled() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, enabled }: { id: string; enabled: boolean }) => api<Connection>(`/connections/${id}/${enabled ? "enable" : "disable"}`, { method: "POST" }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: connectionKeys.all }),
  });
}

/** Try the saved details now; the result is stored on the connection. */
export function useCheckConnection() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<Connection>(`/connections/${id}/check`, { method: "POST" }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: connectionKeys.all }),
  });
}

/** What the last discovery found; nothing is asked of the database. */
export function useConnectionCatalog(id: string | null) {
  return useQuery({
    queryKey: connectionKeys.catalog(id ?? ""),
    queryFn: () => api<Catalog>(`/connections/${id}/catalog`),
    enabled: Boolean(id),
  });
}

/** Read the database's schemas, tables and views now, and record them. */
export function useDiscoverConnection(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api<Catalog>(`/connections/${id}/discover`, { method: "POST" }),
    onSuccess: (catalog) => {
      queryClient.setQueryData(connectionKeys.catalog(id), catalog);
      queryClient.invalidateQueries({ queryKey: connectionKeys.all });
    },
  });
}

export function useTableColumns(id: string | null, table: string | null) {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: connectionKeys.columns(id ?? "", table ?? ""),
    queryFn: async () => {
      const columns = await api<ColumnInfo[]>(`/connections/${id}/columns?table=${encodeURIComponent(table!)}`);
      queryClient.invalidateQueries({ queryKey: connectionKeys.catalog(id!) }); // the server kept them on the table
      return columns;
    },
    enabled: Boolean(id && table),
    staleTime: 60_000,
  });
}

export function useDeleteConnection() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<void>(`/connections/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: connectionKeys.all });
      queryClient.invalidateQueries({ queryKey: datasetKeys.all });
    },
  });
}

export function useConnectionTables(id: string | null) {
  return useQuery({
    queryKey: connectionKeys.tables(id ?? ""),
    queryFn: () => api<DbTable[]>(`/connections/${id}/tables`),
    enabled: Boolean(id),
    staleTime: 60_000,
  });
}

export function useTablePreview(id: string | null, table: string | null) {
  return useQuery({
    queryKey: connectionKeys.preview(id ?? "", table ?? ""),
    queryFn: () => api<TablePreview>(`/connections/${id}/preview?table=${encodeURIComponent(table!)}`),
    enabled: Boolean(id && table),
    staleTime: 60_000,
  });
}

export type SyncRequest = { tables: string[]; refresh: Refresh } | { query: string; name: string; refresh: Refresh };

export function useCreateSyncedDatasets(connectionId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: SyncRequest) =>
      api<{ datasets: Dataset[]; errors: Record<string, string> }>(`/connections/${connectionId}/datasets`, {
        method: "POST",
        body: JSON.stringify(body),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: datasetKeys.all });
      queryClient.invalidateQueries({ queryKey: connectionKeys.all });
    },
  });
}

/** "Refresh now": the sync runs in the background, so poll the dataset until it reports back. */
export function useSyncDataset(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const before = await api<Dataset>(`/datasets/${id}/sync`, { method: "POST" });
      const finished = before.sync_finished_at;
      for (let i = 0; i < 60; i++) {
        await new Promise((r) => setTimeout(r, 2000));
        const now = await api<Dataset>(`/datasets/${id}`);
        if (now.sync_finished_at !== finished) return now; // succeeded or failed: `sync_error` says which
      }
      throw new Error("The refresh is taking a while. It will keep going in the background; check back in a few minutes.");
    },
    onSuccess: (dataset) => {
      queryClient.setQueryData(datasetKeys.detail(id), dataset);
      queryClient.invalidateQueries({ queryKey: datasetKeys.all });
      queryClient.invalidateQueries({ queryKey: [...datasetKeys.detail(id), "rows"] });
      queryClient.invalidateQueries({ queryKey: connectionKeys.all });
    },
  });
}

/** Fill the form from a pasted URL like postgres://user:pass@host:5432/db?sslmode=require. */
export function parseConnectionUrl(raw: string): (Partial<ConnectionFields> & { password?: string }) | null {
  try {
    const url = new URL(raw.trim());
    const scheme = url.protocol.replace(":", "").split("+")[0];
    const kind: ConnectionKind | undefined = URL_SCHEMES[scheme];
    if (!kind || !url.hostname) return null;
    const ssl = (url.searchParams.get("sslmode") ?? url.searchParams.get("ssl-mode"))?.toLowerCase().replace("_", "-");
    return {
      kind,
      host: url.hostname,
      port: url.port ? Number(url.port) : DEFAULT_PORT[kind],
      database: decodeURIComponent(url.pathname.replace(/^\//, "")),
      username: decodeURIComponent(url.username),
      password: decodeURIComponent(url.password),
      ...(ssl === "disable" || ssl === "disabled"
        ? { ssl_mode: "disable" as const }
        : ssl === "verify-full" || ssl === "verify-identity"
          ? { ssl_mode: "verify-full" as const }
          : ssl === "verify-ca"
            ? { ssl_mode: "verify-ca" as const }
            : {}),
    };
  } catch {
    return null;
  }
}

/** A secret URL a pipeline (Airflow, Airbyte, Kubeflow, cron) calls to refresh datasets. Mirrors RefreshHookOut. */
export type RefreshHook = {
  id: string;
  name: string;
  dataset_ids: string[];
  token_hint: string;
  created_at: string;
  last_called_at: string | null;
  revoked_at: string | null;
};
/** Returned once, at creation: the only time the URL path (with its token) is shown. */
export type CreatedRefreshHook = RefreshHook & { path: string };

const hookKeys = { all: ["refresh-hooks"] as const };

export function useRefreshHooks(enabled = true) {
  return useQuery({ queryKey: hookKeys.all, queryFn: () => api<RefreshHook[]>("/refresh-hooks"), enabled });
}

export function useCreateRefreshHook() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: { name: string; dataset_ids: string[] }) =>
      api<CreatedRefreshHook>("/refresh-hooks", { method: "POST", body: JSON.stringify(body) }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: hookKeys.all }),
  });
}

export function useRevokeRefreshHook() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<void>(`/refresh-hooks/${id}`, { method: "DELETE" }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: hookKeys.all }),
  });
}
