"use client";

import { X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { InlineAlert } from "@/components/app/inline-alert";
import { Panel, PanelHeader } from "@/components/app/panel";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { Skeleton } from "@/components/ui/skeleton";
import type { Role } from "@/lib/api/client";
import { roleLabel } from "@/lib/roles";

import { useOrgMembers, useWorkspaceAccess, useWorkspaceMembers, type WorkspaceMember, type WorkspaceRole } from "./api";

const everywhere = (role: Role) => role === "owner" || role === "admin";
/** A workspace role can't be higher than the person's role in the organization. */
const rolesFor = (orgRole: Role): WorkspaceRole[] => (orgRole === "viewer" ? ["viewer"] : ["data_engineer", "viewer"]);

/** Who can open this workspace, and as what. */
export function WorkspaceAccess({ workspaceId, canManage, meId }: { workspaceId: string; canManage: boolean; meId: string }) {
  const members = useWorkspaceMembers(workspaceId);
  const org = useOrgMembers(canManage);
  const access = useWorkspaceAccess(workspaceId);
  const [adding, setAdding] = useState("");
  const [removing, setRemoving] = useState<WorkspaceMember | null>(null);
  const busy = access.set.isPending || access.remove.isPending;
  const error = access.set.error ?? access.remove.error ?? org.error;

  const inside = new Set(members.data?.map((m) => m.id));
  const outside = members.data && org.data ? org.data.filter((m) => !inside.has(m.id) && !everywhere(m.role)) : [];
  const chosen = outside.find((m) => m.id === adding);

  return (
    <Panel variant="list">
      <PanelHeader title="Who can open this workspace" />
      {members.isPending && <Skeleton className="m-4 h-24" />}
      {members.isError && <InlineAlert className="m-4">{members.error.message}</InlineAlert>}
      {error && <InlineAlert className="m-4">{error.message}</InlineAlert>}
      {members.data?.map((m) => (
        <div key={m.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-5 py-3">
          <div className="min-w-0 flex-1 basis-48">
            <p className="truncate text-[14px] text-text">{m.name}{m.id === meId && <span className="text-muted"> (you)</span>}</p>
            <p className="truncate text-[12.5px] text-muted">{m.email}</p>
          </div>
          {!canManage || everywhere(m.org_role) ? (
            <span className="text-[13px] text-muted">{roleLabel(m.role)}{everywhere(m.org_role) && ", opens every workspace"}</span>
          ) : (
            <div className="flex items-center gap-1">
              <NativeSelect
                aria-label={`Role for ${m.name}`}
                value={m.role}
                disabled={busy || rolesFor(m.org_role).length < 2}
                onChange={(e) => access.set.mutate({ userId: m.id, role: e.target.value as WorkspaceRole })}
              >
                {rolesFor(m.org_role).map((r) => <option key={r} value={r}>{roleLabel(r)}</option>)}
              </NativeSelect>
              <Button variant="ghost" size="icon" aria-label={`Remove ${m.name} from this workspace`} disabled={busy} onClick={() => setRemoving(m)}>
                <X aria-hidden />
              </Button>
            </div>
          )}
        </div>
      ))}

      {canManage && org.data && members.data && (
        <div className="flex flex-col gap-2 px-5 py-4">
          {outside.length > 0 && (
            <form
              className="flex flex-wrap items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (chosen) access.set.mutate({ userId: chosen.id, role: rolesFor(chosen.role)[0] }, { onSuccess: () => setAdding("") });
              }}
            >
              <NativeSelect aria-label="Person to add" value={chosen ? adding : ""} onChange={(e) => setAdding(e.target.value)}>
                <option value="">Add someone from your organization</option>
                {outside.map((m) => <option key={m.id} value={m.id}>{m.name} ({m.email}), {roleLabel(m.role)}</option>)}
              </NativeSelect>
              <Button type="submit" variant="outline" disabled={!chosen || busy}>Add</Button>
            </form>
          )}
          <p className="text-[13px] text-muted">
            {outside.length === 0 && "Everyone in your organization is already here. "}
            To bring in someone new, <Link href="/team?tab=members" className="text-highlight underline-offset-4 hover:underline">invite them from Team</Link>.
          </p>
        </div>
      )}

      <AlertDialog open={!!removing} onOpenChange={(open) => !open && setRemoving(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove {removing?.name} from this workspace?</AlertDialogTitle>
            <AlertDialogDescription>They can&apos;t open its data or dashboards any more, and their tasks here become unassigned. They stay in your organization.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (removing) access.remove.mutate(removing.id);
                setRemoving(null);
              }}
            >
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Panel>
  );
}
