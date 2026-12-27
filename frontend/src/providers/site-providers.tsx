"use client";

import { usePathname } from "next/navigation";
import { ThemeProvider, useTheme } from "next-themes";
import { useEffect } from "react";

/** Marketing pages built as a dark app screen. */
const DARK_ONLY = ["/try", "/support-center"];

/** Keeps the phone's status bar the colour of the page (--bg in globals.css). */
function ThemeColor() {
  const pathname = usePathname();
  const { forcedTheme, resolvedTheme } = useTheme();
  const light = (forcedTheme ?? resolvedTheme) === "light";
  useEffect(() => {
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", light ? "#f5f5f3" : "#0a0a0b");
  }, [light, pathname]);
  return null;
}

/** Marketing, auth and public pages. Dark, except where `switchable`: there the visitor can pick the off-white theme. */
export function SiteProviders({ children, switchable = false }: { children: React.ReactNode; switchable?: boolean }) {
  const pathname = usePathname() ?? "/";
  const dark = !switchable || DARK_ONLY.some((p) => pathname.startsWith(p));
  return (
    <ThemeProvider attribute="class" defaultTheme="dark" enableSystem={false} storageKey="vyuham-site-theme" forcedTheme={dark ? "dark" : undefined} disableTransitionOnChange>
      <ThemeColor />
      {children}
    </ThemeProvider>
  );
}
