import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";

import type { NextConfig } from "next";

const BACKEND_URL = process.env.BACKEND_URL ?? "http://127.0.0.1:8000";

// Without BACKEND_URL, a production build sends every /api/* call to its own localhost and each one fails.
// A warning, not a build error, so the public site can still ship before the API is deployed.
if (process.env.VERCEL_ENV === "production" && !process.env.BACKEND_URL) {
  console.warn(
    "\n⚠ BACKEND_URL is not set for this production build: sign-in works, but every /api/* request will fail.\n" +
      "  Set it in the Vercel project's Production environment variables (DEPLOY.md, step 3) and redeploy.\n",
  );
}

// PostHog reverse proxy: the browser sends analytics to /relay on our own domain (src/instrumentation-client.ts),
// so ad blockers that block *.posthog.com don't drop events. The path avoids words blockers match
// ("analytics", "posthog", "ingest").
const POSTHOG_HOST = (process.env.NEXT_PUBLIC_POSTHOG_HOST || "https://us.i.posthog.com").replace(/\/$/, "");
const POSTHOG_ASSETS = POSTHOG_HOST.replace("://us.i.", "://us-assets.i.").replace("://eu.i.", "://eu-assets.i.");

/**
 * ML Studio's frames (public/ml-runtime). `sandbox` without allow-same-origin gives them no origin, so a notebook's code has
 * no cookies or storage and can't read the page, even when the file is opened directly. The kernel may reach only the
 * Python package hosts. Results (HTML, Plotly) may reach nothing, and only the frame's own script, by its hash, and Plotly run.
 */
const outputScript = /<script>([\s\S]*?)<\/script>/.exec(readFileSync(path.join(process.cwd(), "public/ml-runtime/output.html"), "utf8"))![1].replace(/\r\n/g, "\n");
const PYODIDE = "https://cdn.jsdelivr.net/pyodide/";
const KERNEL_CSP =
  `sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob: ${PYODIDE}; worker-src blob:; ` +
  `connect-src ${PYODIDE} https://pypi.org/ https://files.pythonhosted.org/; frame-ancestors 'self'`;
const OUTPUT_CSP =
  `sandbox allow-scripts; default-src 'none'; script-src 'sha256-${createHash("sha256").update(outputScript).digest("base64")}' ` +
  "https://cdn.jsdelivr.net/npm/plotly.js-dist-min@4.4.0/plotly.min.js; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; frame-ancestors 'self'";
const isolatedFrame = (csp: string) => [
  { key: "Content-Security-Policy", value: csp },
  { key: "Cross-Origin-Embedder-Policy", value: "require-corp" },
  { key: "Cross-Origin-Resource-Policy", value: "cross-origin" },
  { key: "X-Content-Type-Options", value: "nosniff" },
];

const nextConfig: NextConfig = {
  // PostHog calls end in a slash (/e/, /flags/); a trailing-slash redirect would break them behind /relay.
  skipTrailingSlashRedirect: true,
  // Forme (PDF reports, src/app/internal/pdf) loads a WebAssembly engine at runtime; let Node require it
  // instead of bundling it.
  serverExternalPackages: ["@formepdf/core", "@formepdf/react"],
  // AVIF first (smaller than WebP for diagrams and screenshots), WebP for browsers without it.
  images: { formats: ["image/avif", "image/webp"] },
  // The browser only talks to Next.js. /api/auth/* is Better Auth (src/app/api/auth);
  // every other /api/* path falls through to FastAPI, so the session cookie stays
  // first-party and no CORS setup is needed. `fallback` runs after app routes, including
  // the dynamic /api/auth/[...all] route.
  //
  // /decks is the open-slide deck app (my-deck/, built into public/decks). Its files are served
  // as-is; any other /decks path is one of its client-side routes, so it gets its index.html.
  // Old blog addresses lead to the page that replaced them.
  async redirects() {
    return [
      { source: "/blog/tag/:tag*", destination: "/blog", permanent: false },
      { source: "/blog/how-vyuham-works", destination: "/blog/what-is-vyuham", permanent: true },
      { source: "/blog/kaveri-vs-other-data-engineering-platforms", destination: "/blog/vyuham-vs-databricks-snowflake-dbt", permanent: true },
      // Areas no longer offered as products (2026-12-21) lead to the platform page. Temporary, so they can return.
      { source: "/product/:area(ai-ml|automation|operations|governance)", destination: "/platform", permanent: false },
      { source: "/cookies", destination: "/cookie-policy", permanent: true },
      // RFC 9116 puts security.txt under /.well-known; some scanners still ask at the root.
      { source: "/security.txt", destination: "/.well-known/security.txt", permanent: true },
    ];
  },
  // Turn off browser features the site never uses, so no script (ours or a third party's) can ask for them.
  // Not listed, so still allowed: the clipboard (copy buttons) and passkeys (WebAuthn sign-in).
  // The other security headers come from src/middleware.ts (Nosecone); Nosecone doesn't set this one.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          {
            key: "Permissions-Policy",
            value: [
              "camera=()", "microphone=()", "geolocation=()", "payment=()", "usb=()", "serial=()", "bluetooth=()",
              "hid=()", "midi=()", "magnetometer=()", "gyroscope=()", "accelerometer=()", "browsing-topics=()",
            ].join(", "),
          },
        ],
      },
      { source: "/ml-runtime/kernel.html", headers: isolatedFrame(KERNEL_CSP) },
      { source: "/ml-runtime/output.html", headers: isolatedFrame(OUTPUT_CSP) },
    ];
  },
  async rewrites() {
    return {
      beforeFiles: [{ source: "/decks", destination: "/decks/index.html" }],
      afterFiles: [
        { source: "/relay/static/:path*", destination: `${POSTHOG_ASSETS}/static/:path*` },
        { source: "/relay/array/:path*", destination: `${POSTHOG_ASSETS}/array/:path*` },
        { source: "/relay/:path*", destination: `${POSTHOG_HOST}/:path*` },
      ],
      fallback: [
        { source: "/api/:path*", destination: `${BACKEND_URL}/:path*` },
        { source: "/decks/:path*", destination: "/decks/index.html" },
      ],
    };
  },
};

export default nextConfig;
