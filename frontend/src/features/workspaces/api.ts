"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";

import { api, type Role } from "@/lib/api/client";

/** Mirrors backend/app/routers/organizations.py. */
export type WorkspaceSummary = { id: string; name: string; organization_id: string; organization_name: string; role: string; current: boolean };
export type Workspaces = { current_workspace_id: string; workspaces: WorkspaceSummary[]; can_create: boolean };
export type WorkspaceDetail = { id: string; name: string; description: string | null; my_role: Role };
export type WorkspaceMember = { id: string; name: string; email: string; role: Role; org_role: Role };
export type OrgMember = { id: string; name: string; email: string; role: Role };
/** Roles given per workspace. Owners and admins have every workspace through the organization. */
export type WorkspaceRole = "data_engineer" | "viewer";

const keys = {
  all: ["workspaces"] as const,
  detail: (id: string) => ["workspaces", id] as const,
  members: (id: string) => ["workspaces", id, "members"] as const,
  org: ["organization", "current"] as const,
  orgMembers: ["organization", "current", "members"] as const,
};

export const useWorkspaces = () => useQuery({ queryKey: keys.all, queryFn: () => api<Workspaces>("/workspaces"), staleTime: 60_000 });

/** Saved on the server and checked on every request; the app then reloads so nothing of the old workspace stays. */
const switchTo = (workspace_id: string) => api<Workspaces>("/me/workspace", { method: "PUT", body: JSON.stringify({ workspace_id }) });

export const useSwitchWorkspace = () => useMutation({ mutationFn: switchTo, onSuccess: () => window.location.assign("/home") });

/** Makes the workspace, then opens it. */
export function useCreateWorkspace() {
  return useMutation({
    mutationFn: async (name: string) => {
      const ws = await api<WorkspaceDetail>("/workspaces", { method: "POST", body: JSON.stringify({ name }) });
      await switchTo(ws.id);
    },
    onSuccess: () => window.location.assign("/home"),
  });
}

export const useWorkspace = (id: string) =>
  useQuery({ queryKey: keys.detail(id), queryFn: () => api<WorkspaceDetail>(`/workspaces/${id}`), enabled: !!id });

export function useUpdateWorkspace(id: string) {
  const qc = useQueryClient();
  const router = useRouter();
  return useMutation({
    mutationFn: (body: { name: string; description: string | null }) => api<WorkspaceDetail>(`/workspaces/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
    onSuccess: (ws) => {
      qc.setQueryData(keys.detail(id), ws);
      void qc.invalidateQueries({ queryKey: keys.all, exact: true });
      void qc.invalidateQueries({ queryKey: ["auth", "me"] });
      router.refresh(); // the sidebar gets the name from the server layout
    },
  });
}

export const useWorkspaceMembers = (id: string) =>
  useQuery({ queryKey: keys.members(id), queryFn: () => api<WorkspaceMember[]>(`/workspaces/${id}/members`), enabled: !!id });

/** Everyone in the organization. Owners and admins only; the API refuses others. */
export const useOrgMembers = (enabled: boolean) =>
  useQuery({ queryKey: keys.orgMembers, queryFn: () => api<OrgMember[]>("/organizations/current/members"), enabled });

export const useOrgRole = () => useQuery({ queryKey: keys.org, queryFn: () => api<{ name: string; my_role: Role }>("/organizations/current") });

export function useWorkspaceAccess(id: string) {
  const qc = useQueryClient();
  const onSuccess = () => {
    void qc.invalidateQueries({ queryKey: keys.members(id) });
    void qc.invalidateQueries({ queryKey: ["workspace"] }); // the Team page's lists
  };
  return {
    set: useMutation({
      mutationFn: ({ userId, role }: { userId: string; role: WorkspaceRole }) =>
        api(`/workspaces/${id}/members/${userId}`, { method: "PUT", body: JSON.stringify({ role }) }),
      onSuccess,
    }),
    remove: useMutation({ mutationFn: (userId: string) => api<void>(`/workspaces/${id}/members/${userId}`, { method: "DELETE" }), onSuccess }),
  };
}

export function useTransferOwnership() {
  const qc = useQueryClient();
  const router = useRouter();
  return useMutation({
    mutationFn: (user_id: string) => api("/organizations/current/transfer", { method: "POST", body: JSON.stringify({ user_id }) }),
    onSuccess: async () => {
      await qc.invalidateQueries(); // the person's own role changed, so everything they may do did too
      router.refresh();
    },
  });
}
