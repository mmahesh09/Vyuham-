"use client";

import { useQueryClient } from "@tanstack/react-query";
import { NuqsAdapter } from "nuqs/adapters/next/app";
import { useEffect, useRef, useState } from "react";
import posthog from "@/lib/analytics";

import { authKeys } from "@/features/auth/hooks";
import { PlanLimitDialog } from "@/features/billing/plan-limit-dialog";
import { CommandMenu } from "@/features/command/command-menu";
import { GuidedTour } from "@/features/tour/guided-tour";
import type { User } from "@/lib/api/client";

/** Providers for the signed-in app: the signed-in user, URL state (filters) and the command menu. */
export function AppProviders({ user, children }: { user: User; children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const identifiedUserId = useRef<string | null>(null);
  // Seed the cache once with the user the server already loaded, so useMe() never refetches on mount.
  useState(() => queryClient.setQueryData(authKeys.me, user));

  // The server only renders this boundary after Better Auth and the backend have confirmed a stable user id.
  // This also restores identity after a page refresh, so browser events and captured exceptions stay attributed.
  useEffect(() => {
    if (!process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN?.trim() || identifiedUserId.current === user.id) return;

    if (identifiedUserId.current && identifiedUserId.current !== user.id) posthog.reset();

    // The privacy policy promises PostHog gets this id and no name or email.
    posthog.identify(user.id);
    identifiedUserId.current = user.id;
  }, [user]);

  return (
    <NuqsAdapter>
      {children}
      <CommandMenu />
      <GuidedTour />
      <PlanLimitDialog />
    </NuqsAdapter>
  );
}
