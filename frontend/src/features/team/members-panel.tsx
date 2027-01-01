"use client";

import { format, formatDistanceToNow, parseISO } from "date-fns";
import { Check, Copy, RotateCw, Send, UserMinus, UserPlus, X } from "lucide-react";
import posthog from "@/lib/analytics";
import { useState } from "react";

import { NativeSelect } from "@/components/ui/native-select";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { LEAVE_LABEL, PresenceAvatar, STATUS } from "@/features/presence/status";
import type { Member } from "@/features/profile/api";
import { initials } from "@/features/profile/team-tree";
import type { Role } from "@/lib/api/client";
import { ASSIGNABLE_ROLES, ROLE_HINT, ROLE_LABEL, roleLabel } from "@/lib/roles";

import type { InviteResult } from "./api";
import { useChangeRole, useCreateInvite, useInvites, useRemoveMember, useResendInvite, useRevokeInvite } from "./api";

const RESULT_TEXT: Record<InviteResult["result"], string> = {
  invited: "Invited",
  already_member: "Already a member",
  already_invited: "Already invited",
  invalid: "Not sent",
};

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1600);
      }}
    >
      {copied ? <Check /> : <Copy />} {copied ? "Copied" : "Copy link"}
    </Button>
  );
}

/** One line per address: what happened, and the link (shown once) when an invitation went out. */
function InviteResults({ results }: { results: InviteResult[] }) {
  return (
    <ul className="flex flex-col divide-y divide-line rounded-[12px] border border-line">
      {results.map((r) => (
        <li key={r.email} className="flex flex-col gap-2 px-3 py-2.5 text-sm">
          <span>
            <span className="font-medium">{r.email}</span>
            <span className="text-faint"> · {RESULT_TEXT[r.result]}</span>
          </span>
          {r.message && <span className="text-[13px] text-muted">{r.message}</span>}
          {r.accept_url && (
            <div className="flex items-center gap-2">
              <Input readOnly value={r.accept_url} aria-label={`Invite link for ${r.email}`} onFocus={(e) => e.target.select()} />
              <CopyButton text={r.accept_url} />
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

function InviteDialog() {
  const create = useCreateInvite();
  const [role, setRole] = useState<Role>("data_engineer");
  const [emails, setEmails] = useState("");
  const list = emails.split(/[\s,;]+/).map((e) => e.trim()).filter(Boolean);

  return (
    <Dialog onOpenChange={(o) => o && (create.reset(), setEmails(""), setRole("data_engineer"))}>
      <DialogTrigger render={<Button />}>
        <UserPlus /> Invite people
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Invite to your workspace</DialogTitle>
          <DialogDescription>
            We email each person a link that only works for their address. You can also copy the link and send it yourself.
          </DialogDescription>
        </DialogHeader>
        {create.data ? (
          <div className="flex flex-col gap-3">
            <InviteResults results={create.data} />
            <p className="text-xs text-faint">Links are shown once. Use Resend from the pending list to get a new one.</p>
            <Button type="button" variant="ghost" onClick={() => (create.reset(), setEmails(""))}>
              Invite more people
            </Button>
          </div>
        ) : (
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (!list.length) return;
              create.mutate(
                { role, emails: list },
                {
                  onSuccess: (results) => {
                    if (process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN?.trim()) {
                      posthog.capture("workspace_invite_created", { role, invited_count: results.filter((r) => r.result === "invited").length });
                    }
                  },
                },
              );
            }}
          >
            <Field>
              <FieldLabel htmlFor="inv-email">Email addresses</FieldLabel>
              <Input
                id="inv-email"
                value={emails}
                onChange={(e) => setEmails(e.target.value)}
                placeholder="colleague@company.com, another@company.com"
                required
              />
              <FieldDescription>Separate several addresses with commas. Up to 20 at a time.</FieldDescription>
            </Field>
            <Field>
              <FieldLabel htmlFor="inv-role">Role</FieldLabel>
              <NativeSelect id="inv-role" className="w-full" value={role} onChange={(e) => setRole(e.target.value as Role)}>
                {ASSIGNABLE_ROLES.map((r) => (
                  <option key={r} value={r} className="bg-surface">
                    {ROLE_LABEL[r]}: {ROLE_HINT[r]}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            {create.isError && <p className="text-[13px] text-accent">{create.error.message}</p>}
            <Button type="submit" disabled={create.isPending || !list.length || list.length > 20}>
              <Send /> {create.isPending ? "Sending…" : list.length > 1 ? `Send ${list.length} invitations` : "Send invitation"}
            </Button>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function MembersPanel({ members, meId, isOwner }: { members: Member[]; meId: string; isOwner: boolean }) {
  const invites = useInvites(isOwner);
  const revoke = useRevokeInvite();
  const resend = useResendInvite();
  const changeRole = useChangeRole();
  const remove = useRemoveMember();
  const error = changeRole.error?.message ?? remove.error?.message ?? resend.error?.message ?? revoke.error?.message;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted">
          {members.length} {members.length === 1 ? "person" : "people"} in this workspace
        </p>
        {isOwner && <InviteDialog />}
      </div>
      {error && <p className="text-[13px] text-accent">{error}</p>}
      <ul className="flex flex-col divide-y divide-line rounded-[16px] border border-line">
        {members.map((m) => (
          <li key={m.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
            <PresenceAvatar initials={initials(m.name)} status={m.status} />
            <div className="flex min-w-0 flex-1 flex-col">
              <span className="truncate font-medium">
                {m.name}
                {m.id === meId && <span className="font-normal text-faint"> (you)</span>}
              </span>
              <span className="truncate text-[13px] text-muted">
                {m.status === "on_leave" && m.leave_type
                  ? `${LEAVE_LABEL[m.leave_type]}${m.leave_until ? ` until ${format(parseISO(m.leave_until), "MMM d")}` : ""} · backup: ${m.backup_name ?? "—"}`
                  : `${STATUS[m.status]?.label ?? "Available"}${m.job_role ? ` · ${m.job_role}` : ""}`}
              </span>
            </div>
            {isOwner && m.id !== meId ? (
              <div className="flex items-center gap-2">
                <NativeSelect
 aria-label={`Role of ${m.name}`}
                  
                  value={m.role}
                  disabled={changeRole.isPending}
                  onChange={(e) => changeRole.mutate({ userId: m.id, role: e.target.value as Role })}
                >
                  {(m.role === "owner" ? ["owner" as Role] : ASSIGNABLE_ROLES).map((r) => (
                    <option key={r} value={r} className="bg-surface">
                      {ROLE_LABEL[r]}
                    </option>
                  ))}
                </NativeSelect>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Remove ${m.name}`}
                  onClick={() => window.confirm(`Remove ${m.name} from the workspace? Their tasks become unassigned.`) && remove.mutate(m.id)}
                >
                  <UserMinus />
                </Button>
              </div>
            ) : (
              <span className="rounded-full border border-line px-2.5 py-0.5 text-xs text-muted">{roleLabel(m.role)}</span>
            )}
          </li>
        ))}
      </ul>

      {resend.data && <InviteResults results={[resend.data]} />}
      {isOwner && !!invites.data?.length && (
        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold">Pending invites</h3>
          <ul className="flex flex-col divide-y divide-line rounded-[16px] border border-line">
            {invites.data.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5 text-sm">
                <span className="min-w-0 flex-1">
                  {i.email} · <span>{roleLabel(i.role)}</span>
                  <span className="text-faint"> · expires {formatDistanceToNow(new Date(i.expires_at), { addSuffix: true })}</span>
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={resend.isPending}
                  onClick={() => resend.mutate(i.id)}
                >
                  <RotateCw /> Resend
                </Button>
                <Button variant="ghost" size="icon-sm" aria-label={`Revoke invite for ${i.email}`} onClick={() => revoke.mutate(i.id)}>
                  <X />
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
