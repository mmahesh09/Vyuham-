/**
 * Public address of the site, for absolute links (sitemap, RSS, canonical URLs, JSON-LD).
 * NEXT_PUBLIC_SITE_URL when set; otherwise Vercel's production domain (set on every Vercel build, previews
 * included, so their canonical links point at the live site); localhost only in local development.
 * Without this, a missing env var made every canonical, sitemap and robots URL say localhost.
 */
export const SITE_URL = (
  process.env.NEXT_PUBLIC_SITE_URL ??
  (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "http://localhost:3000")
).replace(/\/$/, "");
export const SITE_NAME = "Vyuham";

/**
 * Whether people can join the waitlist (/waitlist, its links, the sitemap and llms.txt). Off until the backend that saves
 * sign-ups is deployed: set NEXT_PUBLIC_WAITLIST=open and build again. Always on under `next dev`.
 */
export const WAITLIST_OPEN = process.env.NEXT_PUBLIC_WAITLIST === "open" || process.env.NODE_ENV === "development";

/**
 * Open Graph tags for one page. A page that sets its own `openGraph` replaces the layout's, picture included, so every
 * page goes through here to keep the shared picture (src/app/opengraph-image.tsx).
 */
export const openGraph = (url: string, title: string, description: string) => ({
  type: "website" as const,
  url,
  title,
  description,
  siteName: SITE_NAME,
  images: [{ url: "/opengraph-image", width: 1200, height: 630 }],
});

/** The blog feed, for `alternates.types`. A page that sets its own `alternates` replaces the layout's, so spread this in. */
export const RSS_ALTERNATE = { "application/rss+xml": [{ url: "/blog/rss.xml", title: `${SITE_NAME} blog` }] };

/**
 * Where vulnerability reports go (/.well-known/security.txt). Set NEXT_PUBLIC_SECURITY_EMAIL to a mailbox on the
 * site's own domain, e.g. security@vyuham.com; until then security.txt points only at the support contact form.
 */
export const SECURITY_EMAIL = process.env.NEXT_PUBLIC_SECURITY_EMAIL?.trim() || null;

/** The company page on LinkedIn (footer, Organization JSON-LD). */
export const LINKEDIN_URL = "https://www.linkedin.com/company/vyuhamai/";
