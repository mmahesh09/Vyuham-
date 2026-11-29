"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api } from "@/lib/api/client";

import { datasetKeys, type Dataset } from "./api";

/** Mirrors backend/app/incremental.py and app/routers/syncs.py. */
export type SyncStrategy = "full" | "append" | "upsert";

export type StrategyInfo = { label: string; summary: string; detects: string[]; limits: string[]; needs: ("cursor" | "primary_key")[] };

export type SyncConfig = {
  cursor?: string | null;
  primary_key?: string[];
  detect_deletes?: boolean;
  lookback_minutes?: number;
  columns?: string[];
};

export type SyncSettings = {
  strategy: SyncStrategy;
  config: SyncConfig;
  /** The checkpoint: the newest cursor value synced so far. */
  watermark: { type: string; value: string } | null;
  capabilities: { incremental: boolean; delete_detection: boolean; cdc: boolean };
  strategies: Record<SyncStrategy, StrategyInfo>;
};

export type SourceColumn = { name: string; dataset_column: string; type: string | null };

export type SyncRun = {
  id: string;
  strategy: SyncStrategy;
  trigger: "schedule" | "manual" | "backfill" | "create";
  status: "running" | "success" | "failed" | "cancelled";
  cancel_requested: boolean;
  started_at: string;
  finished_at: string | null;
  duration_ms: number | null;
  rows_read: number;
  rows_inserted: number;
  rows_updated: number;
  rows_deleted: number;
  duplicates_skipped: number;
  rows_with_errors: number;
  error_samples: { column: string; value: string; problem: string }[] | null;
  watermark_before: string | null;
  watermark_after: string | null;
  source_rows: number | null;
  target_rows: number | null;
  reconciliation: "match" | "mismatch" | "not_checked" | null;
  schema_change: { added: string[]; removed: string[]; type_changed: { name: string; from: string; to: string }[] } | null;
  notes: string[] | null;
  attempts: number;
  error: string | null;
};

export type SyncSettingsInput = { strategy: SyncStrategy } & SyncConfig;

const keys = {
  settings: (id: string) => [...datasetKeys.detail(id), "sync-settings"] as const,
  columns: (id: string) => [...datasetKeys.detail(id), "source-columns"] as const,
  runs: (id: string) => [...datasetKeys.detail(id), "syncs"] as const,
};

export function useSyncSettings(id: string) {
  return useQuery({ queryKey: keys.settings(id), queryFn: () => api<SyncSettings>(`/datasets/${id}/sync-settings`) });
}

/** Reads the source's columns live, so only when the settings form is open. */
export function useSourceColumns(id: string, enabled: boolean) {
  return useQuery({ queryKey: keys.columns(id), queryFn: () => api<SourceColumn[]>(`/datasets/${id}/source-columns`), enabled, staleTime: 60_000 });
}

/** Sync history; polls while a sync is running so progress (rows read) moves. */
export function useSyncRuns(id: string) {
  return useQuery({
    queryKey: keys.runs(id),
    queryFn: () => api<SyncRun[]>(`/datasets/${id}/syncs`),
    refetchInterval: (q) => (q.state.data?.some((r) => r.status === "running") ? 2000 : false),
  });
}

export function useSyncMutations(id: string) {
  const queryClient = useQueryClient();
  const refresh = (dataset?: Dataset) => {
    if (dataset) queryClient.setQueryData(datasetKeys.detail(id), dataset);
    queryClient.invalidateQueries({ queryKey: keys.settings(id) });
    queryClient.invalidateQueries({ queryKey: keys.runs(id) });
  };
  return {
    save: useMutation({
      mutationFn: (body: SyncSettingsInput) => api<Dataset>(`/datasets/${id}/sync-settings`, { method: "PUT", body: JSON.stringify(body) }),
      onSuccess: refresh,
    }),
    backfill: useMutation({
      mutationFn: () => api<Dataset>(`/datasets/${id}/backfill`, { method: "POST" }),
      onSuccess: refresh,
    }),
    cancel: useMutation({
      mutationFn: (runId: string) => api<SyncRun>(`/datasets/${id}/syncs/${runId}/cancel`, { method: "POST" }),
      onSuccess: () => refresh(),
    }),
  };
}
