"use client";

import { animate, stagger } from "animejs";
import { useEffect } from "react";

const EASE = "outExpo";

/**
 * Scroll reveals, driven by anime.js. `[data-animate]` elements rise and fade in as they enter the
 * viewport, after their `--delay`. Add `data-stagger` to reveal the element's children one after
 * another instead. Anything already on screen at load is shown at once, so nothing flickers, and
 * content stays visible without JS or with reduced motion.
 */
export function Reveal() {
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const root = document.documentElement;
    const targets = Array.from(document.querySelectorAll<HTMLElement>("[data-animate]"));
    targets.forEach((el) => {
      if (el.getBoundingClientRect().top < window.innerHeight) el.classList.add("is-visible");
    });
    root.classList.add("reveal-ready");

    const play = (el: HTMLElement) => {
      const delay = Number.parseFloat(el.style.getPropertyValue("--delay")) || 0;
      if (el.hasAttribute("data-stagger")) {
        const kids = Array.from(el.children) as HTMLElement[];
        kids.forEach((k) => (k.style.opacity = "0"));
        el.classList.add("is-visible");
        animate(kids, { opacity: [0, 1], y: [14, 0], duration: 900, ease: EASE, delay: stagger(60, { start: delay }) });
        return;
      }
      el.style.opacity = "0";
      el.classList.add("is-visible");
      animate(el, { opacity: [0, 1], y: [28, 0], duration: 900, ease: EASE, delay });
    };

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          observer.unobserve(entry.target);
          play(entry.target as HTMLElement);
        }
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0.08 },
    );
    targets.forEach((el) => {
      if (!el.classList.contains("is-visible")) observer.observe(el);
    });

    return () => {
      observer.disconnect();
      root.classList.remove("reveal-ready");
    };
  }, []);

  return null;
}
