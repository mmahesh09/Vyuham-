"use client";

import { useState } from "react";

import { InlineAlert } from "@/components/app/inline-alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { ApiError } from "@/lib/api/client";

import { useCreateWorkspace } from "./api";

export function NewWorkspaceDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const create = useCreateWorkspace();
  const [name, setName] = useState("");
  const busy = create.isPending || create.isSuccess; // still loading the new workspace

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (busy) return;
        create.reset();
        setName("");
        onOpenChange(o);
      }}
    >
      <DialogContent className="sm:max-w-md">
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            // A plan limit has its own dialog (PlanLimitDialog), so this one steps aside.
            create.mutate(name.trim(), { onError: (err) => err instanceof ApiError && err.status === 402 && onOpenChange(false) });
          }}
        >
          <DialogHeader>
            <DialogTitle>New workspace</DialogTitle>
            <DialogDescription>It starts empty, with its own data and dashboards. Owners and admins can open it right away; you choose who else can.</DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor="new-workspace-name">Name</FieldLabel>
            <Input id="new-workspace-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} autoComplete="off" required />
          </Field>
          {create.isError && <InlineAlert>{create.error.message}</InlineAlert>}
          <DialogFooter>
            <Button type="submit" disabled={busy || !name.trim()}>{busy ? "Creating…" : "Create workspace"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
