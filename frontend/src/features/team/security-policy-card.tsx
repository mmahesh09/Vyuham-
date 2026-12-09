"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ShieldCheck } from "lucide-react";

import { Switch } from "@/components/ui/switch";
import { authKeys } from "@/features/auth/hooks";
import { api } from "@/lib/api/client";

/** The parts of backend/app/routers/organizations.py OrganizationOut this card reads. */
type Org = { id: string; my_role: string; require_admin_mfa: boolean };

const orgKey = ["organization", "current"] as const;

/**
 * Organization-wide: owners and admins must sign in with an authenticator app. The API enforces it; this only
 * switches it. Shown to owners and admins, who are the only ones allowed to change it.
 */
export function SecurityPolicyCard() {
  const qc = useQueryClient();
  const org = useQuery({ queryKey: orgKey, queryFn: () => api<Org>("/organizations/current") });
  const save = useMutation({
    mutationFn: (on: boolean) => api<Org>("/organizations/current", { method: "PATCH", body: JSON.stringify({ require_admin_mfa: on }) }),
    onSuccess: (data) => {
      qc.setQueryData(orgKey, data);
      void qc.invalidateQueries({ queryKey: authKeys.me });
    },
  });
  if (!org.data || !["owner", "admin"].includes(org.data.my_role)) return null;
  const on = save.isPending ? Boolean(save.variables) : org.data.require_admin_mfa;

  return (
    <div className="mb-4 flex flex-col gap-2 rounded-lg border border-line bg-surface px-4 py-3">
      <div className="flex items-center gap-3">
        <ShieldCheck className="size-4 shrink-0 text-highlight" aria-hidden />
        <label htmlFor="require-admin-mfa" className="flex-1 text-sm font-medium">
          Require two-factor sign-in for owners and admins
        </label>
        <Switch id="require-admin-mfa" size="sm" checked={on} disabled={save.isPending} onCheckedChange={(v) => save.mutate(Boolean(v))} />
      </div>
      <p className="text-[13px] text-muted">
        Owners and admins without an authenticator app can&apos;t open any workspace until they turn one on in their profile. Turn it on for your own account first.
      </p>
      {save.error && <p role="alert" className="text-[13px] text-accent">{save.error.message}</p>}
    </div>
  );
}
