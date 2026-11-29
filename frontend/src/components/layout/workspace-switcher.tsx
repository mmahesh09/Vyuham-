"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import { Check, ChevronsUpDown } from "lucide-react";

import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { api } from "@/lib/api/client";

/** Mirrors backend/app/routers/organizations.py WorkspacesOut. */
type WorkspaceSummary = { id: string; name: string; organization_id: string; organization_name: string; role: string; current: boolean };
type Workspaces = { current_workspace_id: string; workspaces: WorkspaceSummary[]; can_create: boolean };

/**
 * The current workspace's name; a menu to switch when the person belongs to more than one.
 * Switching is saved on the server (PUT /me/workspace) and checked on every request, then the app reloads
 * so nothing from the previous workspace stays on screen or in the cache.
 */
export function WorkspaceSwitcher({ workspaceName }: { workspaceName: string }) {
  const list = useQuery({ queryKey: ["workspaces"], queryFn: () => api<Workspaces>("/workspaces"), staleTime: 60_000 });
  const change = useMutation({
    mutationFn: (workspace_id: string) => api<Workspaces>("/me/workspace", { method: "PUT", body: JSON.stringify({ workspace_id }) }),
    onSuccess: () => window.location.assign("/home"),
  });
  const name = <span className="truncate text-[13.5px] font-semibold text-text">{workspaceName}</span>;
  const workspaces = list.data?.workspaces ?? [];
  if (workspaces.length < 2) return name;

  const orgs = [...new Map(workspaces.map((w) => [w.organization_id, w.organization_name])).entries()];
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <button type="button" className="flex min-w-0 items-center gap-1 rounded text-left hover:text-text" aria-label={`Workspace: ${workspaceName}. Switch workspace`} />
        }
      >
        {name}
        <ChevronsUpDown className="size-3.5 shrink-0 text-faint" aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        {orgs.map(([orgId, orgName], i) => (
          <div key={orgId}>
            {i > 0 && <DropdownMenuSeparator />}
            {orgs.length > 1 && <p className="px-2 py-1 text-xs text-faint">{orgName}</p>}
            {workspaces.filter((w) => w.organization_id === orgId).map((w) => (
              <DropdownMenuItem key={w.id} disabled={w.current || change.isPending} onClick={() => !w.current && change.mutate(w.id)}>
                <span className="min-w-0 flex-1 truncate">{w.name}</span>
                <span className="text-xs text-faint">{w.role}</span>
                {w.current && <Check className="size-4" aria-label="Current workspace" />}
              </DropdownMenuItem>
            ))}
          </div>
        ))}
        {change.isError && <p className="px-2 py-1.5 text-xs text-accent">{change.error.message}</p>}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
