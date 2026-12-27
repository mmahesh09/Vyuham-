import Image from "next/image";
import Link from "next/link";

import { formatDate, tagLabel, type PostMeta } from "@/lib/blog";

/** A post as its cover and its words. The whole card is the title's link, and the grid it sits in decides its size (blog.css). */
export function PostCard({ post, sizes, lead = false }: { post: PostMeta; sizes: string; lead?: boolean }) {
  return (
    <article className={lead ? "b-card b-card--lead" : "b-card"}>
      <div className="b-card__art">
        <Image src={post.cover} alt="" fill sizes={sizes} priority={lead} />
      </div>
      <div className="b-card__text">
        {post.tags[0] && <p className="b-card__topic">{tagLabel(post.tags[0])}</p>}
        <h2>
          <Link href={`/blog/${post.slug}`}>{post.title}</Link>
        </h2>
        <p className="b-card__about">{post.description}</p>
        <p className="b-card__meta">
          <time dateTime={post.date}>{formatDate(post.date)}</time>
          <span>{post.readingMinutes} min read</span>
        </p>
      </div>
    </article>
  );
}
