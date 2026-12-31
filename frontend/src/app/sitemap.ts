import type { MetadataRoute } from "next";

import { INTEGRATIONS } from "@/components/marketing/integrations";
import { AREAS } from "@/content/platform";
import { SOLUTIONS, solutionHref } from "@/content/solutions";
import { getAllPosts } from "@/lib/blog";
import { getAllDocs } from "@/lib/docs";
import { SITE_URL } from "@/lib/site";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const lastModified = new Date();
  const posts = (await getAllPosts()).filter((p) => !p.draft);
  const docs = await getAllDocs();
  return [
    { url: `${SITE_URL}/`, lastModified, changeFrequency: "weekly", priority: 1 },
    { url: `${SITE_URL}/blog`, lastModified, changeFrequency: "weekly", priority: 0.7 },
    ...posts.map((p) => ({
      url: `${SITE_URL}/blog/${p.slug}`,
      lastModified: new Date(p.updated ?? p.date),
      changeFrequency: "monthly" as const,
      priority: 0.6,
    })),
    { url: `${SITE_URL}/docs`, lastModified, changeFrequency: "weekly", priority: 0.7 },
    ...docs.map((d) => ({
      url: `${SITE_URL}/docs/${d.slug}`,
      lastModified: new Date(d.updated),
      changeFrequency: "monthly" as const,
      priority: 0.6,
    })),
    { url: `${SITE_URL}/glossary`, lastModified, changeFrequency: "monthly", priority: 0.7 },
    { url: `${SITE_URL}/try`, lastModified, changeFrequency: "monthly", priority: 0.8 },
    { url: `${SITE_URL}/platform`, lastModified, changeFrequency: "monthly", priority: 0.9 },
    ...AREAS.map((a) => ({ url: `${SITE_URL}${a.href}`, lastModified, changeFrequency: "monthly" as const, priority: 0.9 })),
    { url: `${SITE_URL}/solutions`, lastModified, changeFrequency: "monthly", priority: 0.8 },
    ...SOLUTIONS.map((s) => ({ url: `${SITE_URL}${solutionHref(s)}`, lastModified, changeFrequency: "monthly" as const, priority: 0.8 })),
    { url: `${SITE_URL}/developers`, lastModified, changeFrequency: "monthly", priority: 0.8 },
    { url: `${SITE_URL}/changelog`, lastModified, changeFrequency: "monthly", priority: 0.5 },
    { url: `${SITE_URL}/downloads`, lastModified, changeFrequency: "monthly", priority: 0.7 },
    { url: `${SITE_URL}/integrations`, lastModified, changeFrequency: "monthly", priority: 0.8 },
    ...INTEGRATIONS.map((i) => ({
      url: `${SITE_URL}/integrations/${i.slug}`,
      lastModified,
      changeFrequency: "monthly" as const,
      priority: 0.7,
    })),
    { url: `${SITE_URL}/plugin-store`, lastModified, changeFrequency: "monthly", priority: 0.7 },
    { url: `${SITE_URL}/pricing`, lastModified, changeFrequency: "monthly", priority: 0.8 },
    { url: `${SITE_URL}/about`, lastModified, changeFrequency: "monthly", priority: 0.5 },
    { url: `${SITE_URL}/support-center`, lastModified, changeFrequency: "weekly", priority: 0.6 },
    { url: `${SITE_URL}/help`, lastModified, changeFrequency: "weekly", priority: 0.6 },
    { url: `${SITE_URL}/status`, lastModified, changeFrequency: "daily", priority: 0.4 },
    { url: `${SITE_URL}/signup`, lastModified, changeFrequency: "monthly", priority: 0.6 },
    { url: `${SITE_URL}/login`, lastModified, changeFrequency: "yearly", priority: 0.3 },
    { url: `${SITE_URL}/privacy`, lastModified, changeFrequency: "yearly", priority: 0.3 },
    { url: `${SITE_URL}/cookies`, lastModified, changeFrequency: "yearly", priority: 0.3 },
    { url: `${SITE_URL}/terms`, lastModified, changeFrequency: "yearly", priority: 0.3 },
  ];
}
