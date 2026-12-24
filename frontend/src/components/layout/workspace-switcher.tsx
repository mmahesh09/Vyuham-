"use client";

import { Check, ChevronsUpDown, Plus, Settings } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useMe } from "@/features/auth/hooks";
import { useSwitchWorkspace, useWorkspaces } from "@/features/workspaces/api";
import { NewWorkspaceDialog } from "@/features/workspaces/new-workspace-dialog";
import { roleLabel } from "@/lib/roles";

/** The current workspace's name, and a menu to switch, make a new one or open its settings. */
export function WorkspaceSwitcher({ workspaceName, onNavigate }: { workspaceName: string; onNavigate?: () => void }) {
  const list = useWorkspaces();
  const change = useSwitchWorkspace();
  const canConfigure = useMe().data?.permissions?.includes("workspace.settings") ?? false;
  const [creating, setCreating] = useState(false);
  const name = <span className="truncate text-[13.5px] font-semibold text-text">{workspaceName}</span>;
  const workspaces = list.data?.workspaces ?? [];
  const canCreate = list.data?.can_create ?? false;
  // Nothing to switch to and nothing to manage: just the name.
  if (workspaces.length < 2 && !canCreate && !canConfigure) return name;

  const orgs = [...new Map(workspaces.map((w) => [w.organization_id, w.organization_name])).entries()];
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <button type="button" className="flex min-w-0 items-center gap-1 rounded text-left hover:text-text" aria-label={`Workspace: ${workspaceName}. Switch or manage workspaces`} />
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
                  <span className="text-xs text-faint">{roleLabel(w.role)}</span>
                  {w.current && <Check className="size-4" aria-label="Current workspace" />}
                </DropdownMenuItem>
              ))}
            </div>
          ))}
          {change.isError && <p className="px-2 py-1.5 text-xs text-accent">{change.error.message}</p>}
          {(canCreate || canConfigure) && workspaces.length > 0 && <DropdownMenuSeparator />}
          {canCreate && (
            <DropdownMenuItem onClick={() => setCreating(true)}>
              <Plus aria-hidden /> New workspace
            </DropdownMenuItem>
          )}
          {canConfigure && (
            <DropdownMenuItem render={<Link href="/settings/workspace" onClick={onNavigate} />}>
              <Settings aria-hidden /> Workspace settings
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <NewWorkspaceDialog open={creating} onOpenChange={setCreating} />
    </>
  );
}
