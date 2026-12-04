"use client";

import { ThemeProvider } from "next-themes";

/** The signed-in app: always dark (the website's warm palette, `:root.dark:has(.app-shell)` in globals.css). */
export function AppTheme({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider attribute="class" forcedTheme="dark" disableTransitionOnChange storageKey="vyuham-app-theme">
      {children}
    </ThemeProvider>
  );
}
