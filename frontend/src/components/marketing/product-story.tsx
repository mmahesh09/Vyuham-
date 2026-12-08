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

/** Recent releases as one table: when, which product, what shipped. */
export function ShippedIndex({ groups }: { groups: { product: string; items: Shipped[] }[] }) {
  return (
    <table className="s-index">
      <thead>
        <tr>
          <th scope="col">Date</th>
          <th scope="col">Product</th>
          <th scope="col">What shipped</th>
        </tr>
      </thead>
      <tbody>
        {groups.flatMap(({ product, items }) =>
          items.map((r) => (
            <tr key={`${product}-${r.title}`}>
              <td>
                <time dateTime={r.date} className="s-num">
                  {shippedDate(r.date)}
                </time>
              </td>
              <td>{product}</td>
              <td>
                <span className="s-index__t">{r.title}.</span> {r.text}
              </td>
            </tr>
          )),
        )}
      </tbody>
    </table>
  );
}
