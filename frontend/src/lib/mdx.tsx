import "server-only";

import { compileMDX } from "next-mdx-remote/rsc";
import rehypeShiki from "@shikijs/rehype";
import rehypeSlug from "rehype-slug";
import remarkGfm from "remark-gfm";

import { mdxComponents } from "@/features/blog/mdx-components";

/** Renders an MDX body (blog posts, docs) with the site's components, GitHub tables, heading ids and highlighted code. */
export async function renderMdx(source: string) {
  const { content } = await compileMDX({
    source,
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
  return content;
}

/** A body's level-two headings, with the same ids rehype-slug gives them. */
export function sectionsOf(body: string) {
  return [...body.matchAll(/^## (.+)$/gm)].map(([, title]) => ({
    title,
    id: title.toLowerCase().replace(/[^\w\s-]/g, "").trim().replace(/\s+/g, "-"),
  }));
}
