/**
 * Runs in the browser before the app starts. Error tracking (Sentry SDK -> self-hosted GlitchTip)
 * starts here when NEXT_PUBLIC_SENTRY_DSN is set; otherwise nothing is loaded.
 */
import { loadSentry } from "@/lib/report-error";
import posthog from "posthog-js";

const posthogToken = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN?.trim();
const isDev = process.env.NODE_ENV === "development";

if (posthogToken) {
  posthog.init(posthogToken, {
    // Same-origin reverse proxy (next.config.ts rewrites /relay to PostHog), so ad blockers don't drop events.
    api_host: "/relay",
    // Links PostHog builds (toolbar, "view in PostHog") still point at the PostHog app, not at /relay.
    ui_host: (process.env.NEXT_PUBLIC_POSTHOG_HOST || "https://us.i.posthog.com").replace(".i.posthog.com", ".posthog.com"),
    defaults: "2026-08-30",
    // `next dev` (unoptimized React, its own error overlay) would pollute the live site's errors and web vitals.
    capture_exceptions: !isDev,
    ...(isDev ? { capture_performance: false } : {}),
    // The browser calls the backend same-origin via the /api rewrite, so tag requests to this host with the
    // X-POSTHOG-DISTINCT-ID / X-POSTHOG-SESSION-ID headers; the backend's PosthogASGIMiddleware picks them up.
    tracing_headers: [window.location.hostname],
    debug: isDev,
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
