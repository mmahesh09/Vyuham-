"use client";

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

import { useOrgMembers, useOrgRole, useTransferOwnership } from "./api";

/** Hand the whole organization to an admin. Only its owner sees this. */
export function OwnershipPanel() {
  const org = useOrgRole();
  const isOwner = org.data?.my_role === "owner";
  const members = useOrgMembers(isOwner);
  const transfer = useTransferOwnership();
  const [to, setTo] = useState("");
  const [asking, setAsking] = useState(false);
  if (!org.data || !isOwner || !members.data) return null;

  const admins = members.data.filter((m) => m.role === "admin");
  const chosen = admins.find((m) => m.id === to);
  return (
    <Panel variant="flush">
      <PanelHeader title="Transfer ownership" />
      <div className="flex flex-col gap-3 p-5">
        <p className="max-w-[65ch] text-[13px] text-muted">
          You own {org.data.name}, with all its workspaces. The new owner takes over billing and deletion, and you become an admin.
        </p>
        {admins.length === 0 ? (
          <p className="max-w-[65ch] text-[13px] text-muted">
            Only an admin can become the owner. <Link href="/team?tab=members" className="text-highlight underline-offset-4 hover:underline">Make someone an admin in Team</Link> first.
          </p>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <NativeSelect aria-label="New owner" value={chosen ? to : ""} onChange={(e) => setTo(e.target.value)}>
              <option value="">Choose an admin</option>
              {admins.map((m) => <option key={m.id} value={m.id}>{m.name} ({m.email})</option>)}
            </NativeSelect>
            <Button variant="outline" disabled={!chosen || transfer.isPending} onClick={() => setAsking(true)}>
              {transfer.isPending ? "Transferring…" : "Transfer"}
            </Button>
          </div>
        )}
        {transfer.isError && <InlineAlert>{transfer.error.message}</InlineAlert>}
      </div>
      <AlertDialog open={asking} onOpenChange={setAsking}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Make {chosen?.name} the owner of {org.data.name}?</AlertDialogTitle>
            <AlertDialogDescription>You become an admin straight away. Only {chosen?.name} can give ownership back.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (chosen) transfer.mutate(chosen.id);
                setAsking(false);
              }}
            >
              Transfer ownership
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Panel>
  );
}
