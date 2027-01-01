"use client";

import { useEffect } from "react";

import "./globals.css";

import { ErrorScreen } from "@/features/support/error-screen";
import posthog from "@/lib/analytics";

/** The root layout itself failed: render a whole document with the same error screen. */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    posthog.captureException(error);
  }, [error]);

  return (
    <html lang="en" className="dark">
      <body>
        <ErrorScreen error={error} reset={reset} fullPage />
      </body>
    </html>
  );
}
