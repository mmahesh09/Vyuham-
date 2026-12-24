"use client";

import { usePathname } from "next/navigation";
import { ThemeProvider } from "next-themes";

/** Marketing pages built as a dark app screen. */
const DARK_ONLY = ["/try", "/support-center"];

/** Marketing, auth and public pages. Dark, except where `switchable`: there the visitor can pick the off-white theme. */
export function SiteProviders({ children, switchable = false }: { children: React.ReactNode; switchable?: boolean }) {
  const pathname = usePathname() ?? "/";
  const dark = !switchable || DARK_ONLY.some((p) => pathname.startsWith(p));
  return (
    <ThemeProvider attribute="class" defaultTheme="dark" enableSystem={false} storageKey="vyuham-site-theme" forcedTheme={dark ? "dark" : undefined} disableTransitionOnChange>
      {children}
    </ThemeProvider>
  );
}
