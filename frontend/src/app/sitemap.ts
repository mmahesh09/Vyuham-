import type { MetadataRoute } from "next";

import { INTEGRATIONS } from "@/components/marketing/integrations";
import { AI_ML, AREAS } from "@/content/platform";
import { RELEASES } from "@/content/releases";
import { SOLUTIONS, solutionHref } from "@/content/solutions";
import { getAllPosts } from "@/lib/blog";
import { getAllDocs } from "@/lib/docs";
import { SITE_URL, WAITLIST_OPEN } from "@/lib/site";

/**
 * Public pages only. `lastModified` is given where a real date exists (posts, guides, releases) and left out elsewhere:
 * search engines stop trusting the dates of a site that says everything changed today. Sign-in pages aren't listed,
 * because they are marked noindex.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const posts = (await getAllPosts()).filter((p) => !p.draft);
  const docs = await getAllDocs();
  const newest = (dates: string[]) => new Date(dates.reduce((a, b) => (a > b ? a : b)));
  return [
    { url: `${SITE_URL}/`, changeFrequency: "weekly", priority: 1 },
    { url: `${SITE_URL}/blog`, lastModified: newest(posts.map((p) => p.updated ?? p.date)), changeFrequency: "weekly", priority: 0.7 },
    ...posts.map((p) => ({
      url: `${SITE_URL}/blog/${p.slug}`,
      lastModified: new Date(p.updated ?? p.date),
      changeFrequency: "monthly" as const,
      priority: 0.6,
    })),
    { url: `${SITE_URL}/docs`, lastModified: newest(docs.map((d) => d.updated)), changeFrequency: "weekly", priority: 0.7 },
    ...docs.map((d) => ({
      url: `${SITE_URL}/docs/${d.slug}`,
      lastModified: new Date(d.updated),
      changeFrequency: "monthly" as const,
      priority: 0.6,
    })),
    { url: `${SITE_URL}/glossary`, changeFrequency: "monthly", priority: 0.7 },
    { url: `${SITE_URL}/try`, changeFrequency: "monthly", priority: 0.8 },
    { url: `${SITE_URL}/platform`, changeFrequency: "monthly", priority: 0.9 },
    ...AREAS.map((a) => ({ url: `${SITE_URL}${a.href}`, changeFrequency: "monthly" as const, priority: 0.9 })),
    ...AI_ML.flatMap((a) => (a.page ? [{ url: `${SITE_URL}${a.page.href}`, changeFrequency: "monthly" as const, priority: 0.6 }] : [])),
    { url: `${SITE_URL}/solutions`, changeFrequency: "monthly", priority: 0.8 },
    ...SOLUTIONS.map((s) => ({ url: `${SITE_URL}${solutionHref(s)}`, changeFrequency: "monthly" as const, priority: 0.8 })),
    { url: `${SITE_URL}/developers`, changeFrequency: "monthly", priority: 0.8 },
    { url: `${SITE_URL}/changelog`, lastModified: new Date(RELEASES[0].date), changeFrequency: "monthly", priority: 0.5 },
    { url: `${SITE_URL}/downloads`, changeFrequency: "monthly", priority: 0.7 },
    { url: `${SITE_URL}/integrations`, changeFrequency: "monthly", priority: 0.8 },
    ...INTEGRATIONS.map((i) => ({
      url: `${SITE_URL}/integrations/${i.slug}`,
      changeFrequency: "monthly" as const,
      priority: 0.7,
    })),
    { url: `${SITE_URL}/plugin-store`, changeFrequency: "monthly", priority: 0.7 },
    { url: `${SITE_URL}/pricing`, changeFrequency: "monthly", priority: 0.8 },
    { url: `${SITE_URL}/about`, changeFrequency: "monthly", priority: 0.5 },
    ...(WAITLIST_OPEN ? [{ url: `${SITE_URL}/waitlist`, changeFrequency: "monthly" as const, priority: 0.7 }] : []),
    { url: `${SITE_URL}/support-center`, changeFrequency: "weekly", priority: 0.6 },
    { url: `${SITE_URL}/help`, changeFrequency: "weekly", priority: 0.6 },
    { url: `${SITE_URL}/status`, changeFrequency: "daily", priority: 0.4 },
    { url: `${SITE_URL}/privacy`, changeFrequency: "yearly", priority: 0.3 },
    { url: `${SITE_URL}/cookie-policy`, changeFrequency: "yearly", priority: 0.3 },
    { url: `${SITE_URL}/terms`, changeFrequency: "yearly", priority: 0.3 },
  ];
}
