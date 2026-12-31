import "server-only";

import fs from "node:fs/promises";
import path from "node:path";
import { cache } from "react";

import matter from "gray-matter";
import { z } from "zod";

/**
 * Product docs are MDX files in frontend/content/docs/<slug>.mdx with YAML frontmatter. Like the blog they
 * are read at build time only; the pages are statically generated. `section` groups a page in the sidebar,
 * `order` sorts it inside the whole set (the sidebar and the previous/next links follow it).
 */

const CONTENT_DIR = path.join(process.cwd(), "content", "docs");
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const DOC_SECTIONS = ["Get started", "Analytics", "Data engineering", "Admin", "Security", "Help", "Developers"] as const;

const isoDate = z.preprocess(
  (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : v),
  z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "use YYYY-MM-DD"),
);

const Frontmatter = z.object({
  title: z.string().min(1).max(80),
  // A longer title for search results and share cards. The page heading and sidebar keep `title`.
  seoTitle: z.string().min(1).max(70).optional(),
  description: z.string().min(1).max(200),
  section: z.enum(DOC_SECTIONS),
  order: z.number().int(),
  updated: isoDate,
});

export type DocMeta = z.infer<typeof Frontmatter> & { slug: string };
export type Doc = DocMeta & { body: string };

async function readDoc(file: string): Promise<Doc> {
  const slug = file.replace(/\.mdx$/, "");
  if (!SLUG.test(slug)) throw new Error(`Doc file name "${file}" must be lowercase words joined by hyphens`);
  const { data, content } = matter(await fs.readFile(path.join(CONTENT_DIR, file), "utf8"));
  const parsed = Frontmatter.safeParse(data);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `${i.path.join(".") || "frontmatter"}: ${i.message}`).join("; ");
    throw new Error(`Doc "${file}" has bad frontmatter: ${problems}`);
  }
  return { ...parsed.data, slug, body: content };
}

const loadAll = cache(async (): Promise<Doc[]> => {
  let files: string[];
  try {
    files = (await fs.readdir(CONTENT_DIR)).filter((f) => f.endsWith(".mdx"));
  } catch {
    return [];
  }
  return (await Promise.all(files.map(readDoc))).sort((a, b) => a.order - b.order || a.slug.localeCompare(b.slug));
});

/** Every doc in reading order, without bodies. */
export async function getAllDocs(): Promise<DocMeta[]> {
  return (await loadAll()).map(({ body: _body, ...meta }) => meta);
}

/** One doc with its MDX body and its neighbours in reading order, or null. */
export async function getDoc(slug: string) {
  if (!SLUG.test(slug)) return null;
  const all = await loadAll();
  const i = all.findIndex((d) => d.slug === slug);
  if (i < 0) return null;
  const meta = ({ body: _body, ...m }: Doc): DocMeta => m;
  return { doc: all[i], prev: i > 0 ? meta(all[i - 1]) : null, next: i < all.length - 1 ? meta(all[i + 1]) : null };
}

/** Docs grouped by section, in the section order above. */
export function groupDocs(docs: DocMeta[]) {
  return DOC_SECTIONS.map((section) => ({ section, docs: docs.filter((d) => d.section === section) })).filter((g) => g.docs.length);
}
