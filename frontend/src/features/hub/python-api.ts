import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api } from "@/lib/api/client";

/** Mirrors backend/app/routers/hub_python.py. */
export type Vulnerability = { id: string | null; aliases: string[]; summary: string; fixed_in: string[]; link: string | null };
export type Package = {
  name: string;
  title: string;
  summary: string;
  version: string;
  author: string | null;
  license: string | null;
  homepage: string | null;
  source: string | null;
  page: string;
  requires_python: string | null;
  requires: string[];
  vulnerabilities: Vulnerability[];
  pythons: string[];
  releases: { version: string; date: string | null; yanked: boolean; prerelease: boolean }[];
  release_count: number;
  refused: string | null;
};
export type Policy = { allow: string[]; block: string[]; licenses: string[]; vulnerable: "warn" | "block" };
export type EnvironmentStatus = "draft" | "queued" | "running" | "failed" | "ready" | "changed";
export type Environment = { id: string; name: string; python_version: string; project_id: string | null; packages: number; status: EnvironmentStatus; created_at: string };
export type Build = { id: string; number: number; status: string; packages: Record<string, string>; installed: number | null; error: string | null; size_bytes: number | null; created_at: string; finished_at: string | null };
export type EnvironmentDetail = Environment & {
  pinned: { name: string; version: string; license: string | null; summary: string | null; vulnerabilities: Vulnerability[]; refused: string | null }[];
  conflicts: { package: string; message: string }[];
  active_build: string | null;
  lock: { name: string; version: string }[];
  builds: Build[];
};
export type Overview = { runner: "ready" | "unreachable" | "none"; pythons: string[]; can_manage: boolean; policy: Policy; suggested: Record<string, string[]>; environments: Environment[] };

const ROOT = "/hub/v1/python";
const KEY = ["hub", "python"] as const;
const enc = encodeURIComponent;
const post = <T,>(path: string, body?: unknown, method = "POST") => api<T>(`${ROOT}${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body) });

export const usePython = () => useQuery({ queryKey: KEY, queryFn: () => api<Overview>(ROOT) });
export const usePackageSearch = (q: string) =>
  useQuery({
    queryKey: [...KEY, "search", q],
    queryFn: () => api<{ state: "ready" | "loading"; names: string[] }>(`${ROOT}/search?q=${enc(q)}`),
    enabled: q.length > 1,
    placeholderData: (before) => before,
    refetchInterval: (query) => (query.state.data?.state === "loading" ? 3000 : false),
  });
export const usePackage = (name: string | null) =>
  useQuery({ queryKey: [...KEY, "package", name], queryFn: () => api<Package>(`${ROOT}/packages/${enc(name!)}`), enabled: name !== null, retry: false });
export const useEnvironment = (id: string) =>
  useQuery({
    queryKey: [...KEY, "environment", id],
    queryFn: () => api<EnvironmentDetail>(`${ROOT}/environments/${id}`),
    refetchInterval: (q) => (["queued", "running"].includes(q.state.data?.status ?? "") ? 1500 : false),
  });
export const useUpdates = (id: string, versions: string, enabled: boolean) =>
  useQuery({ queryKey: [...KEY, "updates", id, versions], queryFn: () => api<Record<string, string>>(`${ROOT}/environments/${id}/updates`), enabled, staleTime: 600_000 });

export function useCreateEnvironment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: { name: string; python_version: string }) => post<EnvironmentDetail>("/environments", body),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: KEY, exact: true }),
  });
}
export function useDeleteEnvironment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => post<void>(`/environments/${id}`, undefined, "DELETE"),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: KEY, exact: true }),
  });
}
export function useSavePolicy() {
  const queryClient = useQueryClient();
  return useMutation({ mutationFn: (policy: Policy) => post<Policy>("/policy", policy, "PUT"), onSuccess: () => queryClient.invalidateQueries({ queryKey: KEY }) });
}

export type EnvironmentChange =
  | { do: "choose"; name: string; version?: string }
  | { do: "drop"; name: string }
  | { do: "import"; filename: string; text: string }
  | { do: "build" }
  | { do: "activate"; build: string };

/** Every change to an environment answers with the environment as it is now. */
export function useChangeEnvironment(id: string) {
  const queryClient = useQueryClient();
  const path = `/environments/${id}`;
  return useMutation({
    mutationFn: (c: EnvironmentChange) => {
      if (c.do === "choose") return post<EnvironmentDetail>(`${path}/packages`, { name: c.name, version: c.version ?? null });
      if (c.do === "drop") return post<EnvironmentDetail>(`${path}/packages?name=${enc(c.name)}`, undefined, "DELETE");
      if (c.do === "import") return post<EnvironmentDetail>(`${path}/import`, { filename: c.filename, text: c.text });
      if (c.do === "build") return post<EnvironmentDetail>(`${path}/builds`);
      return post<EnvironmentDetail>(`${path}/builds/${c.build}/activate`);
    },
    onSuccess: (now) => {
      queryClient.setQueryData([...KEY, "environment", id], now);
      return queryClient.invalidateQueries({ queryKey: KEY, exact: true });
    },
  });
}

export async function exportEnvironment(id: string, format: "requirements" | "pyproject" | "lock"): Promise<string> {
  const res = await fetch(`/api${ROOT}/environments/${id}/export?format=${format}`, { credentials: "same-origin" });
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.detail ?? "The file couldn't be made. Try again.");
  return res.text();
}
