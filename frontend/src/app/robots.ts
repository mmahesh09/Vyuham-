import type { MetadataRoute } from "next";

import { SITE_URL } from "@/lib/site";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      // The signed-in app and the API are private. Password pages use a noindex meta tag instead, so crawlers can read it.
      // Rules match by prefix, so the app's support portal is "/support/" (with the slash): "/support" would
      // also hide the public /support-center.
      disallow: [
        "/api/", "/home", "/dashboards", "/data", "/templates", "/alerts", "/lab", "/metrics", "/profile",
        "/reports", "/sql", "/team", "/support/", "/s/", "/print/", "/invite/", "/internal/",
        "/pipelines", "/jobs", "/dynamic-tables", "/governance", "/usage", "/ask", "/ai-activity",
        "/hub", "/ml-studio", "/connections", "/lineage", "/billing", "/settings", "/whats-new", "/start", "/onboarding",
      ],
    },
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
