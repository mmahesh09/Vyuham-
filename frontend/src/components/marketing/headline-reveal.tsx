"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";

import "./headline-reveal.css";

/** `.s-words` headings play their own word rise (RevealWords), so they are left out here. */
const HEADLINES = ".site :is(.s-h2, .s-statement, .d-h2):not(.s-words)";
/** The words and buttons that go with a heading, and the items of its lists. */
const SUPPORT =
  ".site main :is(.d-lead, .s-lead, .s-body, .d-act, .s-actions, .s-terms, .d-points > li, .d-rules > li, .d-proof > li, .s-steps > li, .s-cols > *)";

/**
 * Text arrives as it scrolls into view: a section headline line by line, then the words under it with a short rise,
 * a list one item after another. Each plays once (see headline-reveal.css, which also brings in every page's h1).
 *
 * Only text below the fold when a page opens is hidden, and only by a class this component adds, so anything it never saw
 * (rendered later, or replaced by React) is simply shown. What a visitor jumps past is shown without playing. Runs again
 * on each marketing route change, because the layout that mounts it stays in place between pages. Nothing is hidden
 * without JS or with reduced motion.
 */
export function HeadlineReveal() {
  const pathname = usePathname();

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const fold = window.innerHeight;
    const below = (el: HTMLElement) => el.getBoundingClientRect().top >= fold;
    const headlines = Array.from(document.querySelectorAll<HTMLElement>(HEADLINES)).filter(below);
    // `[data-animate]` blocks move as one (reveal.tsx), and a paragraph inside a list item moves with the item
    const support = Array.from(document.querySelectorAll<HTMLElement>(SUPPORT)).filter(
      (el) => !el.closest("[data-animate]") && !el.parentElement?.closest(SUPPORT) && below(el),
    );
    const waiting = new Map<Element, "hr" | "tr">([...headlines.map((el) => [el, "hr"] as const), ...support.map((el) => [el, "tr"] as const)]);
    waiting.forEach((kind, el) => el.classList.add(`${kind}-wait`));

    // Only the element's own animation ends its reveal: animations inside it (a <Key> phrase) bubble here too.
    const done = (e: Event) => {
      if (e.target !== e.currentTarget) return;
      const el = e.currentTarget as HTMLElement;
      el.classList.remove("hr-in", "tr-in");
      el.style.removeProperty("--i");
      el.removeEventListener("animationend", done);
    };
    const observer = new IntersectionObserver(
      (entries) => {
        const order = new Map<Element | null, number>();
        for (const { target, isIntersecting, boundingClientRect } of entries) {
          const kind = waiting.get(target);
          if (!isIntersecting || !kind) continue;
          waiting.delete(target);
          observer.unobserve(target);
          target.classList.remove(`${kind}-wait`);
          if (boundingClientRect.bottom <= 0) continue;
          const i = order.get(target.parentElement) ?? 0;
          order.set(target.parentElement, i + 1);
          (target as HTMLElement).style.setProperty("--i", String(Math.min(i, 5)));
          target.addEventListener("animationend", done);
          target.classList.add(`${kind}-in`);
        }
      },
      // Reaches far above the screen, so text passed in one jump counts as seen
      { rootMargin: "1000000px 0px -10% 0px" },
    );
    waiting.forEach((_, el) => observer.observe(el));

    return () => {
      observer.disconnect();
      waiting.forEach((kind, el) => el.classList.remove(`${kind}-wait`));
    };
  }, [pathname]);

  return null;
}
