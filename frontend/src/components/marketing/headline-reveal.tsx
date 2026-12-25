"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";

import "./headline-reveal.css";

/** `.s-words` headings play their own word rise (RevealWords), so they are left out here. */
const HEADLINES = ".site :is(.s-h2, .s-statement, .d-h2):not(.s-words)";

/**
 * Section headlines settle into place as they enter the screen (see headline-reveal.css).
 *
 * The entrance is an extra: no headline is ever hidden, before or after JavaScript runs. Only headlines below the
 * fold when a page opens play it, once each. Runs again on each marketing route change, because the layout that
 * mounts it stays in place between pages.
 */
export function HeadlineReveal() {
  const pathname = usePathname();

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const observer = new IntersectionObserver((entries) => {
      for (const { isIntersecting, target } of entries) {
        if (!isIntersecting) continue;
        observer.unobserve(target);
        target.classList.add("hr-in");
      }
    });
    for (const el of document.querySelectorAll(HEADLINES)) {
      if (el.getBoundingClientRect().top >= window.innerHeight) observer.observe(el);
    }
    return () => observer.disconnect();
  }, [pathname]);

  return null;
}
