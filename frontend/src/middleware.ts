/**
 * Security headers on every page, set with Nosecone (https://docs.arcjet.com/nosecone).
 *
 * The Content-Security-Policy is deliberately small and enforced: it stops the app being framed by other
 * sites (clickjacking), injected <base> tags, plugins, and forms posting elsewhere. It has no script-src:
 * a nonce-based script policy needs every page rendered per request, and the marketing pages are static.
 * Add script-src (with `nonce()` from @nosecone/next) when that trade-off is worth it.
 *
 * Cross-Origin-Embedder-Policy is off: "require-corp" would block images and fonts from other origins.
 * Referrer-Policy is no-referrer, so share links (/s/<token>) and invite links never leak to other sites.
 */
import { createMiddleware, defaults, type Options } from "@nosecone/next";
import type { NextRequest } from "next/server";

const options: Options = {
  ...defaults,
  contentSecurityPolicy: {
    directives: {
      frameAncestors: ["'self'"],
      baseUri: ["'self'"],
      objectSrc: ["'none'"],
      formAction: ["'self'"],
    },
  },
  crossOriginEmbedderPolicy: false,
  // OAuth sign-in redirects rather than using a popup, but keep popups working for any provider that does.
  crossOriginOpenerPolicy: { policy: "same-origin-allow-popups" },
  crossOriginResourcePolicy: { policy: "same-site" },
};
const standard = createMiddleware(options);
// Stopping a running cell needs memory shared with the notebook's Python, which browsers allow only on an isolated page.
// "credentialless" still loads other sites' images, without cookies. Browsers without it (Safari) restart Python instead.
const notebook = createMiddleware({
  ...options,
  crossOriginEmbedderPolicy: { policy: "credentialless" },
  crossOriginOpenerPolicy: { policy: "same-origin" },
});

export const middleware = (request: NextRequest) => (request.nextUrl.pathname.startsWith("/ml-studio/notebooks/") ? notebook() : standard());

export const config = {
  // Pages only: static assets, the API proxy and the PostHog proxy (/relay) don't need these headers, and the notebook
  // runtime's frames (/ml-runtime) have their own, stricter ones in next.config.ts.
  matcher: ["/((?!api/|relay/|ml-runtime/|_next/static|_next/image|favicon.ico|icon.svg).*)"],
};
