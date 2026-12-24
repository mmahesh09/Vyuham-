"use client";

import { ThemeProvider } from "next-themes";

/** The signed-in app: dark unless the person picks light in the account menu. Remembered on this device, apart from the site's choice. */
export function AppTheme({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider attribute="class" defaultTheme="dark" enableSystem={false} disableTransitionOnChange storageKey="vyuham-app-mode">
      {children}
    </ThemeProvider>
  );
}
