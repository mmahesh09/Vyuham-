import Image from "next/image";

import { LogoMark } from "@/components/layout/logo";
import { DotPattern } from "@/components/ui/dot-pattern";
import { tagLabel, type PostMeta } from "@/lib/blog";

/**
 * A post's cover. With a frontmatter `image`, that image; otherwise a generated typographic tile: a dot
 * texture fading in from the corner, the post's first tag in mono, its number on the index, and the logo.
 * Decorative either way: the title sits next to it, so the tile is hidden from assistive tech.
 */
export function BlogCover({ post, n, className = "" }: { post: PostMeta; n: number; className?: string }) {
  const frame = `relative isolate overflow-hidden rounded-[6px] border border-line bg-bg-alt ${className}`;
  if (post.image) {
    return (
      <div aria-hidden className={frame}>
        <Image src={post.image} alt="" fill sizes="(min-width: 1024px) 480px, 100vw" className="object-cover" />
      </div>
    );
  }
  return (
    <div aria-hidden className={`${frame} flex flex-col justify-between p-6`}>
      <DotPattern width={18} height={18} cr={1} className="-z-10 text-line-strong [mask-image:radial-gradient(80%_80%_at_100%_0%,#000_20%,transparent_75%)]" />
      <div className="flex items-start justify-between">
        <span className="font-mono text-[11px] uppercase tracking-[0.08em] text-highlight">{tagLabel(post.tags[0] ?? "guide")}</span>
        <LogoMark className="size-7" />
      </div>
      <span className="font-mono text-[clamp(64px,7vw,104px)] leading-none tracking-[-0.06em] text-line-strong tabular-nums">
        {String(n).padStart(2, "0")}
      </span>
    </div>
  );
}
