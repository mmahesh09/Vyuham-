import { Rss } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { SiteFooter } from "@/components/marketing/site-footer";
import { SiteHeader } from "@/components/marketing/site-header";
import { formatDate, getAllPosts, tagLabel, type PostMeta } from "@/lib/blog";
import { RSS_ALTERNATE, SITE_NAME, SITE_URL } from "@/lib/site";

const description =
  "Guides to enterprise data and AI with Vyuham: data engineering, analytics and BI, AI, automation and data governance, plus product news.";

export const metadata: Metadata = {
  title: "Blog: AI Data Intelligence Guides",
  description,
  alternates: { canonical: "/blog", types: RSS_ALTERNATE },
  openGraph: { type: "website", url: "/blog", title: `${SITE_NAME} blog`, description },
};

function Meta({ post }: { post: PostMeta }) {
  return (
    <p className="s-small">
      <time dateTime={post.date}>{formatDate(post.date)}</time>, {post.readingMinutes} min read
      {post.tags.length > 0 && (
        <>
          <br />
          {post.tags.map(tagLabel).join(", ")}
        </>
      )}
    </p>
  );
}

export default async function BlogIndex() {
  const posts = await getAllPosts();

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
      <SiteHeader />
      <main>
        <header className="s-hero">
          <div className="s-container s-grid items-end">
            <h1 className="s-h1 s-h1--s col-span-12 lg:col-span-8">Guides to data engineering, analytics and AI.</h1>
            <div className="col-span-12 lg:col-start-9 lg:col-span-4 s-stack-md">
              <p className="s-body">
                How to get answers, dashboards and clean pipelines out of the data you already have, with Vyuham.
              </p>
              <a href="/blog/rss.xml" className="s-link inline-flex w-fit items-center gap-[var(--space-xs)] text-[15px]">
                <Rss className="size-4" aria-hidden /> Follow the RSS feed
              </a>
            </div>
          </div>
        </header>

        <section aria-labelledby="all-posts" className="s-pad-bottom">
          <div className="s-container">
            <h2 id="all-posts" className="visually-hidden">
              All guides
            </h2>
            <ol className="s-posts">
              {posts.map((post, i) => (
                <li key={post.slug} className={i === 0 ? "s-posts__lead" : undefined}>
                  <Meta post={post} />
                  <div className="s-stack-md">
                    <h3 className={i === 0 ? "s-h2" : "s-h3"}>
                      <Link href={`/blog/${post.slug}`} className="s-posts__link">
                        {post.title}
                      </Link>
                    </h3>
                    <p className={i === 0 ? "s-lead" : "s-body"}>{post.description}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
