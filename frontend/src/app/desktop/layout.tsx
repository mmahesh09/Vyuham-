import type { Metadata } from "next";

import { Logo } from "@/components/layout/logo";

// The desktop app's sign-in handoff pages: never in search results.
export const metadata: Metadata = { robots: { index: false, follow: false } };

/** A quiet centred card for the desktop sign-in steps (/desktop/start, /handoff, /finish). */
export default function DesktopLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-8 px-4 py-10">
      <Logo />
      <div className="flex w-full max-w-[400px] flex-col items-center gap-4 rounded-2xl border border-line bg-surface p-8 text-center">
        {children}
      </div>
    </main>
  );
}
