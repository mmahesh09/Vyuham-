"use client";

import Lenis from "lenis";
import "lenis/dist/lenis.css";
import { useEffect } from "react";

/**
 * Weighted smooth scrolling for the marketing pages (Lenis). Wheel and trackpad scrolling ease to a stop,
 * in-page anchor links glide, and scrollable boxes inside the page (tables, code) keep their own scrolling.
 * Off when the visitor asks for reduced motion; touch scrolling stays native.
 */
export function SmoothScroll() {
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const lenis = new Lenis({ autoRaf: true, lerp: 0.1, anchors: true, allowNestedScroll: true });
    return () => lenis.destroy();
  }, []);

  return null;
}
