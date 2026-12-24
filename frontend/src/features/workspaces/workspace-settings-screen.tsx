"use client";

import Link from "next/link";
import { useState } from "react";

import { InlineAlert } from "@/components/app/inline-alert";
import { PageContainer } from "@/components/app/page-container";
import { PageHeader } from "@/components/app/page-header";
import { Panel, PanelHeader } from "@/components/app/panel";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { useMe } from "@/features/auth/hooks";

import { useUpdateWorkspace, useWorkspace, type WorkspaceDetail } from "./api";
import { OwnershipPanel } from "./ownership-panel";
import { WorkspaceAccess } from "./workspace-access";

export function WorkspaceSettingsScreen() {
  const { data: me } = useMe();
  const id = me?.workspace.id ?? "";
  const canEdit = me?.permissions?.includes("workspace.settings") ?? false;
  const canManage = me?.permissions?.includes("members.manage") ?? false;
  const ws = useWorkspace(id);

  return (
    <PageContainer width="narrow" className="gap-6">
      <PageHeader title="Workspace settings" description={canEdit ? undefined : "Only owners and admins can change these."} />
      {ws.isPending && <Skeleton className="h-64 w-full rounded-2xl" />}
      {ws.isError && <InlineAlert action={<Button size="sm" variant="outline" onClick={() => void ws.refetch()}>Try again</Button>}>{ws.error.message}</InlineAlert>}
      {ws.data && (
        <>
          <General key={ws.data.id} ws={ws.data} canEdit={canEdit} />
          <WorkspaceAccess workspaceId={ws.data.id} canManage={canManage} meId={me?.id ?? ""} />
          <OwnershipPanel />
          <p className="text-[13px] text-muted">
            To leave the organization or delete this workspace, go to{" "}
            <Link href="/profile#account" className="text-highlight underline-offset-4 hover:underline">Account in your profile</Link>.
          </p>
        </>
      )}
    </PageContainer>
  );
}

function General({ ws, canEdit }: { ws: WorkspaceDetail; canEdit: boolean }) {
  const save = useUpdateWorkspace(ws.id);
  const [name, setName] = useState(ws.name);
  const [description, setDescription] = useState(ws.description ?? "");
  const next = { name: name.trim(), description: description.trim() || null };
  const changed = next.name !== ws.name || next.description !== ws.description;

  return (
    <Panel variant="flush">
      <PanelHeader title="General" />
      <form
        className="flex flex-col gap-4 p-5"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(next);
        }}
      >
        <Field>
          <FieldLabel htmlFor="ws-name">Name</FieldLabel>
          <Input id="ws-name" value={name} onChange={(e) => (setName(e.target.value), save.reset())} maxLength={120} readOnly={!canEdit} autoComplete="off" required />
        </Field>
        <Field>
          <FieldLabel htmlFor="ws-description">Description</FieldLabel>
          <Textarea id="ws-description" value={description} onChange={(e) => (setDescription(e.target.value), save.reset())} maxLength={500} rows={3} readOnly={!canEdit} />
        </Field>
        {save.isError && <InlineAlert>{save.error.message}</InlineAlert>}
        {canEdit && (
          <div className="flex items-center gap-3">
            <Button type="submit" disabled={!changed || !next.name || save.isPending}>{save.isPending ? "Saving…" : "Save changes"}</Button>
            <span role="status" className="text-[13px] text-muted">{save.isSuccess && !changed ? "Saved" : ""}</span>
          </div>
        )}
      </form>
    </Panel>
  );
}
