/**
 * Runs in the browser before the app starts. Product analytics start only if this visitor accepted them
 * (src/lib/analytics.ts). Error tracking (Sentry SDK -> self-hosted GlitchTip) starts when NEXT_PUBLIC_SENTRY_DSN
 * is set; otherwise nothing is loaded.
 */
import { startAnalytics } from "@/lib/analytics";
import { loadSentry } from "@/lib/report-error";

startAnalytics();
void loadSentry();

/** Lets Sentry name client-side navigations; a no-op until (and unless) the SDK has loaded. */
export function onRouterTransitionStart(href: string, navigationType: string) {
  void loadSentry().then((S) => S?.captureRouterTransitionStart(href, navigationType));
}
