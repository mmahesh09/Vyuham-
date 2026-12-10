import Image from "next/image";

import { cn } from "@/lib/utils";

/**
 * A real screenshot of the app (public/product, captured at 2x from a sample workspace), flat, with a hairline
 * edge, inside a <figure> whose caption says what it shows.
 */
export function Shot({
  src,
  width,
  height,
  alt,
  caption,
  priority = false,
  sizes = "(min-width: 1440px) 1312px, 100vw",
  className,
}: {
  src: string;
  width: number;
  height: number;
  alt: string;
  caption?: React.ReactNode;
  priority?: boolean;
  sizes?: string;
  className?: string;
}) {
  return (
    <figure className={cn("s-figure", className)}>
      <div className="s-shot">
        <Image src={src} width={width} height={height} alt={alt} priority={priority} sizes={sizes} />
      </div>
      {caption && <figcaption className="s-caption">{caption}</figcaption>}
    </figure>
  );
}
