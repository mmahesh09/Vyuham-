"use client";

import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { useMe } from "@/features/auth/hooks";
import { api } from "@/lib/api/client";

import { isActive, type Job, type JobDetail, type JobKind, type JobStatus } from "./jobs";

/** Mirrors backend/app/routers/engineering.py. */
export type Days = "1" | "7" | "30";
export type Overview = {
  days: number;
  pipelines: { active: number; drafts: number; running: number };
  jobs: Record<string, number>;
  rows_read: number;
  bytes_read: number;
  run_time: { median_ms: number | null; max_ms: number | null };
  series: { start: string; completed: number; failed: number; median_ms: number | null; max_ms: number | null }[];
  quality: { score: number | null; checked: number; unchecked: number; lowest: { dataset_id: string; name: string; score: number }[] };
  /** Null for people who may not see connections. */
  sources: {
    total: number;
    failing: number;
    items: { id: string; name: string; kind: string; health: "ok" | "failing" | "stale" | "off"; checked_at: string | null; error: string | null }[];
  } | null;
  failures: Job[];
  ingestion: Job[];
};
export type JobFilters = { kind: JobKind | null; status: JobStatus | null; days: string; search: string };

const keys = {
  all: ["engineering"] as const,
  overview: (days: Days) => ["engineering", "overview", days] as const,
  jobs: (f: JobFilters) => ["engineering", "jobs", f] as const,
  job: (kind: string, id: string) => ["engineering", "job", kind, id] as const,
};

/** What this person may do here. `view` is false on an API without the job history: the website can be newer than it. */
export function useEngineeringAccess() {
  const permissions = useMe().data?.permissions;
  return { loading: !permissions, view: !!permissions?.includes("jobs.view"), write: !!permissions?.includes("data.write") };
}

const SLOW = 30_000;
const FAST = 3_000;

export const useOverview = (days: Days, enabled: boolean) =>
  useQuery({
    queryKey: keys.overview(days),
    queryFn: () => api<Overview>(`/engineering/overview?days=${days}&tz=${encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC")}`),
    enabled,
    placeholderData: keepPreviousData,
    refetchInterval: SLOW,
  });

/** The job list, a page at a time. Looks again every few seconds while something is going, otherwise twice a minute. */
export const useJobs = (f: JobFilters, enabled: boolean) =>
  useInfiniteQuery({
    queryKey: keys.jobs(f),
    queryFn: ({ pageParam }) => {
      const p = new URLSearchParams({ days: f.days });
      if (f.kind) p.set("kind", f.kind);
      if (f.status) p.set("state", f.status);
      if (f.search) p.set("search", f.search);
      if (pageParam) p.set("before", pageParam);
      return api<{ jobs: Job[]; next: string | null }>(`/engineering/jobs?${p}`);
    },
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next,
    enabled,
    placeholderData: keepPreviousData,
    refetchInterval: (q) => (q.state.data?.pages.some((p) => p.jobs.some(isActive)) ? FAST : SLOW),
  });

export const useJob = (kind: string | null, id: string | null) =>
  useQuery({
    queryKey: keys.job(kind ?? "", id ?? ""),
    queryFn: () => api<JobDetail>(`/engineering/jobs/${kind}/${id}`),
    enabled: !!kind && !!id,
    refetchInterval: (q) => (q.state.data && isActive(q.state.data) ? FAST : false),
  });

/** Run something again, or stop it. Everything that shows runs is out of date afterwards. */
export function useJobAction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ path, body }: { path: string; body?: unknown }) =>
      api<unknown>(path, { method: "POST", ...(body === undefined ? {} : { body: JSON.stringify(body) }) }),
    onSuccess: () => {
      for (const queryKey of [keys.all, ["pipelines"], ["datasets"], ["dynamic"]]) qc.invalidateQueries({ queryKey });
    },
  });
}
