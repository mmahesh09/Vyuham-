"use client";

import { useEffect } from "react";

import { ErrorScreen } from "@/features/support/error-screen";
import posthog from "posthog-js";

export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    posthog.captureException(error);
  }, [error]);

  return <ErrorScreen error={error} reset={reset} />;
}
