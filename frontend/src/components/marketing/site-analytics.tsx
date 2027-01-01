"use client";

import { Analytics } from "@vercel/analytics/next";
import Script from "next/script";
import { useSyncExternalStore } from "react";

import { allows, getConsent, onConsentChange } from "@/lib/consent";

/** True once the visitor has accepted analytics; always false on the server. */
const useAnalyticsAllowed = () => useSyncExternalStore(onConsentChange, () => getConsent()?.analytics === true, () => false);

/** Vercel Web Analytics, on every page. Each event checks the choice again, so withdrawing it stops a page already open. */
export function VercelAnalytics() {
  return useAnalyticsAllowed() ? <Analytics beforeSend={(event) => (allows("analytics") ? event : null)} /> : null;
}

declare global {
  interface Window {
    vyuhamUmami?: (type: string, payload: unknown) => unknown;
  }
}

/** Umami, on public pages only: it records page addresses, and share, invite and password-reset links carry secret tokens. */
export function UmamiAnalytics() {
  if (!useAnalyticsAllowed()) return null;
  window.vyuhamUmami = (_type, payload) => (allows("analytics") ? payload : null);
  return <Script src="https://cloud.umami.is/script.js" data-website-id="302e3d69-6660-4fe6-9240-42d9a692e9b3" data-before-send="vyuhamUmami" />;
}
