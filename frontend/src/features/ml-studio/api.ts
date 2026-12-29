"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { useMe } from "@/features/auth/hooks";
import { api, ApiError } from "@/lib/api/client";

import type { NotebookFile } from "./notebook-model";

/** Mirrors backend/app/routers/notebooks.py. */
export type NotebookRow = {
  id: string;
  name: string;
  project_id: string | null;
  kernel: string;
  revision: number;
  created_at: string;
  updated_at: string;
  updated_by: string | null;
};
export type NotebookDoc = NotebookRow & { content: NotebookFile; /** It has saved results this person may not see. */ outputs_hidden: boolean };
export type Version = { version: number; created_at: string; created_by: string | null };

export const notebookKeys = {
  all: ["notebooks"] as const,
  one: (id: string) => ["notebooks", id] as const,
  versions: (id: string) => ["notebooks", id, "versions"] as const,
};

/** What this person may do here. `view` is false on an API without notebooks: the website can be newer than it. */
export function useAccess() {
  const permissions = useMe().data?.permissions;
  return { loading: !permissions, view: !!permissions?.includes("notebooks.view"), write: !!permissions?.includes("ml.write") };
}

export const useNotebooks = (enabled = true) => useQuery({ queryKey: notebookKeys.all, queryFn: () => api<NotebookRow[]>("/notebooks"), enabled });
export const useVersions = (id: string, enabled: boolean) =>
  useQuery({ queryKey: notebookKeys.versions(id), queryFn: () => api<Version[]>(`/notebooks/${id}/versions`), enabled, staleTime: 0 });

export const readNotebook = (id: string) => api<NotebookDoc>(`/notebooks/${id}`);
export const readVersion = (id: string, version: number) => api<Version & { content: NotebookFile }>(`/notebooks/${id}/versions/${version}`);
export const createNotebook = (body: { name: string; project_id?: string | null; content?: unknown }) =>
  api<NotebookDoc>("/notebooks", { method: "POST", body: JSON.stringify(body) });
export const saveNotebook = (id: string, body: { revision: number; content: NotebookFile; keep_version: boolean }) =>
  api<{ revision: number; updated_at: string }>(`/notebooks/${id}`, { method: "PUT", body: JSON.stringify(body) });
export const restoreVersion = (id: string, version: number, revision: number) =>
  api<NotebookDoc>(`/notebooks/${id}/versions/${version}/restore`, { method: "POST", body: JSON.stringify({ revision }) });

/** A dataset's file for the notebook's Python, with this person's access applied by the API. */
export async function datasetFile(id: string): Promise<ArrayBuffer> {
  const res = await fetch(`/api/notebooks/data/${encodeURIComponent(id)}`, { credentials: "same-origin" });
  if (res.ok) return res.arrayBuffer();
  const body = (await res.json().catch(() => null)) as { detail?: unknown } | null;
  throw new ApiError(res.status, typeof body?.detail === "string" ? body.detail : "The dataset couldn't be loaded.");
}

/** Changes to a notebook as a whole; each refreshes the lists that show it. */
export function useNotebookActions() {
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: notebookKeys.all, exact: true });
  return {
    create: useMutation({ mutationFn: createNotebook, onSuccess: refresh }),
    update: useMutation({
      mutationFn: ({ id, ...body }: { id: string; name?: string; project_id?: string | null }) =>
        api<NotebookRow>(`/notebooks/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
      onSuccess: refresh,
    }),
    duplicate: useMutation({ mutationFn: (id: string) => api<NotebookRow>(`/notebooks/${id}/duplicate`, { method: "POST" }), onSuccess: refresh }),
    remove: useMutation({ mutationFn: (id: string) => api<void>(`/notebooks/${id}`, { method: "DELETE" }), onSuccess: refresh }),
  };
}

export const MAX_FILE = 5 * 1024 * 1024;

/** Reads an .ipynb the person picked. The API checks the format; this catches what isn't JSON at all. */
export async function readImport(file: File): Promise<{ name: string; content: unknown }> {
  if (file.size > MAX_FILE) throw new Error("A notebook can be up to 5 MB. Clear its outputs in Jupyter first.");
  try {
    return { name: file.name.replace(/\.(ipynb|json)$/i, "").slice(0, 200) || "Imported", content: JSON.parse(await file.text()) };
  } catch {
    throw new Error(`${file.name} isn't a notebook file.`);
  }
}

export function download(name: string, data: BlobPart, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
