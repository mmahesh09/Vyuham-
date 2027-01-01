"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api } from "@/lib/api/client";

import { MAX_FILE_BYTES, type ColumnType } from "./types";

/** Mirrors backend/app/schemas.py DatasetOut. */
export type Dataset = {
  id: string;
  name: string;
  source_filename: string;
  source_kind: "csv" | "xlsx" | "json" | "jsonl" | "ndjson" | "parquet" | "url" | "postgres" | "mysql" | "sqlserver" | "redshift" | "trino" | "derived";
  sheet: string | null;
  row_count: number;
  columns: DatasetColumn[];
  file_size: number;
  created_at: string;
  updated_at: string | null;
  /** Database-backed datasets only (source_kind is a connector kind). */
  connection_id?: string | null;
  source_table?: string | null;
  source_query?: string | null;
  refresh?: "manual" | "hourly" | "daily" | null;
  last_synced_at?: string | null;
  sync_started_at?: string | null;
  sync_finished_at?: string | null;
  sync_error?: string | null;
  /** How syncs read the source (null = full refresh) and the checkpoint reached so far. */
  sync_strategy?: "full" | "append" | "upsert" | null;
  sync_config?: Record<string, unknown> | null;
  sync_watermark?: { type: string; value: string } | null;
  /** Medallion layer, set by people or pipelines. */
  layer?: Layer | null;
  description?: string | null;
  /** How a query-built or linked dataset is rebuilt, or the pipeline that writes it. */
  origin?: { kind: "sql"; sql: string; params?: unknown[] } | { kind: "url"; url: string } | { kind: "pipeline"; pipeline_id: string } | { kind: "model"; model_id: string } | null;
};

export type Layer = "bronze" | "silver" | "gold";
/** Rebuilt by re-running a query or re-downloading a link (Refresh now works the same way as for databases). */
export const isRebuilt = (d: Pick<Dataset, "origin">) => d.origin?.kind === "sql" || d.origin?.kind === "url";

/** From a database connection (any connector; the connection may since have been deleted). */
export const isSynced = (d: Pick<Dataset, "source_kind"> & Partial<Pick<Dataset, "connection_id">>) =>
  ["postgres", "mysql", "sqlserver", "redshift", "trino"].includes(d.source_kind) || !!d.connection_id;

const COPY_PATIENCE_MS = 15 * 60_000;
/** A new database dataset whose first copy hasn't reported back yet. After a while we stop waiting for it. */
export const isCopying = (d: Pick<Dataset, "connection_id" | "last_synced_at" | "sync_error" | "created_at">, now = Date.now()) =>
  !!d.connection_id && !d.last_synced_at && !d.sync_error && now - new Date(d.created_at).getTime() < COPY_PATIENCE_MS;

export type DatasetColumn = {
  name: string;
  type: ColumnType;
  empty_ratio: number;
  examples: string[];
  /** What was cleaned when the data was read, in plain words ("1 cell with “n/a” read as empty."). */
  notes?: string[];
  /** After a retype to number or date: values that still can't be read as that type (they count as empty). */
  unreadable?: number;
  unreadable_examples?: string[];
};

/** One row from the backend, values already JSON (numbers, ISO dates, strings, null). */
export type DatasetRow = Record<string, string | number | boolean | null>;
export type RowFilter = { field: string; op: string; value?: unknown };
export type RowsQuery = { page: number; size: number; sort?: string; direction?: "asc" | "desc"; q?: string; filters?: RowFilter[] };
export type RowsPage = { rows: DatasetRow[]; total: number; page: number; size: number };

export const datasetKeys = {
  all: ["datasets"] as const,
  detail: (id: string) => ["datasets", id] as const,
  rows: (id: string, q: RowsQuery) => ["datasets", id, "rows", q] as const,
  values: (id: string, column: string) => ["datasets", id, "values", column] as const,
};

export function useDatasets() {
  return useQuery({
    queryKey: datasetKeys.all,
    queryFn: () => api<Dataset[]>("/datasets"),
    refetchInterval: (query) => (query.state.data?.some((d) => isCopying(d)) ? 3000 : false),
  });
}

/** What the upload wizard lets a person correct (backend UploadOptionsIn); anything left out is detected. */
export type ColumnMapping = { source: string; name?: string; type?: "auto" | "number" | "date" | "text" | "category"; skip?: boolean };
export type UploadOptions = {
  delimiter?: "," | ";" | "\t" | "|";
  encoding?: string;
  header?: boolean;
  mapping?: ColumnMapping[];
  columns?: string[];
};

export type BadRow = { line: number; cells: string[]; reason: string };
export type CsvReport = {
  format: "csv";
  delimiter: string;
  delimiter_name: string;
  encoding: string;
  header: boolean;
  rows: number;
  bad_row_count: number;
  bad_rows: BadRow[];
};
export type ParquetColumnStats = {
  name: string;
  type: string;
  nullable: boolean;
  min?: string | number | boolean | null; // absent for partitioned files
  max?: string | number | boolean | null;
  null_count?: number | null;
  compressed_bytes?: number;
  partition: boolean;
};
export type ParquetReport = {
  format: "parquet";
  rows: number;
  row_groups?: number;
  created_by?: string | null;
  partitioned?: boolean;
  files?: number;
  partition_columns?: string[];
  columns: ParquetColumnStats[];
};
export type InspectResult = {
  filename: string;
  source_kind: string;
  bytes: number;
  rows: number;
  sheets: string[];
  sheet: string | null;
  report: Partial<CsvReport> | Partial<ParquetReport> | Record<string, never>;
  columns: { name: string; type: string; empty_ratio: number; examples: string[]; notes?: string[] }[];
  preview: Record<string, string | number | boolean | null>[];
};

function uploadBody(file: File, sheet?: string | null, options?: UploadOptions) {
  // The server refuses it too, but only after the whole file has been sent.
  if (file.size > MAX_FILE_BYTES) throw new Error("This file is over 10 MB, the beta limit.");
  const body = new FormData();
  body.append("file", file);
  if (sheet) body.append("sheet", sheet);
  if (options && Object.keys(options).length) body.append("options", JSON.stringify(options));
  return body;
}

/** Read a file the way an upload would, saving nothing, so the wizard can show and correct the result. */
export function useInspectUpload() {
  return useMutation({
    mutationFn: ({ file, sheet, options }: { file: File; sheet?: string | null; options?: UploadOptions }) =>
      api<InspectResult>("/datasets/inspect", { method: "POST", body: uploadBody(file, sheet, options) }),
  });
}

/** Sends the original file; the server re-reads it, types the columns and stores Parquet. */
export function useUploadDataset() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ file, sheet, options }: { file: File; sheet?: string | null; options?: UploadOptions }) =>
      api<Dataset>("/datasets", { method: "POST", body: uploadBody(file, sheet, options) }),
    onSuccess: (dataset) => {
      queryClient.setQueryData<Dataset[]>(datasetKeys.all, (old) => [dataset, ...(old ?? []).filter((d) => d.id !== dataset.id)]);
    },
  });
}

export function useDataset(id: string) {
  return useQuery({
    queryKey: datasetKeys.detail(id),
    queryFn: () => api<Dataset>(`/datasets/${id}`),
    refetchInterval: (query) => (query.state.data && isCopying(query.state.data) ? 2000 : false),
  });
}

/** One page of rows for the grid; keeps the previous page on screen while the next loads. */
export function useDatasetRows(id: string, q: RowsQuery) {
  return useQuery({
    queryKey: datasetKeys.rows(id, q),
    queryFn: () => {
      const params = new URLSearchParams({ page: String(q.page), size: String(q.size) });
      if (q.sort) params.set("sort", q.sort);
      if (q.direction) params.set("direction", q.direction);
      if (q.q?.trim()) params.set("q", q.q.trim());
      if (q.filters?.length) params.set("filters", JSON.stringify(q.filters));
      return api<RowsPage>(`/datasets/${id}/rows?${params}`);
    },
    placeholderData: keepPreviousData,
  });
}

export function useColumnValues(id: string | undefined, column: string | undefined) {
  return useQuery({
    queryKey: datasetKeys.values(id ?? "", column ?? ""),
    queryFn: () => api<string[]>(`/datasets/${id}/values/${encodeURIComponent(column!)}`),
    enabled: Boolean(id && column),
    staleTime: 60_000,
  });
}

function useDatasetMutationSuccess() {
  const queryClient = useQueryClient();
  return (dataset: Dataset) => {
    queryClient.setQueryData(datasetKeys.detail(dataset.id), dataset);
    queryClient.setQueryData<Dataset[]>(datasetKeys.all, (old) => old?.map((d) => (d.id === dataset.id ? dataset : d)));
    // Rows and values depend on types and content.
    queryClient.invalidateQueries({ queryKey: [...datasetKeys.detail(dataset.id), "rows"] });
    queryClient.invalidateQueries({ queryKey: [...datasetKeys.detail(dataset.id), "values"] });
  };
}

export function useUpdateDataset(id: string) {
  const onSuccess = useDatasetMutationSuccess();
  return useMutation({
    mutationFn: (body: {
      name?: string;
      column_types?: Record<string, ColumnType>;
      refresh?: "manual" | "hourly" | "daily";
      layer?: Layer | "";
      description?: string;
    }) =>
      api<Dataset>(`/datasets/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
    onSuccess,
  });
}

export function useReplaceDatasetFile(id: string) {
  const onSuccess = useDatasetMutationSuccess();
  return useMutation({
    mutationFn: ({ file, sheet }: { file: File; sheet?: string | null }) => {
      const body = new FormData();
      body.append("file", file);
      if (sheet) body.append("sheet", sheet);
      return api<Dataset>(`/datasets/${id}/file`, { method: "PUT", body });
    },
    onSuccess,
  });
}

export function useDeleteDataset() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<void>(`/datasets/${id}`, { method: "DELETE" }),
    onSuccess: (_, id) => {
      queryClient.setQueryData<Dataset[]>(datasetKeys.all, (old) => old?.filter((d) => d.id !== id));
      queryClient.removeQueries({ queryKey: datasetKeys.detail(id) });
    },
  });
}
