import type { Metadata } from "next";
import { compileMDX } from "next-mdx-remote/rsc";
import Link from "next/link";
import { notFound } from "next/navigation";
import rehypeShiki from "@shikijs/rehype";
import rehypeSlug from "rehype-slug";
import remarkGfm from "remark-gfm";

import { ReadingProgress } from "@/components/marketing/reading-progress";
import { ShareLinks } from "@/components/marketing/share-links";
import { SiteFooter } from "@/components/marketing/site-footer";
import { SiteHeader } from "@/components/marketing/site-header";
import { mdxComponents } from "@/features/blog/mdx-components";
import { PostContents } from "@/features/blog/post-contents";
import { formatDate, getAllPosts, getPost, getRelatedPosts, tagLabel } from "@/lib/blog";
import { LINKEDIN_URL, RSS_ALTERNATE, SITE_NAME, SITE_URL } from "@/lib/site";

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

/** The post's level-two headings, with the same ids rehype-slug gives them. */
function sectionsOf(body: string) {
  return [...body.matchAll(/^## (.+)$/gm)].map(([, title]) => ({
    title,
    id: title.toLowerCase().replace(/[^\w\s-]/g, "").trim().replace(/\s+/g, "-"),
  }));
}

export default async function BlogPost({ params }: Params) {
  const post = await getPost((await params).slug);
  if (!post) notFound();

  const { content } = await compileMDX({
    source: post.body,
    components: mdxComponents,
    options: {
      mdxOptions: {
        remarkPlugins: [remarkGfm],
        rehypePlugins: [
          rehypeSlug,
          // Dark colours inline (dark is the default theme); globals.css switches to the light ones under .light.
          [rehypeShiki, { themes: { dark: "github-dark-default", light: "github-light" }, defaultColor: "dark" }],
        ],
      },
    },
  });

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
    author: { "@type": "Organization", name: post.author },
    publisher: { "@type": "Organization", name: SITE_NAME, url: SITE_URL, sameAs: [LINKEDIN_URL] },
    mainEntityOfPage: postUrl,
    // The generated share image has a hashed URL only Next knows; it reaches crawlers through og:image instead.
    ...(post.image && { image: `${SITE_URL}${post.image}` }),
    keywords: post.tags.join(", "),
  };


  return (
    <div className="min-h-screen">
      <script
        type="application/ld+json"
        // Escaped like the landing page's JSON-LD: a "</script>" inside a title can't close the tag.
        dangerouslySetInnerHTML={{ __html: JSON.stringify([jsonLd, breadcrumb]).replace(/</g, "\\u003c") }}
      />
      <ReadingProgress targetId="post-body" />
      <SiteHeader />
      <main>
        <article>
          <header className="s-hero">
            <div className="s-container s-stack-xl">
              <nav aria-label="Breadcrumb" className="s-small">
                <ol className="flex flex-wrap items-center gap-[var(--space-xs)]">
                  <li>
                    <Link href="/blog" className="s-link">
                      Blog
                    </Link>
                  </li>
                  {post.tags[0] && (
                    <>
                      <li aria-hidden>/</li>
                      <li>{tagLabel(post.tags[0])}</li>
                    </>
                  )}
                  {post.draft && <li className="text-highlight">(draft)</li>}
                </ol>
              </nav>
              <h1 className="s-h1 s-h1--s">{post.title}</h1>
              <div className="s-grid items-end">
                <p className="s-lead col-span-12 lg:col-span-7">{post.description}</p>
                <dl className="s-meta col-span-12 lg:col-start-9 lg:col-span-4">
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
          </header>

          <div className="s-container s-grid s-rule s-pad-top">
            <aside className="hidden lg:col-span-3 lg:block">
              <PostContents sections={sectionsOf(post.body)} />
            </aside>
            <div className="col-span-12 min-w-0 lg:col-span-8 lg:col-start-5 xl:col-span-7 xl:col-start-5">
              <div id="post-body" className="post-body flex flex-col gap-[var(--space-lg)]">
                {content}
              </div>
              <div className="s-mt-2xl s-rule s-pad-top-s">
                <ShareLinks url={postUrl} />
              </div>
            </div>
          </div>
        </article>

        {related.length > 0 && (
          <section aria-labelledby="related-title" className="s-section">
            <div className="s-container">
              <h2 id="related-title" className="s-h2 s-gap-head">
                Read next
              </h2>
              <ol className="s-posts">
                {related.map((r) => (
                  <li key={r.slug}>
                    <p className="s-small">
                      <time dateTime={r.date}>{formatDate(r.date)}</time>, {r.readingMinutes} min read
                    </p>
                    <h3 className="s-h3">
                      <Link href={`/blog/${r.slug}`} className="s-posts__link">
                        {r.title}
                      </Link>
                    </h3>
                  </li>
                ))}
              </ol>
            </div>
          </section>
        )}
      </main>
      <SiteFooter />
    </div>
  );
}
