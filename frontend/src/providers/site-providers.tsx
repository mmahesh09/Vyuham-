"use client";

import { ThemeProvider } from "next-themes";

/** Marketing, auth and public pages: always dark. Scrolling is the browser's own. */
export function SiteProviders({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider attribute="class" forcedTheme="dark" disableTransitionOnChange>
      {children}
    </ThemeProvider>
  );
}
