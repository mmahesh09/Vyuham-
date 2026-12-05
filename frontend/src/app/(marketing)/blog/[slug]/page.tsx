import { ArrowUpRight } from "lucide-react";
import type { Metadata } from "next";
import { compileMDX } from "next-mdx-remote/rsc";
import Link from "next/link";
import { notFound } from "next/navigation";
import rehypeShiki from "@shikijs/rehype";
import rehypeSlug from "rehype-slug";
import remarkGfm from "remark-gfm";

import { BlogCover } from "@/components/marketing/blog-cover";
import { Chapter } from "@/components/marketing/chapter";
import { ClosingCta } from "@/components/marketing/cta";
import { ReadingProgress } from "@/components/marketing/reading-progress";
import { Reveal } from "@/components/marketing/reveal";
import { ShareLinks } from "@/components/marketing/share-links";
import { SiteFooter } from "@/components/marketing/site-footer";
import { SiteHeader } from "@/components/marketing/site-header";
import { mdxComponents } from "@/features/blog/mdx-components";
import { PostContents } from "@/features/blog/post-contents";
import { container, quiet } from "@/components/marketing/tokens";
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
  const allSlugs = (await getAllPosts()).map((p) => p.slug);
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

  // "What is Vyuham? Analytics and…" reads as a question and a quieter answer, in the same weight.
  const [, question, answer] = post.title.match(/^(.+?\?)\s+(.+)$/) ?? [null, post.title, null];

  return (
    <div className="min-h-screen">
      <script
        type="application/ld+json"
        // Escaped like the landing page's JSON-LD: a "</script>" inside a title can't close the tag.
        dangerouslySetInnerHTML={{ __html: JSON.stringify([jsonLd, breadcrumb]).replace(/</g, "\\u003c") }}
      />
      <Reveal />
      <ReadingProgress targetId="post-body" />
      <SiteHeader />
      <main>
        <article>
          <header className={`${container} pt-[clamp(32px,5vw,64px)]`}>
            <nav aria-label="Breadcrumb" className="font-mono text-[11px] uppercase tracking-[0.08em] text-faint">
              <ol className="flex flex-wrap items-center gap-2">
                <li>
                  <Link href="/blog" className="transition-colors hover:text-text">Blog</Link>
                </li>
                {post.tags[0] && (
                  <>
                    <li aria-hidden>/</li>
                    <li className="text-highlight">{tagLabel(post.tags[0])}</li>
                  </>
                )}
                {post.draft && <li className="rounded-[4px] border border-line-strong px-1.5">Draft</li>}
              </ol>
            </nav>
            <dl className="mt-6 grid grid-cols-2 gap-x-6 gap-y-4 border-y border-line py-4 md:grid-cols-4">
              <div className="flex flex-col gap-1">
                <dt className="font-mono text-[11px] uppercase tracking-[0.08em] text-faint">Published</dt>
                <dd className="text-[13px] text-muted"><time dateTime={post.date}>{formatDate(post.date)}</time></dd>
              </div>
              <div className="flex flex-col gap-1">
                <dt className="font-mono text-[11px] uppercase tracking-[0.08em] text-faint">Updated</dt>
                <dd className="text-[13px] text-muted">{post.updated ? <time dateTime={post.updated}>{formatDate(post.updated)}</time> : "—"}</dd>
              </div>
              <div className="flex flex-col gap-1">
                <dt className="font-mono text-[11px] uppercase tracking-[0.08em] text-faint">Reading time</dt>
                <dd className="text-[13px] text-muted">{post.readingMinutes} min</dd>
              </div>
              <div className="flex flex-col gap-1">
                <dt className="font-mono text-[11px] uppercase tracking-[0.08em] text-faint">Author</dt>
                <dd className="text-[13px] text-muted">{post.author}</dd>
              </div>
            </dl>
            <h1 className="mt-[clamp(40px,6vw,80px)] max-w-[18ch] text-balance text-[clamp(40px,6vw,88px)] font-semibold leading-[0.98] tracking-[-0.04em] text-white">
              {question}
              {answer && <span className={`mt-4 block max-w-[28ch] text-[0.5em] leading-[1.1] tracking-[-0.035em] ${quiet}`}>{answer}</span>}
            </h1>
            <p className="mt-8 max-w-[62ch] text-[clamp(17px,1.5vw,20px)] leading-[1.6] text-muted">{post.description}</p>
          </header>

          <div className={`${container} grid gap-12 pt-[clamp(48px,7vw,96px)] lg:grid-cols-12`}>
            <aside className="hidden lg:col-span-3 lg:block">
              <PostContents sections={sectionsOf(post.body)} />
            </aside>
            <div className="min-w-0 lg:col-span-8 lg:col-start-5 xl:col-span-7 xl:col-start-5">
              <div id="post-body" className="post-body flex flex-col gap-5">{content}</div>
              <div className="mt-16 border-t border-line pt-6">
                <ShareLinks url={postUrl} />
              </div>
            </div>
          </div>
        </article>

        {related.length > 0 && (
          <section aria-labelledby="related-title" className={`${container} pt-[clamp(72px,10vw,128px)]`}>
            <h2 id="related-title" className="mb-6">
              <Chapter>Read next</Chapter>
            </h2>
            <ul data-animate data-stagger className="grid gap-4 md:grid-cols-2">
              {related.map((r) => (
                <li key={r.slug}>
                  <Link href={`/blog/${r.slug}`} className="group flex h-full flex-col gap-5 rounded-[6px] border border-line p-4 transition-colors hover:border-line-strong">
                    <BlogCover post={r} n={allSlugs.indexOf(r.slug) + 1} className="h-48" />
                    <p className="font-mono text-[11px] uppercase tracking-[0.08em] text-faint">
                      <time dateTime={r.date}>{formatDate(r.date)}</time> · {r.readingMinutes} min read
                    </p>
                    <h3 className="flex items-start justify-between gap-4 text-[20px] font-semibold leading-snug tracking-[-0.02em] text-white transition-colors group-hover:text-highlight">
                      {r.title}
                      <ArrowUpRight className="mt-1 size-4 shrink-0 text-faint group-hover:text-highlight" aria-hidden />
                    </h3>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        <div className="pt-[clamp(72px,10vw,128px)]">
          <ClosingCta />
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
