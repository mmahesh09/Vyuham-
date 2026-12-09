"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { formatDistanceToNow } from "date-fns";
import { Laptop, ShieldCheck, Smartphone } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";

import { describeDevice } from "./device";

type DeviceSession = { id: string; token: string; userAgent?: string | null; ipAddress?: string | null; updatedAt: Date | string; createdAt: Date | string };

/** Better Auth stores IPv6 addresses masked to /64; an all-zero one (local dev) tells the reader nothing. */
const shownIp = (ip: string | null | undefined) => (ip && !/^[0:.]+$/.test(ip) ? ip : null);

/** Enough to spot a stranger; the rest are behind "Show all". */
const VISIBLE = 5;

const sessionKeys = { all: ["auth", "sessions"] as const };

async function unwrap<T>(call: Promise<{ data: T | null; error: { message?: string } | null }>): Promise<T> {
  const { data, error } = await call;
  if (error) throw new Error(error.message || "Something went wrong.");
  return data as T;
}

/** Every device signed in to this account, with a way to sign any of them out (it stops working at once, API included). */
export function SessionsCard() {
  const qc = useQueryClient();
  const [showAll, setShowAll] = useState(false);
  const current = authClient.useSession();
  const sessions = useQuery({
    queryKey: sessionKeys.all,
    queryFn: () => unwrap<DeviceSession[]>(authClient.listSessions()),
  });
  const refresh = () => qc.invalidateQueries({ queryKey: sessionKeys.all });
  const revoke = useMutation({ mutationFn: (token: string) => unwrap(authClient.revokeSession({ token })), onSettled: refresh });
  const revokeOthers = useMutation({ mutationFn: () => unwrap(authClient.revokeOtherSessions()), onSettled: refresh });
  // This device included: every session row is deleted, so the next request lands on the login page.
  const revokeAll = useMutation({
    mutationFn: () => unwrap(authClient.revokeSessions()),
    onSuccess: () => window.location.assign("/login"),
  });

  const currentId = current.data?.session.id;
  const list = [...(sessions.data ?? [])].sort((a, b) => (a.id === currentId ? -1 : b.id === currentId ? 1 : +new Date(b.updatedAt) - +new Date(a.updatedAt)));
  const error = sessions.error ?? revoke.error ?? revokeOthers.error ?? revokeAll.error;

  return (
    <div className="flex flex-col gap-3 border-t border-line pt-5">
      <h3 className="flex items-center gap-2 text-sm font-semibold">
        <ShieldCheck className="size-4 text-highlight" aria-hidden /> Signed-in devices
      </h3>
      <p className="text-[13px] text-muted">Don&apos;t recognise one? Sign it out, then change your password.</p>
      {sessions.isPending ? (
        <p className="text-[13px] text-faint">Loading…</p>
      ) : (
        <ul className="flex flex-col divide-y divide-line rounded-md border border-line">
          {(showAll ? list : list.slice(0, VISIBLE)).map((s) => {
            const device = describeDevice(s.userAgent);
            const Icon = device.mobile ? Smartphone : Laptop;
            const isCurrent = s.id === currentId;
            return (
              <li key={s.id} className="flex items-center gap-3 px-3 py-2.5">
                <Icon className="size-4 shrink-0 text-muted" aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-medium">
                    {device.label}
                    {isCurrent && <span className="ml-2 rounded bg-highlight/10 px-1.5 py-0.5 text-[11px] font-medium text-highlight">This device</span>}
                  </p>
                  <p className="truncate text-xs text-faint">
                    {[shownIp(s.ipAddress), `active ${formatDistanceToNow(new Date(s.updatedAt), { addSuffix: true })}`].filter(Boolean).join(" · ")}
                  </p>
                </div>
                {!isCurrent && (
                  <Button size="sm" variant="ghost" disabled={revoke.isPending && revoke.variables === s.token} onClick={() => revoke.mutate(s.token)}>
                    Sign out
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-3">
        {list.length > VISIBLE && (
          <Button variant="ghost" onClick={() => setShowAll(!showAll)}>
            {showAll ? "Show fewer" : `Show all ${list.length}`}
          </Button>
        )}
        {list.length > 1 && (
          <Button variant="outline" className="self-start" disabled={revokeOthers.isPending} onClick={() => revokeOthers.mutate()}>
            {revokeOthers.isPending ? "Signing out…" : "Sign out all other devices"}
          </Button>
        )}
        <Button variant="ghost" className="self-start" disabled={revokeAll.isPending} onClick={() => revokeAll.mutate()}>
          {revokeAll.isPending ? "Signing out…" : "Sign out everywhere, including here"}
        </Button>
        {error && <p role="alert" className="text-[13px] text-accent">{error.message}</p>}
      </div>
    </div>
  );
}
