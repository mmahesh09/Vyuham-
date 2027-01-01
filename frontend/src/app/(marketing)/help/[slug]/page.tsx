import type { Metadata } from "next";
import { compileMDX } from "next-mdx-remote/rsc";
import Link from "next/link";
import { notFound } from "next/navigation";
import rehypeShiki from "@shikijs/rehype";
import rehypeSlug from "rehype-slug";
import remarkGfm from "remark-gfm";

import { SiteFooter } from "@/components/marketing/site-footer";
import { SiteHeader } from "@/components/marketing/site-header";
import { mdxComponents } from "@/features/blog/mdx-components";
import { Helpful } from "@/features/help/helpful";
import { formatDate } from "@/lib/blog";
import { publicGet, type HelpArticle } from "@/lib/public-api";
import { openGraph } from "@/lib/site";

type Params = { params: Promise<{ slug: string }> };
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

// Articles live in the database: built on first visit, then refreshed every minute.
export const revalidate = 60;
export async function generateStaticParams() {
  return [];
}

async function load(slug: string) {
  return SLUG.test(slug) ? publicGet<HelpArticle>(`/kb/articles/${slug}`) : null;
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const a = await load((await params).slug);
  if (!a) return {};
  const url = `/help/${a.slug}`;
  return { title: a.title, description: a.summary || undefined, alternates: { canonical: url }, openGraph: openGraph(url, a.title, a.summary) };
}

export default async function HelpArticlePage({ params }: Params) {
  const a = await load((await params).slug);
  if (!a) notFound();

  // Staff-written content from the database: compiled as plain Markdown ("md"), never MDX, so it
  // can't contain JSX or JavaScript expressions, and raw HTML is dropped.
  const { content } = await compileMDX({
    source: a.body,
    components: mdxComponents,
    options: {
      blockJS: true,
      mdxOptions: {
        format: "md",
        remarkPlugins: [remarkGfm],
        rehypePlugins: [rehypeSlug, [rehypeShiki, { themes: { dark: "github-dark-default", light: "github-light" }, defaultColor: "dark" }]],
      },
    },
  });

  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader />
      <main className="flex-1">
        <article>
          <header className="s-hero">
            <div className="s-container s-stack-lg">
              <nav aria-label="Breadcrumb" className="s-small">
                <Link href="/help" className="s-link">
                  Help center
                </Link>
              </nav>
              <h1 className="s-h1 s-h1--s">{a.title}</h1>
              {a.summary && <p className="s-lead">{a.summary}</p>}
              <p className="s-small">Updated {formatDate(a.updated_at.slice(0, 10))}</p>
            </div>
          </header>
          <div className="s-container s-rule s-pad-top">
            <div className="s-prose flex flex-col gap-[var(--space-md)]">{content}</div>
            <div className="s-mt-3xl s-rule s-pad-top-s s-stack-lg">
              <Helpful slug={a.slug} />
              <p className="s-body">
                Still stuck?{" "}
                <Link href={`/support/new?from=${encodeURIComponent(`/help/${a.slug}`)}`} className="s-link">
                  Contact support
                </Link>
                .
              </p>
            </div>
          </div>
        </article>
      </main>
      <SiteFooter />
    </div>
  );
}
