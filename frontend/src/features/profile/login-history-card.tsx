"use client";

import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { History, TriangleAlert } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { api } from "@/lib/api/client";

/** Mirrors backend/app/routers/me.py LoginEventOut. */
type LoginEvent = {
  id: string;
  created_at: string;
  device: string;
  ip_address: string | null;
  new_device: boolean;
  suspicious: boolean;
  reasons: string[];
  current: boolean;
};

const VISIBLE = 5;

/** Recent sign-ins to this account, kept after the device signs out. Unusual ones are marked. */
export function LoginHistoryCard() {
  const [showAll, setShowAll] = useState(false);
  const q = useQuery({ queryKey: ["auth", "login-history"], queryFn: () => api<LoginEvent[]>("/me/login-history") });
  const list = q.data ?? [];
  const flagged = list.some((e) => e.suspicious);

  return (
    <div className="flex flex-col gap-3 border-t border-line pt-5">
      <h3 className="flex items-center gap-2 text-sm font-semibold">
        <History className="size-4 text-highlight" aria-hidden /> Recent sign-ins
      </h3>
      <p className="text-[13px] text-muted">
        We email you when a new device signs in.
        {flagged && " A sign-in below came from a new device on a new network. If it wasn't you, change your password and sign out everywhere."}
      </p>
      {q.isPending ? (
        <p className="text-[13px] text-faint">Loading…</p>
      ) : q.error ? (
        <p role="alert" className="text-[13px] text-accent">{q.error.message}</p>
      ) : list.length === 0 ? (
        <p className="text-[13px] text-faint">No sign-ins recorded yet.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-line rounded-md border border-line">
          {(showAll ? list : list.slice(0, VISIBLE)).map((e) => (
            <li key={e.id} className="flex items-center gap-3 px-3 py-2.5">
              {e.suspicious ? <TriangleAlert className="size-4 shrink-0 text-accent" aria-label="Unusual sign-in" /> : <span className="size-4 shrink-0" aria-hidden />}
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-medium">
                  {e.device}
                  {e.current && <span className="ml-2 rounded bg-highlight/10 px-1.5 py-0.5 text-[11px] font-medium text-highlight">This sign-in</span>}
                  {e.new_device && !e.current && <span className="ml-2 text-[11px] font-normal text-faint">first time on this device</span>}
                </p>
                <p className="truncate text-xs text-faint">{[format(new Date(e.created_at), "d MMM yyyy, HH:mm"), e.ip_address].filter(Boolean).join(" · ")}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
      {list.length > VISIBLE && (
        <Button variant="ghost" className="self-start" onClick={() => setShowAll(!showAll)}>
          {showAll ? "Show fewer" : `Show all ${list.length}`}
        </Button>
      )}
    </div>
  );
}
