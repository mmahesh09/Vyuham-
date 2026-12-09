/**
 * Runs in the browser before the app starts. Error tracking (Sentry SDK -> self-hosted GlitchTip)
 * starts here when NEXT_PUBLIC_SENTRY_DSN is set; otherwise nothing is loaded.
 */
import { loadSentry } from "@/lib/report-error";
import posthog from "posthog-js";

const posthogToken = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN?.trim();

if (posthogToken) {
  posthog.init(posthogToken, {
    api_host: process.env.NEXT_PUBLIC_POSTHOG_HOST,
    defaults: "2026-08-30",
    capture_exceptions: true,
    // The browser calls the backend same-origin via the /api rewrite, so tag requests to this host with the
    // X-POSTHOG-DISTINCT-ID / X-POSTHOG-SESSION-ID headers; the backend's PosthogASGIMiddleware picks them up.
    tracing_headers: [window.location.hostname],
    debug: process.env.NODE_ENV === "development",
  });
} else if (process.env.NODE_ENV === "development") {
  console.error(
    "NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN variable required by PostHog is missing or un-configured, this causes events to be silently missed. This error stops appearing once NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN is configured",
  );
}

void loadSentry();

/** Lets Sentry name client-side navigations; a no-op until (and unless) the SDK has loaded. */
export function onRouterTransitionStart(href: string, navigationType: string) {
  void loadSentry().then((S) => S?.captureRouterTransitionStart(href, navigationType));
}
