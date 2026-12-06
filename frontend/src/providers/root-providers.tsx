"use client";

import { QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";

import { makeQueryClient } from "@/lib/query-client";

/**
 * Providers for every page: server state only. The theme is per tree, because the marketing site
 * and the app default differently: `SiteProviders` (dark, smooth scroll) and `AppTheme` (light).
 * next-themes ignores a nested provider, so each tree mounts exactly one.
 */
export function RootProviders({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(makeQueryClient);
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}
