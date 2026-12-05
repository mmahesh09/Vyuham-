import Image from "next/image";

import { body, container, h2, quiet } from "@/components/marketing/tokens";
import { cn } from "@/lib/utils";

/**
 * A real screenshot of the app (public/product, captured at 2x from a sample workspace), in a hairline frame.
 * `fade` lets the bottom melt into the page, for shots that are cropped mid-screen.
 */
export function Shot({
  src,
  width,
  height,
  alt,
  priority = false,
  fade = false,
  sizes = "(min-width: 1280px) 1200px, 100vw",
  className,
}: {
  src: string;
  width: number;
  height: number;
  alt: string;
  priority?: boolean;
  fade?: boolean;
  sizes?: string;
  className?: string;
}) {
  return (
    <div className={cn("shot", fade && "shot-fade", className)}>
      <Image src={src} width={width} height={height} alt={alt} priority={priority} sizes={sizes} className="block h-auto w-full" />
    </div>
  );
}

export type ChapterPoint = { title: string; text: string };
/** A recent release, from the repository history: an ISO date and what shipped. */
export type Shipped = { date: string; title: string; text: string };

const shippedDate = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/**
 * One chapter of the homepage story: a numbered label, a two-tone headline with its intro, the visuals,
 * and three short points under a hairline.
 */
export function Chapter({
  id,
  number,
  label,
  title,
  quietTitle,
  intro,
  points,
  shipped,
  children,
}: {
  id: string;
  number: string;
  label: string;
  title: string;
  quietTitle: string;
  intro: string;
  points: ChapterPoint[];
  shipped?: Shipped[];
  children: React.ReactNode;
}) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="scroll-mt-16 border-t border-line py-[clamp(88px,12vw,160px)]">
      <div className={container}>
        <div className="flex flex-wrap items-end justify-between gap-x-12 gap-y-6" data-animate>
          <div className="flex flex-col gap-6">
            <p className="font-mono text-[13px] tracking-[0.02em] text-muted">
              <span className="text-primary">{number}</span>
              <span className="mx-2 text-faint">/</span>
              {label}
            </p>
            <h2 id={`${id}-title`} className={`${h2} max-w-[16ch] text-[clamp(36px,5vw,60px)]`}>
              {title} <span className={quiet}>{quietTitle}</span>
            </h2>
          </div>
          <p className={`${body} max-w-[42ch] text-[17px]`}>{intro}</p>
        </div>

        <div className="mt-[clamp(40px,6vw,72px)]" data-animate>
          {children}
        </div>

        <ul className="mt-[clamp(40px,5vw,64px)] grid gap-x-10 gap-y-8 border-t border-line pt-8 sm:grid-cols-3" data-animate>
          {points.map((p) => (
            <li key={p.title} className="flex flex-col gap-2">
              <h3 className="text-[15px] font-medium text-text">{p.title}</h3>
              <p className="text-[15px] leading-[1.6] text-muted">{p.text}</p>
            </li>
          ))}
        </ul>

        {shipped && (
          <div className="mt-[clamp(40px,5vw,64px)] rounded-xl border border-line bg-surface/60 p-[clamp(20px,3vw,32px)]" data-animate>
            <p className="mb-5 flex items-center gap-2 font-mono text-[12px] uppercase tracking-[0.12em] text-muted">
              <span className="size-1.5 rounded-full bg-primary" aria-hidden />
              Recently shipped
            </p>
            <ol className="grid gap-x-10 gap-y-6 md:grid-cols-2">
              {shipped.map((r) => (
                <li key={r.title} className="grid grid-cols-[96px_1fr] gap-x-4">
                  <time dateTime={r.date} className="pt-0.5 font-mono text-[12px] text-faint">
                    {shippedDate(r.date)}
                  </time>
                  <div className="flex flex-col gap-1">
                    <p className="text-[15px] font-medium text-text">{r.title}</p>
                    <p className="text-[14px] leading-[1.6] text-muted">{r.text}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        )}
      </div>
    </section>
  );
}

/** A side-by-side row inside a chapter: a short text block and a visual, for a second feature. */
export function Split({ id, title, text, children }: { id?: string; title: string; text: string; children: React.ReactNode }) {
  return (
    <div id={id} className="scroll-mt-20 mt-[clamp(48px,7vw,96px)] grid items-center gap-10 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] lg:gap-16">
      <div className="flex flex-col gap-4">
        <h3 className="font-display text-[clamp(22px,2.4vw,28px)] font-semibold leading-tight tracking-[-0.025em] text-text">{title}</h3>
        <p className={`${body} max-w-[40ch]`}>{text}</p>
      </div>
      <div className="min-w-0">{children}</div>
    </div>
  );
}
