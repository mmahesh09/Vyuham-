import { ArrowLeft, ArrowRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { DeveloperNav } from "@/components/marketing/developer-nav";
import { SiteFooter } from "@/components/marketing/site-footer";
import { SiteHeader } from "@/components/marketing/site-header";
import { PostContents } from "@/features/blog/post-contents";
import { DocsNav } from "@/features/docs/docs-nav";
import { formatDate } from "@/lib/blog";
import { getAllDocs, getDoc } from "@/lib/docs";
import { renderMdx, sectionsOf } from "@/lib/mdx";
import { SITE_NAME, SITE_URL } from "@/lib/site";

type Params = { params: Promise<{ slug: string }> };

// Every doc is built ahead of time; any other slug is a 404.
export const dynamicParams = false;

export async function generateStaticParams() {
  return (await getAllDocs()).map((d) => ({ slug: d.slug }));
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const found = await getDoc((await params).slug);
  if (!found) return {};
  const { doc } = found;
  const url = `/docs/${doc.slug}`;
  const title = doc.seoTitle ?? `${doc.title}: Vyuham docs`;
  return {
    title,
    description: doc.description,
    alternates: { canonical: url },
    openGraph: { type: "article", url, title, description: doc.description, siteName: SITE_NAME, modifiedTime: doc.updated },
    twitter: { card: "summary_large_image", title, description: doc.description },
  };
}

export default async function DocPage({ params }: Params) {
  const found = await getDoc((await params).slug);
  if (!found) notFound();
  const { doc, prev, next } = found;
  const [content, all] = await Promise.all([renderMdx(doc.body), getAllDocs()]);

  const url = `${SITE_URL}/docs/${doc.slug}`;
  const jsonLd = [
    {
      "@context": "https://schema.org",
      "@type": "TechArticle",
      headline: doc.title,
      description: doc.description,
      dateModified: doc.updated,
      author: { "@type": "Organization", name: SITE_NAME, url: SITE_URL },
      publisher: { "@type": "Organization", name: SITE_NAME, url: SITE_URL },
      mainEntityOfPage: url,
    },
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: SITE_NAME, item: SITE_URL },
        { "@type": "ListItem", position: 2, name: "Docs", item: `${SITE_URL}/docs` },
        { "@type": "ListItem", position: 3, name: doc.title, item: url },
      ],
    },
  ];
  const sections = sectionsOf(doc.body);

  return (
    <div className="min-h-screen">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }}
      />
      <SiteHeader />
      <DeveloperNav current={`/docs/${doc.slug}`} />
      <main className="s-container s-grid s-pad-bottom pt-[var(--space-2xl)]">
        <aside className="hidden lg:col-span-3 lg:block">
          <div className="sticky top-24 max-h-[calc(100vh-7rem)] overflow-y-auto pb-8">
            <DocsNav docs={all} current={doc.slug} />
          </div>
        </aside>

        <article className="col-span-12 min-w-0 lg:col-span-9 xl:col-span-6">
          <header className="s-stack-md pb-[var(--space-xl)]">
            <nav aria-label="Breadcrumb" className="s-small">
              <ol className="flex flex-wrap items-center gap-[var(--space-xs)]">
                <li>
                  <Link href="/docs" className="s-link">
                    Docs
                  </Link>
                </li>
                <li aria-hidden>/</li>
                <li>{doc.section}</li>
              </ol>
            </nav>
            <h1 className="s-h1 s-h1--s">{doc.title}</h1>
            <p className="s-lead">{doc.description}</p>
            <p className="s-small">
              Last updated <time dateTime={doc.updated}>{formatDate(doc.updated)}</time>
            </p>
          </header>

          <div className="post-body flex flex-col gap-[var(--space-lg)] border-t border-line pt-[var(--space-xl)]">{content}</div>

          <nav aria-label="Previous and next" className="mt-[var(--space-2xl)] grid gap-3 border-t border-line pt-[var(--space-lg)] sm:grid-cols-2">
            {prev ? (
              <Link href={`/docs/${prev.slug}`} className="group flex flex-col gap-1 rounded-xl border border-line p-4 transition-colors hover:bg-surface">
                <span className="flex items-center gap-1.5 text-[13px] text-faint">
                  <ArrowLeft className="size-3.5" aria-hidden /> Previous
                </span>
                <span className="font-display font-medium text-text">{prev.title}</span>
              </Link>
            ) : (
              <span />
            )}
            {next && (
              <Link href={`/docs/${next.slug}`} className="group flex flex-col items-end gap-1 rounded-xl border border-line p-4 text-right transition-colors hover:bg-surface">
                <span className="flex items-center gap-1.5 text-[13px] text-faint">
                  Next <ArrowRight className="size-3.5" aria-hidden />
                </span>
                <span className="font-display font-medium text-text">{next.title}</span>
              </Link>
            )}
          </nav>
        </article>

        {sections.length > 1 && (
          <aside className="hidden xl:col-span-3 xl:block">
            <PostContents sections={sections} />
          </aside>
        )}
      </main>
      <SiteFooter />
    </div>
  );
}
