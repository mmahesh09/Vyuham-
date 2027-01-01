/**
 * Runs in the browser before the app starts. Error tracking (Sentry SDK -> self-hosted GlitchTip)
 * starts here when NEXT_PUBLIC_SENTRY_DSN is set; otherwise nothing is loaded.
 */
import { loadSentry } from "@/lib/report-error";
import posthog from "posthog-js";

const posthogToken = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN?.trim();
const isDev = process.env.NODE_ENV === "development";

/** Page addresses hold dashboard filters, which can be values from someone's data, so query strings stay here. */
function withoutQueries(value: unknown): unknown {
  if (typeof value === "string") return /^https?:/.test(value) ? value.split("?")[0] : value;
  if (Array.isArray(value)) return value.map(withoutQueries);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, v]) => [key.split("?")[0], withoutQueries(v)]));
  return value;
}

if (posthogToken) {
  posthog.init(posthogToken, {
    // The /cookies and /privacy pages promise all of this: nothing kept in the browser (and anything an earlier version
    // kept is deleted), no session recordings, and no text from the page in click events.
    disable_persistence: true,
    disable_session_recording: true,
    capture_heatmaps: false,
    mask_all_text: true,
    mask_all_element_attributes: true,
    advanced_disable_feature_flags: true, // none are used, and the request for them carries the full address
    disable_surveys: true, // none are run, and the script for them is 50 KB on every page
    before_send: (event) =>
      event && {
        ...event,
        properties: withoutQueries(event.properties) as typeof event.properties,
        $set: withoutQueries(event.$set) as typeof event.$set,
        $set_once: withoutQueries(event.$set_once) as typeof event.$set_once,
      },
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
