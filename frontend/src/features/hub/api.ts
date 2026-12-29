import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import type { ConnectionKind } from "@/features/connections/api";
import { api, ApiError } from "@/lib/api/client";

/** Mirrors backend/app/routers/hub.py. */
export type Stability = "production" | "beta" | "experimental" | "planned";
export type InstallState = "draft" | "awaiting_approval" | "installing" | "installed" | "failed" | "disabled" | "upgrading" | "uninstalling";
export type Install = {
  state: InstallState;
  version: string;
  health: "unknown" | "ok" | "failing";
  update: string | null;
  connections: number;
  failing: number;
  paused: number;
};
export type Category = { id: string; label: string };
export type Plugin = {
  slug: string;
  name: string;
  description: string;
  category: string;
  more_categories: string[];
  keywords: string[];
  publisher: string;
  builtin: boolean;
  blocked: string | null;
  status: Stability;
  version: string | null;
  license: string | null;
  compatible: boolean | null;
  released: string | null;
  documentation_url: string | null;
  today: string | null;
  requested: boolean;
  kind: ConnectionKind | null;
  install: Install | null;
};
export type Catalog = {
  vyuham_version: string;
  can_manage: boolean;
  categories: Category[];
  plugins: Plugin[];
  most_requested: { slug: string; workspaces: number }[];
  recommended: { slug: string; reason: string }[];
};
export type PluginPermission = { scope: string; label: string; detail: string; sensitive: boolean; reason: string; optional: boolean };
export type FormField = {
  type: "string" | "integer" | "boolean";
  title: string;
  description: string | null;
  default: string | number | boolean | null;
  enum: string[] | null;
  minimum: number | null;
  maximum: number | null;
  multiline: boolean;
};
export type FormSchema = { properties: Record<string, FormField>; required: string[] };
export type PluginDetail = Plugin & {
  manifest: {
    minimum_vyuham_version: string;
    maximum_vyuham_version: string | null;
    installation_instructions: string[];
    configuration_schema: FormSchema;
    secrets_schema: FormSchema;
    changelog: { version: string; date: string; changes: string[] }[];
  } | null;
  permissions: PluginPermission[];
  capabilities: { id: string; label: string; supported: boolean }[];
};

const KEY = ["hub"] as const;

export const useCatalog = () => useQuery({ queryKey: [...KEY, "plugins"], queryFn: () => api<Catalog>("/hub/v1/plugins") });

export const usePlugin = (slug: string) =>
  useQuery({ queryKey: [...KEY, "plugins", slug], queryFn: () => api<PluginDetail>(`/hub/v1/plugins/${encodeURIComponent(slug)}`) });

/** Ask for a planned plugin, or take the request back. Counts once per workspace. */
export function useRequestPlugin() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ slug, requested }: { slug: string; requested: boolean }) =>
      api<void>(`/hub/v1/plugins/${encodeURIComponent(slug)}/request`, { method: requested ? "PUT" : "DELETE" }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: KEY }),
  });
}

/** After a connection is added in the dialog, what the Hub says is installed has changed. */
export function useRefreshHub() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: KEY });
}

// ---------- one workspace's installation ----------

export type Step = { id: string; label: string; status: "waiting" | "running" | "done" | "failed"; detail: string | null };
export type Job = { id: string; action: "install" | "upgrade" | "rollback" | "uninstall"; status: string; steps: Step[]; error: string | null; created_at: string; finished_at: string | null };
export type Grant = PluginPermission & { requested: boolean; approved: boolean; approved_by: string | null; approved_at: string | null };
export type Installation = {
  slug: string;
  name: string;
  category: string;
  kind: ConnectionKind | null;
  state: InstallState;
  version: string;
  update: string | null;
  new_scopes: string[];
  rollback_to: string | null;
  error: string | null;
  blocked: string | null;
  health: Install["health"];
  health_detail: string | null;
  health_checked_at: string | null;
  requested_by: string | null;
  created_at: string;
  connections: number;
  job: Job | null;
  can_manage: boolean;
  config: Record<string, Value>;
  secrets: { field: string; last4: string; changed_at: string | null }[];
  permissions: Grant[];
  actions: { name: string; label: string; scope: string; allowed: boolean; opens: boolean }[];
  home: string | null;
  events: { kind: string; message: string; by: string | null; created_at: string }[];
};
export type Value = string | number | boolean;
export type Leaving = { datasets: number; refreshing: number; connections: string[]; credentials: number; needed_by: string[] };

const at = (slug: string) => `/hub/v1/plugins/${encodeURIComponent(slug)}`;
const send = <T,>(path: string, method: string, body?: unknown) => api<T>(path, { method, body: body === undefined ? undefined : JSON.stringify(body) });
const installationKey = (slug: string) => [...KEY, "installation", slug] as const;

export const isBusy = (state: InstallState) => state === "installing" || state === "upgrading" || state === "uninstalling";

/** The installation, asked for again every second while a job is changing it. Null: there isn't one. */
export function useInstallation(slug: string, enabled = true) {
  return useQuery({
    queryKey: installationKey(slug),
    queryFn: async () => {
      try {
        return await api<Installation>(`${at(slug)}/installation`);
      } catch (e) {
        if (e instanceof ApiError && e.status === 404) return null;
        throw e;
      }
    },
    enabled,
    refetchInterval: (q) => (q.state.data && isBusy(q.state.data.state) ? 1000 : false),
  });
}

export type Change =
  | { do: "install"; config: Record<string, Value>; secrets: Record<string, string>; scopes: string[]; approved: boolean }
  | { do: "configure"; config: Record<string, Value>; secrets: Record<string, string> }
  | { do: "approve" | "upgrade" | "permissions"; scopes: string[] }
  | { do: "reject"; reason: string }
  | { do: "retry" | "rollback" | "disable" | "enable" | "test" | "uninstall" };

/** Every change to an installation answers with the installation as it is now. */
export function useChange(slug: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ do: what, ...body }: Change) => {
      const path = `${at(slug)}/installation`;
      if (what === "install") return send<Installation | null>(path, "POST", body);
      if (what === "uninstall") return send<Installation | null>(path, "DELETE");
      if (what === "configure") return send<Installation | null>(`${path}/configuration`, "PUT", body);
      if (what === "permissions") return send<Installation | null>(`${path}/permissions`, "PUT", body);
      return send<Installation | null>(`${path}/${what}`, "POST", body);
    },
    onSuccess: (now) => {
      queryClient.setQueryData(installationKey(slug), now);
      return queryClient.invalidateQueries({ queryKey: [...KEY, "plugins"] });
    },
  });
}

export const useLeaving = (slug: string, enabled: boolean) =>
  useQuery({ queryKey: [...KEY, "leaving", slug], queryFn: () => api<Leaving>(`${at(slug)}/installation/uninstall`), enabled, staleTime: 0 });

// ---------- looking inside the other system ----------

export type Open = { action: string; params: Record<string, unknown> };
export type Rows = {
  title: string;
  columns: { id: string; label: string; numeric: boolean }[];
  rows: { cells: Record<string, unknown>; open: Open | null; buttons: (Open & { label: string; confirm: string | null })[] }[];
  next: Open | null;
  note: string | null;
  empty: string;
};
export type Imported = { dataset_id: string; name: string; rows: number; truncated: boolean };

export const useBrowse = (slug: string, open: Open | null) =>
  useQuery({
    queryKey: [...KEY, "browse", slug, open],
    queryFn: async () => (await send<{ table: Rows | null }>(`${at(slug)}/run`, "POST", open)).table,
    enabled: open !== null,
    retry: false,
    staleTime: 30_000,
  });

/** A row's button: "fetch" copies something into a new dataset, anything else starts work over there. */
export const pressButton = async (slug: string, { action, params }: Open): Promise<{ imported?: Imported; message?: string | null }> =>
  action === "fetch"
    ? { imported: await send<Imported>(`${at(slug)}/import`, "POST", { action, params }) }
    : { message: (await send<{ message: string | null }>(`${at(slug)}/run`, "POST", { action, params })).message };
