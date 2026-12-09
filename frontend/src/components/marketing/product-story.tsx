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

export type ChapterPoint = { title: string; text: string };
/** A recent release, from the repository history: an ISO date and what shipped. */
export type Shipped = { date: string; title: string; text: string };

/** Three facts across, under a hairline. `animate` fades them up one after another as they scroll in (Reveal). */
export function Facts({ points, className, animate }: { points: ChapterPoint[]; className?: string; animate?: boolean }) {
  return (
    <dl
      className={cn("s-facts", className)}
      data-animate={animate ? "" : undefined}
      data-stagger={animate ? "" : undefined}
    >
      {points.map((p) => (
        <div key={p.title}>
          <dt>{p.title}</dt>
          <dd>{p.text}</dd>
        </div>
      ))}
    </dl>
  );
}

/** The same facts as rows: a title on the left, its line on the right. */
export function FactRows({ points }: { points: ChapterPoint[] }) {
  return (
    <dl className="s-rows">
      {points.map((p) => (
        <div key={p.title}>
          <dt>{p.title}</dt>
          <dd>{p.text}</dd>
        </div>
      ))}
    </dl>
  );
}

const shippedDate = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/**
 * Recent releases as a changelog: grouped by day, newest first, along a rail. Each entry carries its product.
 */
export function ShippedIndex({ groups }: { groups: { product: string; items: Shipped[] }[] }) {
  const byDay = new Map<string, { product: string; item: Shipped }[]>();
  for (const { product, items } of groups) {
    for (const item of items) byDay.set(item.date, [...(byDay.get(item.date) ?? []), { product, item }]);
  }
  const days = [...byDay.entries()].sort(([a], [b]) => b.localeCompare(a));

  return (
    <ol className="s-ship__days" data-animate data-stagger>
      {days.map(([date, entries]) => (
        <li key={date} className="s-ship__day">
          <time dateTime={date} className="s-ship__date">
            {shippedDate(date)}
          </time>
          <ul className="s-ship__list">
            {entries.map(({ product, item }) => (
              <li key={`${product}-${item.title}`} className="s-ship__item">
                <span className="s-ship__tag" data-product={product.toLowerCase()}>
                  {product}
                </span>
                <div>
                  <p className="s-ship__t">{item.title}</p>
                  <p className="s-ship__d">{item.text}</p>
                </div>
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ol>
  );
}
