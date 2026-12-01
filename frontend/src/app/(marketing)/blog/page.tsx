import { ArrowRight, ArrowUpRight, Rss } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { BlogCover } from "@/components/marketing/blog-cover";
import { Chapter } from "@/components/marketing/chapter";
import { ClosingCta } from "@/components/marketing/cta";
import { Reveal } from "@/components/marketing/reveal";
import { SiteFooter } from "@/components/marketing/site-footer";
import { SiteHeader } from "@/components/marketing/site-header";
import { body, container, quiet } from "@/components/marketing/tokens";
import { formatDate, getAllPosts, tagLabel, type PostMeta } from "@/lib/blog";
import { RSS_ALTERNATE, SITE_NAME, SITE_URL } from "@/lib/site";

const description =
  "Guides to analytics and data engineering with Vyuham: dashboards, plain-English questions, pipelines, SQL and data governance.";

export const metadata: Metadata = {
  title: "Blog: Analytics and Data Engineering Guides",
  description,
  alternates: { canonical: "/blog", types: RSS_ALTERNATE },
  openGraph: { type: "website", url: "/blog", title: `${SITE_NAME} blog`, description },
};

function Tags({ tags }: { tags: string[] }) {
  return (
    <ul className="flex flex-wrap gap-1.5" aria-label="Topics">
      {tags.map((tag) => (
        <li key={tag} className="rounded-[4px] border border-line-strong px-2 py-0.5 font-mono text-[11px] text-muted">
          {tagLabel(tag)}
        </li>
      ))}
    </ul>
  );
}

function Meta({ post }: { post: PostMeta }) {
  return (
    <p className="font-mono text-[11px] uppercase tracking-[0.08em] text-faint">
      <time dateTime={post.date}>{formatDate(post.date)}</time> · {post.readingMinutes} min read
    </p>
  );
}

export default async function BlogIndex() {
  const posts = await getAllPosts();
  const [featured, ...rest] = posts;

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Blog",
    name: `${SITE_NAME} blog`,
    url: `${SITE_URL}/blog`,
    description,
    blogPost: posts.map((p) => ({
      "@type": "BlogPosting",
      headline: p.title,
      url: `${SITE_URL}/blog/${p.slug}`,
      datePublished: p.date,
      dateModified: p.updated ?? p.date,
    })),
  };

  return (
    <div className="min-h-screen">
      <script
        type="application/ld+json"
        // Escape "<" so a title can never close the script tag.
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }}
      />
      <Reveal />
      <SiteHeader />
      <main>
        <header className={`${container} pt-[clamp(48px,7vw,96px)]`}>
          <div className="grid gap-8 border-t border-line pt-8 lg:grid-cols-12 lg:items-end">
            <div className="flex flex-col gap-6 lg:col-span-8">
              <Chapter>Blog</Chapter>
              <h1 className="text-[clamp(44px,6.4vw,96px)] font-semibold leading-[0.95] tracking-[-0.05em] text-white">
                Guides to analytics <span className={quiet}>and data engineering.</span>
              </h1>
            </div>
            <div className="flex flex-col items-start gap-4 lg:col-span-4">
              <p className={body}>How to get answers, dashboards and clean pipelines out of the data you already have, with Vyuham.</p>
              <a href="/blog/rss.xml" className="inline-flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.08em] text-faint transition-colors hover:text-text">
                <Rss className="size-3.5" aria-hidden /> RSS feed
              </a>
            </div>
          </div>
        </header>

        {featured && (
          <section aria-labelledby="featured-title" className={`${container} py-[clamp(48px,7vw,96px)]`}>
            <Link href={`/blog/${featured.slug}`} className="group grid gap-8 border-y border-line py-10 lg:grid-cols-12 lg:gap-12">
              <div data-animate className="flex flex-col justify-between gap-8 lg:col-span-7">
                <div className="flex flex-col gap-5">
                  <p className="font-mono text-[11px] uppercase tracking-[0.08em] text-highlight">Latest</p>
                  <Meta post={featured} />
                  <h2 id="featured-title" className="text-[clamp(30px,3.6vw,48px)] font-semibold leading-[1.05] tracking-[-0.035em] text-white transition-colors group-hover:text-highlight">
                    {featured.title}
                  </h2>
                  <p className={`${body} max-w-[58ch]`}>{featured.description}</p>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <Tags tags={featured.tags} />
                  <span className="inline-flex items-center gap-2 text-[15px] font-semibold text-white">
                    Read the guide
                    <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
                  </span>
                </div>
              </div>
              <BlogCover post={featured} n={1} className="min-h-[280px] lg:col-span-5" />
            </Link>
          </section>
        )}

        {rest.length > 0 && (
          <section aria-labelledby="all-posts" className={`${container} pb-[clamp(64px,9vw,128px)]`}>
            <h2 id="all-posts" className="mb-6">
              <Chapter>All guides</Chapter>
            </h2>
            <ol data-animate data-stagger className="border-t border-line">
              {rest.map((post, i) => (
                <li key={post.slug} className="border-b border-line">
                  <Link
                    href={`/blog/${post.slug}`}
                    className="group grid grid-cols-[40px_1fr] gap-x-4 gap-y-3 py-8 transition-colors hover:bg-bg-alt md:grid-cols-[64px_200px_minmax(0,1fr)_24px] md:gap-x-6 md:px-3"
                  >
                    <span className="font-mono text-[12px] tabular-nums text-faint">{String(i + 2).padStart(2, "0")}</span>
                    <div className="col-start-2 md:col-start-auto">
                      <Meta post={post} />
                    </div>
                    <div className="col-start-2 flex min-w-0 flex-col gap-3 md:col-start-auto">
                      <h3 className="text-[clamp(22px,2.4vw,30px)] font-semibold leading-[1.12] tracking-[-0.025em] text-white transition-colors group-hover:text-highlight">
                        {post.title}
                      </h3>
                      <p className="max-w-[68ch] text-[16px] leading-[1.65] text-muted">{post.description}</p>
                      <Tags tags={post.tags} />
                    </div>
                    <ArrowUpRight className="hidden size-5 text-faint transition-colors group-hover:text-highlight md:block" aria-hidden />
                  </Link>
                </li>
              ))}
            </ol>
          </section>
        )}

        <ClosingCta />
      </main>
      <SiteFooter />
    </div>
  );
}
