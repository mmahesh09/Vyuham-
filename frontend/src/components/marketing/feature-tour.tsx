"use client";

import { animate } from "animejs";
import { Pause, Play } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";

import { useMediaQuery } from "@/lib/use-media-query";

export type TourGroup = "Ask" | "Build" | "Govern";

export type TourStep = {
  /** Anchor for links to this feature (#analytics, #pipelines…). Lands on its pill. */
  id: string;
  /** Short name on the pill. */
  label: string;
  group: TourGroup;
  title: string;
  text: string;
  points: string[];
  caption: string;
  visual: React.ReactNode;
};

/** Gallery scroll position that puts the slide at the start edge (the scroller is its offsetParent). */
const slideLeft = (scroller: HTMLElement, slide: HTMLElement) =>
  slide.offsetLeft - parseFloat(getComputedStyle(scroller).paddingLeft);

/** How long each feature stays on the stage while the tour plays. */
const DWELL_MS = 8000;

/**
 * The product as a "closer look" stage. On wide screens: pills grouped Ask / Build / Govern pick the
 * feature, the stage shows its figure and text, and the tour advances every 8s (the active pill's
 * progress line is the timer). It holds while the pointer or focus is on the stage, while the section
 * is mostly off screen or the tab is hidden, and stops for good once the visitor picks a feature.
 * Reduced motion: no autoplay unless asked for, no entrance animation.
 *
 * Below lg the same panels become a swipeable snap gallery; the pills follow the visible slide.
 *
 * Every panel's text is always in the HTML. Figures: only the active one is mounted on wide screens
 * (the live chart demos run timers, and keeping all six mounted made scrolling stutter); in the
 * gallery they mount as they come near (the live ones sit in LazyMount).
 */
export function FeatureTour({ steps }: { steps: TourStep[] }) {
  const [active, setActive] = useState(0);
  // null until the visitor decides: then autoplay follows the reduced-motion setting.
  const [playChoice, setPlayChoice] = useState<boolean | null>(null);
  const [held, setHeld] = useState(false);
  const [inView, setInView] = useState(false);
  const [pageVisible, setPageVisible] = useState(true);

  // False on the server and during hydration: the HTML carries the gallery shape.
  const wide = useMediaQuery("(min-width: 1024px)");
  const reduced = useMediaQuery("(prefers-reduced-motion: reduce)");

  const rootRef = useRef<HTMLDivElement>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const panelRefs = useRef<(HTMLDivElement | null)[]>([]);
  const firstRender = useRef(true);

  const playing = playChoice ?? !reduced;
  const autoplay = wide && playing;
  const running = autoplay && !held && inView && pageVisible;

  /** Show feature i. A visitor's pick stops the tour; in the gallery it scrolls to the slide. */
  const select = (i: number, byVisitor: boolean) => {
    setActive(i);
    if (byVisitor) setPlayChoice(false);
    const scroller = scrollerRef.current;
    const slide = panelRefs.current[i];
    if (!wide && scroller && slide) {
      scroller.scrollTo({ left: slideLeft(scroller, slide), behavior: reduced ? "auto" : "smooth" });
    }
  };

  // Autoplay holds while the section is mostly off screen or the tab is hidden.
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const io = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting), { threshold: 0.5 });
    io.observe(el);
    const onVisibility = () => setPageVisible(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      io.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  // Links such as /#pipelines land on the pill; select that feature too.
  useEffect(() => {
    const fromHash = () => {
      const i = steps.findIndex((s) => s.id === window.location.hash.slice(1));
      if (i < 0) return;
      setActive(i);
      setPlayChoice(false);
      // In the gallery, bring the slide over too, or the slide in view would take the pill back.
      const scroller = scrollerRef.current;
      const slide = panelRefs.current[i];
      if (scroller && slide) scroller.scrollLeft = slideLeft(scroller, slide);
    };
    fromHash();
    window.addEventListener("hashchange", fromHash);
    return () => window.removeEventListener("hashchange", fromHash);
  }, [steps]);

  // Gallery: the pills follow the slide in view.
  useEffect(() => {
    const scroller = scrollerRef.current;
    if (wide || !scroller) return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) setActive(Number((entry.target as HTMLElement).dataset.index));
        }
      },
      { root: scroller, threshold: 0.6 },
    );
    panelRefs.current.forEach((el) => el && io.observe(el));
    return () => io.disconnect();
  }, [wide]);

  // Stage: bring the new feature in.
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    const panel = panelRefs.current[active];
    if (wide && !reduced && panel) animate(panel, { opacity: [0, 1], y: [16, 0], duration: 500, ease: "outExpo" });
  }, [active, wide, reduced]);

  const onTabKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const last = steps.length - 1;
    const next = { ArrowRight: active === last ? 0 : active + 1, ArrowLeft: active === 0 ? last : active - 1, Home: 0, End: last }[
      e.key
    ];
    if (next === undefined) return;
    e.preventDefault();
    select(next, true);
    tabRefs.current[next]?.focus();
  };

  // Pills in runs of the same group, in step order.
  const groups: { name: TourGroup; items: { step: TourStep; i: number }[] }[] = [];
  steps.forEach((step, i) => {
    const g = groups.at(-1);
    if (g?.name === step.group) g.items.push({ step, i });
    else groups.push({ name: step.group, items: [{ step, i }] });
  });

  const n = (i: number) => String(i).padStart(2, "0");

  return (
    <div ref={rootRef}>
      <div className="mb-10 flex items-end justify-between gap-6 lg:mb-14">
        <div
          role="tablist"
          aria-label="Product features"
          onKeyDown={onTabKey}
          className="-mx-[clamp(20px,5vw,48px)] flex min-w-0 gap-6 overflow-x-auto px-[clamp(20px,5vw,48px)] pb-1 [scrollbar-width:none] lg:mx-0 lg:gap-8 lg:overflow-visible lg:px-0"
        >
          {groups.map((g) => (
            <div key={g.name} className="flex shrink-0 flex-col gap-3">
              <span aria-hidden className="font-mono text-[11px] uppercase tracking-[0.08em] text-faint">
                {g.name}
              </span>
              <div className="flex gap-2">
                {g.items.map(({ step, i }) => {
                  const on = i === active;
                  return (
                    <button
                      key={step.id}
                      ref={(el) => {
                        tabRefs.current[i] = el;
                      }}
                      id={step.id}
                      type="button"
                      role="tab"
                      aria-selected={on}
                      aria-controls={`${step.id}-panel`}
                      tabIndex={on ? 0 : -1}
                      onClick={() => select(i, true)}
                      className={`relative h-11 shrink-0 scroll-mt-28 cursor-pointer overflow-hidden rounded-full border px-4 text-[14px] font-medium transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-highlight ${
                        on ? "border-line-strong bg-surface-2 text-white" : "border-line text-muted hover:border-line-strong hover:text-white"
                      }`}
                    >
                      {step.label}
                      {on && autoplay && (
                        <span
                          key={active}
                          aria-hidden
                          onAnimationEnd={() => setActive((a) => (a + 1) % steps.length)}
                          className="tour-progress absolute inset-x-4 bottom-0 h-[2px] origin-left rounded-full bg-highlight"
                          style={{ animationDuration: `${DWELL_MS}ms`, animationPlayState: running ? "running" : "paused" }}
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        <button
          type="button"
          onClick={() => setPlayChoice(!playing)}
          aria-pressed={!playing}
          aria-label={playing ? "Pause tour" : "Play tour"}
          className="hidden size-11 shrink-0 cursor-pointer items-center justify-center rounded-full border border-line text-muted transition-colors duration-200 hover:border-line-strong hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-highlight lg:inline-flex"
        >
          {playing ? <Pause className="size-4" aria-hidden /> : <Play className="size-4" aria-hidden />}
        </button>
      </div>

      <div
        ref={scrollerRef}
        onPointerEnter={() => setHeld(true)}
        onPointerLeave={() => setHeld(false)}
        onFocus={() => setHeld(true)}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) setHeld(false);
        }}
        className="relative -mx-[clamp(20px,5vw,48px)] flex snap-x snap-mandatory scroll-px-[clamp(20px,5vw,48px)] gap-4 overflow-x-auto px-[clamp(20px,5vw,48px)] pb-2 [scrollbar-width:none] lg:mx-0 lg:block lg:overflow-visible lg:px-0 lg:pb-0"
      >
        {steps.map((step, i) => {
          const on = i === active;
          return (
            <div
              key={step.id}
              ref={(el) => {
                panelRefs.current[i] = el;
              }}
              id={`${step.id}-panel`}
              data-index={i}
              role={wide ? "tabpanel" : "group"}
              aria-labelledby={step.id}
              aria-roledescription={wide ? undefined : "slide"}
              className={`flex w-[88%] shrink-0 snap-start flex-col gap-8 sm:w-[70%] lg:w-auto lg:grid-cols-12 lg:items-center lg:gap-x-12 ${on ? "lg:grid" : "lg:hidden"}`}
            >
              <div className="flex flex-col lg:col-span-4 lg:col-start-9 lg:row-start-1">
                <span className="font-mono text-[12px] uppercase tabular-nums tracking-[0.04em] text-faint">
                  <span className="text-highlight">{n(i + 1)}</span> / {n(steps.length)} · {step.group}
                </span>
                <h3 className="mt-4 text-[clamp(26px,2.6vw,36px)] font-semibold leading-[1.08] tracking-[-0.035em] text-white">
                  {step.title}
                </h3>
                <p className="mt-4 max-w-[42ch] text-[17px] leading-[1.6] text-muted">{step.text}</p>
                <ul className="mt-6 flex flex-col gap-2">
                  {step.points.map((point) => (
                    <li key={point} className="flex items-baseline gap-3 text-[15px] text-muted">
                      <span aria-hidden className="h-px w-3 shrink-0 translate-y-[-4px] bg-primary" />
                      {point}
                    </li>
                  ))}
                </ul>
              </div>

              <div className="lg:col-span-8 lg:col-start-1 lg:row-start-1 lg:flex lg:min-h-[600px] lg:flex-col lg:justify-center">
                {(!wide || on) && (
                  <figure>
                    {step.visual}
                    <figcaption className="mt-4 font-mono text-[11px] uppercase tracking-[0.08em] text-faint">
                      <span className="text-highlight">Fig. {n(i + 2)}</span> — {step.caption}
                    </figcaption>
                  </figure>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
