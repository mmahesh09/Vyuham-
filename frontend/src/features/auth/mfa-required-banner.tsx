"use client";

import { ShieldAlert } from "lucide-react";
import Link from "next/link";

import { useMe } from "@/features/auth/hooks";

/**
 * The organization requires two-factor sign-in for owners and admins, and this person hasn't turned it on.
 * The API refuses their workspace requests (403 mfa_required) until they do, so this can't be hidden.
 */
export function MfaRequiredBanner() {
  const { data: me } = useMe();
  if (!me?.mfa_setup_required) return null;
  return (
    <div role="alert" className="mx-auto mb-6 flex w-full max-w-[1680px] flex-wrap items-center gap-3 rounded-lg border border-accent/40 bg-surface px-4 py-2.5 text-sm text-muted">
      <ShieldAlert className="size-4 shrink-0 text-accent" aria-hidden />
      <span className="flex-1">
        Your organization requires two-factor sign-in for owners and admins. Turn on an authenticator app to keep using this workspace.
      </span>
      <Link href="/profile#account" className="font-medium text-highlight underline-offset-4 hover:underline">
        Turn it on
      </Link>
    </div>
  );
}
