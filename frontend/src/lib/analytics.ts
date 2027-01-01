/**
 * PostHog, loaded only after the visitor accepts analytics cookies (src/lib/consent.ts). Import this instead of
 * "posthog-js": every call is dropped without consent, and the 130 KB script is then never downloaded.
 */
import { allows, onConsentChange } from "@/lib/consent";

type PostHog = typeof import("posthog-js").default;

const token = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN?.trim();
const isDev = process.env.NODE_ENV === "development";

/** Page addresses hold dashboard filters, which can be values from someone's data, so query strings stay here. */
function withoutQueries(value: unknown): unknown {
  if (typeof value === "string") return /^https?:/.test(value) ? value.split("?")[0] : value;
  if (Array.isArray(value)) return value.map(withoutQueries);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, v]) => [key.split("?")[0], withoutQueries(v)]));
  return value;
}

function init(posthog: PostHog) {
  posthog.init(token!, {
    // The /cookie-policy and /privacy pages promise all of this: nothing kept in the browser, no session recordings, and
    // no text from the page in click events.
    disable_persistence: true,
    disable_session_recording: true,
    capture_heatmaps: false,
    mask_all_text: true,
    mask_all_element_attributes: true,
    advanced_disable_feature_flags: true, // none are used, and the request for them carries the full address
    disable_surveys: true, // none are run, and the script for them is 50 KB on every page
    // Consent is checked for each event, so withdrawing it stops this tab and every other open one.
    before_send: (event) =>
      event && allows("analytics")
        ? {
            ...event,
            properties: withoutQueries(event.properties) as typeof event.properties,
            $set: withoutQueries(event.$set) as typeof event.$set,
            $set_once: withoutQueries(event.$set_once) as typeof event.$set_once,
          }
        : null,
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
  if (userId) posthog.identify(userId);
  return posthog;
}

let loading: Promise<PostHog | null> | null = null;
let userId: string | null = null;

function load(): Promise<PostHog | null> {
  if (!token || !allows("analytics")) return Promise.resolve(null);
  loading ??= import("posthog-js").then((m) => init(m.default)).catch(() => null); // blocked or offline: the page goes on
  return loading;
}

/** Called once per page load (instrumentation-client.ts). */
export function startAnalytics() {
  void load();
  onConsentChange(() => void load());
}

const posthog = {
  capture: (event: string, properties?: Record<string, unknown>) => void load().then((p) => p?.capture(event, properties)),
  captureException: (error: unknown) => void load().then((p) => p?.captureException(error)),
  /** Remembered, so a person who accepts later is still attributed. */
  identify(id: string) {
    if (userId === id) return;
    userId = id;
    void loading?.then((p) => p?.identify(id));
  },
  reset() {
    userId = null;
    void loading?.then((p) => p?.reset());
  },
};
export default posthog;
