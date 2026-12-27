import type { Metadata } from "next";

import { SiteFooter } from "@/components/marketing/site-footer";
import { SiteHeader } from "@/components/marketing/site-header";
import { PostCard } from "@/features/blog/post-card";
import { getAllPosts } from "@/lib/blog";
import { RSS_ALTERNATE, SITE_NAME, SITE_URL } from "@/lib/site";

import "@/components/marketing/light-home.css";
import "./blog.css";

const description =
  "Guides to enterprise data and AI with Vyuham: data engineering, analytics and BI, AI, automation and data governance, plus product news.";

export const metadata: Metadata = {
  title: "Data Engineering and Analytics Blog",
  description,
  alternates: { canonical: "/blog", types: RSS_ALTERNATE },
  openGraph: { type: "website", url: "/blog", title: `${SITE_NAME} blog`, description },
};

export default async function BlogIndex() {
  const posts = await getAllPosts();
  const [newest, ...older] = posts;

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
    <div className="d-home b-page">
      <script
        type="application/ld+json"
        // Escape "<" so a title can never close the script tag.
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }}
      />
      <a href="#content" className="d-skip">
        Skip to content
      </a>
      <SiteHeader />
      <main id="content">
        <header className="d-in b-head">
          <h1 className="d-h1">Blog</h1>
          <div>
            <p className="d-lead">
              Guides to data engineering, analytics and AI, and how to get answers out of the data you already have.
            </p>
            <a href="/blog/rss.xml" className="s-link">
              Follow by RSS
            </a>
          </div>
        </header>
        {newest && <PostCard post={newest} lead sizes="(min-width: 961px) 62vw, 100vw" />}
        {older.length > 0 && (
          <ul className="d-in b-grid">
            {older.map((post) => (
              <li key={post.slug}>
                <PostCard post={post} sizes="(min-width: 961px) 54vw, 92vw" />
              </li>
            ))}
          </ul>
        )}
      </main>
      <SiteFooter />
    </div>
  );
}
