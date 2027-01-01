import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";

import { ORGANIZATION } from "@/components/marketing/json-ld";
import { ReadingProgress } from "@/components/marketing/reading-progress";
import { ShareLinks } from "@/components/marketing/share-links";
import { SiteFooter } from "@/components/marketing/site-footer";
import { SiteHeader } from "@/components/marketing/site-header";
import { PostCard } from "@/features/blog/post-card";
import { PostContents } from "@/features/blog/post-contents";
import { formatDate, getAllPosts, getPost, getRelatedPosts, tagLabel } from "@/lib/blog";
import { renderMdx, sectionsOf } from "@/lib/mdx";
import { RSS_ALTERNATE, SITE_NAME, SITE_URL } from "@/lib/site";

import "@/components/marketing/light-home.css";
import "../blog.css";

type Params = { params: Promise<{ slug: string }> };

// Every post is built ahead of time; any other slug is a 404.
export const dynamicParams = false;

export async function generateStaticParams() {
  return (await getAllPosts()).map((p) => ({ slug: p.slug }));
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const post = await getPost((await params).slug);
  if (!post) return {};
  const url = `/blog/${post.slug}`;
  const title = post.seoTitle ?? post.title;
  return {
    title,
    description: post.description,
    authors: [{ name: post.author }],
    keywords: post.tags,
    alternates: { canonical: url, types: RSS_ALTERNATE },
    robots: post.draft ? { index: false, follow: false } : undefined,
    openGraph: {
      type: "article",
      url,
      title,
      description: post.description,
      siteName: SITE_NAME,
      publishedTime: post.date,
      modifiedTime: post.updated ?? post.date,
      authors: [post.author],
      tags: post.tags,
      ...(post.image && { images: [post.image] }),
    },
    twitter: { card: "summary_large_image", title, description: post.description },
  };
}

export default async function BlogPost({ params }: Params) {
  const post = await getPost((await params).slug);
  if (!post) notFound();

  const content = await renderMdx(post.body);
  // Links carry no punctuation marks, so a question loses its mark in the contents list; the heading keeps it.
  const sections = sectionsOf(post.body).map(({ id, title }) => ({ id, title: title.replace(/[?!:]/g, "") }));

  const postUrl = `${SITE_URL}/blog/${post.slug}`;
  const related = await getRelatedPosts(post.slug, 2);
  const breadcrumb = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: SITE_NAME, item: SITE_URL },
      { "@type": "ListItem", position: 2, name: "Blog", item: `${SITE_URL}/blog` },
      { "@type": "ListItem", position: 3, name: post.title, item: postUrl },
    ],
  };

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: post.title,
    description: post.description,
    datePublished: post.date,
    dateModified: post.updated ?? post.date,
    author: { "@type": "Organization", name: post.author, url: `${SITE_URL}/about` },
    publisher: ORGANIZATION,
    mainEntityOfPage: postUrl,
    // The generated share image has a hashed URL only Next knows; it reaches crawlers through og:image instead.
    ...(post.image && { image: `${SITE_URL}${post.image}` }),
    keywords: post.tags.join(", "),
  };

  return (
    <div className="d-home b-page">
      <script
        type="application/ld+json"
        // Escaped like the landing page's JSON-LD: a "</script>" inside a title can't close the tag.
        dangerouslySetInnerHTML={{ __html: JSON.stringify([jsonLd, breadcrumb]).replace(/</g, "\\u003c") }}
      />
      <ReadingProgress targetId="post-body" />
      <a href="#post-body" className="d-skip">
        Skip to the article
      </a>
      <SiteHeader />
      <main>
        <article>
          <header>
            <div className="d-in b-top">
              <p className="b-top__path">
                <Link href="/blog" className="s-link">
                  All posts
                </Link>
                {post.tags[0] && <span>{tagLabel(post.tags[0])}</span>}
                {post.draft && <span className="d-hot">Draft</span>}
              </p>
              <h1 className="d-h1">{post.title}</h1>
              <div className="b-top__row">
                <p className="d-lead">{post.description}</p>
                <dl className="b-top__facts">
                  <div>
                    <dt>Published</dt>
                    <dd>
                      <time dateTime={post.date}>{formatDate(post.date)}</time>
                    </dd>
                  </div>
                  {post.updated && (
                    <div>
                      <dt>Updated</dt>
                      <dd>
                        <time dateTime={post.updated}>{formatDate(post.updated)}</time>
                      </dd>
                    </div>
                  )}
                  <div>
                    <dt>Reading time</dt>
                    <dd>{post.readingMinutes} min</dd>
                  </div>
                  <div>
                    <dt>Author</dt>
                    <dd>{post.author}</dd>
                  </div>
                </dl>
              </div>
            </div>
            <div className="b-cover">
              <Image src={post.cover} alt="" fill priority sizes="100vw" />
            </div>
          </header>

          <div className="d-in b-body">
            <aside>
              <PostContents sections={sections} />
            </aside>
            <div className="b-body__main">
              <div id="post-body" className="post-body flex flex-col gap-[var(--space-lg)]">
                {content}
              </div>
              <div className="b-share">
                <ShareLinks url={postUrl} />
              </div>
            </div>
          </div>
        </article>

        {related.length > 0 && (
          <section aria-label="Read next" className="b-next">
            <div className="d-in">
              <p className="d-h2">Read next</p>
              <ul>
                {related.map((r) => (
                  <li key={r.slug}>
                    <PostCard post={r} sizes="(min-width: 641px) 46vw, 92vw" />
                  </li>
                ))}
              </ul>
            </div>
          </section>
        )}
      </main>
      <SiteFooter />
    </div>
  );
}
