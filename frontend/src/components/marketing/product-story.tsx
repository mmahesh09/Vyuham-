import Image from "next/image";

import { cropSizes, cropStyle, type Crop } from "@/components/marketing/shot-crop";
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
  phoneCrop,
}: {
  src: string;
  width: number;
  height: number;
  alt: string;
  caption?: React.ReactNode;
  priority?: boolean;
  sizes?: string;
  className?: string;
  /** The part to show on phones, where the whole screen is too small to read. */
  phoneCrop?: Crop;
}) {
  return (
    <figure className={cn("s-figure", className)}>
      <div className={cn("s-shot", phoneCrop && "s-crop")} style={phoneCrop && cropStyle(phoneCrop, width)}>
        <Image
          src={src}
          width={width}
          height={height}
          alt={alt}
          priority={priority}
          sizes={phoneCrop ? `${cropSizes(phoneCrop, width)}, ${sizes}` : sizes}
        />
      </div>
      {caption && <figcaption className="s-caption">{caption}</figcaption>}
    </figure>
  );
}
