"use client";

import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";

import { datasetKeys, type Dataset } from "@/features/datasets/api";
import { api } from "@/lib/api/client";

/** Mirrors backend/app/ml/predict.py and backend/app/routers/ml.py. */
export type Task = "classification" | "regression";
export type Excluded = { column: string; reason: string; message: string };
export type Preview = {
  ok: true;
  target: string;
  task: Task;
  inputs: string[];
  excluded: Excluded[];
  rows: number;
  labelled: number;
  unlabelled: number;
  classes: { value: string; count: number }[];
  /** Columns a time-based split can use. */
  date_columns: string[];
  max_train_rows: number;
  can_train: boolean;
  plan_ok: boolean;
};
export type PreviewRefused = { ok: false; error: string; can_train: boolean; plan_ok: boolean };

export type ModelResult = {
  algorithm: string;
  /** Categories: accuracy, balanced_accuracy, f1, roc_auc (two values only). Numbers: mae, rmse, r2. */
  metrics: Record<string, number>;
  baseline: Record<string, number>;
  beat_baseline: boolean;
  importances: { column: string; importance: number }[];
  rows_train: number;
  rows_test: number;
  rows_unlabelled: number;
  sampled: boolean;
  split: "random" | "time";
  classes: string[];
  /** Rows are actual values, columns are predicted ones, both in the order of `classes`. */
  confusion: number[][];
  sample: { actual: number; predicted: number }[];
};
/** The last refresh of a model in use. */
export type Health = {
  status: "pending" | "ok" | "drifting" | "failed";
  warnings?: { column: string | null; kind: string; message: string }[];
  /** How right it was on rows newer than its training data; only for models split by a date. */
  live?: { rows: number; accuracy?: number; mae?: number } | null;
  error?: string;
};
export type Model = {
  id: string;
  dataset_id: string;
  target: string;
  task: Task;
  inputs: string[];
  split_by: string | null;
  status: "queued" | "running" | "done" | "failed";
  error: string | null;
  result: ModelResult | null;
  predictions_dataset_id: string | null;
  /** The dataset changed after this model was trained. */
  stale: boolean;
  /** Its predictions dataset is refreshed whenever the source changes. One model per dataset and column. */
  in_use: boolean;
  last_scored_at: string | null;
  health: Health | null;
  /** Why it can't predict new rows, or null when it can. */
  not_usable: string | null;
  created_at: string;
  finished_at: string | null;
};
export type TrainInput = { target: string; task: Task; inputs: string[]; split_by: string | null };

export const isTraining = (m: Pick<Model, "status">) => m.status === "queued" || m.status === "running";
/** Something is happening to it now, so the page asks again. */
const isBusy = (m: Pick<Model, "status" | "in_use" | "health">) => isTraining(m) || (m.in_use && m.health?.status === "pending");

const keys = {
  list: (datasetId: string) => ["datasets", datasetId, "models"] as const,
  model: (id: string) => ["models", id] as const,
};

const patchList = (qc: QueryClient, m: Model) =>
  qc.setQueryData<Model[]>(keys.list(m.dataset_id), (old) => old?.map((x) => (x.id === m.id ? m : x)));

export function usePreview(dataset: Dataset, target: string, task: Task | null) {
  return useQuery({
    // A changed dataset gets a fresh answer.
    queryKey: ["datasets", dataset.id, "predict-preview", dataset.updated_at, target, task],
    queryFn: () =>
      api<Preview | PreviewRefused>(`/datasets/${dataset.id}/predict/preview`, { method: "POST", body: JSON.stringify({ target, task }) }),
    enabled: !!target,
  });
}

export function useModels(datasetId: string) {
  return useQuery({ queryKey: keys.list(datasetId), queryFn: () => api<Model[]>(`/datasets/${datasetId}/models`) });
}

/** One run. Asks again every two seconds until training or the first predictions end, then updates its row in the list. */
export function useModel(run: Model) {
  const qc = useQueryClient();
  return useQuery({
    queryKey: keys.model(run.id),
    queryFn: async () => {
      const m = await api<Model>(`/models/${run.id}`);
      patchList(qc, m);
      return m;
    },
    initialData: run,
    enabled: isBusy(run),
    refetchInterval: isBusy(run) ? 2000 : false, // each answer updates the list, which is where `run` comes from
  });
}

export function useTrain(datasetId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: TrainInput) => api<Model>(`/datasets/${datasetId}/models`, { method: "POST", body: JSON.stringify(body) }),
    onSuccess: (m) => qc.setQueryData<Model[]>(keys.list(datasetId), (old) => [m, ...(old ?? [])]),
    // Refused because someone else's run is going (409): load it, so the page shows it.
    onError: () => qc.invalidateQueries({ queryKey: keys.list(datasetId) }),
  });
}

export function useSavePredictions(model: Model) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api<{ dataset_id: string }>(`/models/${model.id}/predictions`, { method: "POST" }),
    onSuccess: ({ dataset_id }) => {
      const saved = { ...model, predictions_dataset_id: dataset_id };
      qc.setQueryData(keys.model(model.id), saved);
      patchList(qc, saved);
      void qc.invalidateQueries({ queryKey: datasetKeys.all }); // the new dataset, and this one's lineage
    },
  });
}

/** Put a model in use (also: go back to an earlier one), or stop using it. */
export function useModelInUse(datasetId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, on }: { id: string; on: boolean }) => api<Model>(`/models/${id}/use`, { method: on ? "POST" : "DELETE" }),
    onSuccess: (m) => {
      qc.setQueryData(keys.model(m.id), m);
      patchList(qc, m);
    },
    // The model it replaced changed too, and the first use makes a new dataset.
    onSettled: () => qc.invalidateQueries({ queryKey: keys.list(datasetId) }),
  });
}

export function useScoreDataset(modelId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (dataset_id: string) =>
      api<{ dataset_id: string; warnings: NonNullable<Health["warnings"]> }>(`/models/${modelId}/score`, { method: "POST", body: JSON.stringify({ dataset_id }) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: datasetKeys.all }),
  });
}

export function useDeleteModel(datasetId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<void>(`/models/${id}`, { method: "DELETE" }),
    onSuccess: (_, id) => qc.setQueryData<Model[]>(keys.list(datasetId), (old) => old?.filter((m) => m.id !== id)),
  });
}
