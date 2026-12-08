"use client";

import { useEffect, useState } from "react";

/**
 * Types `text` out one character at a time, with a blinking caret. Restarts when `text` changes. With reduced
 * motion the full text shows at once. The whole string is always available to screen readers.
 */
export function Typewriter({ text, speed = 45, className }: { text: string; speed?: number; className?: string }) {
  const [count, setCount] = useState(0);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setCount(text.length);
      return;
    }
    setCount(0);
    const id = setInterval(() => {
      setCount((n) => {
        if (n >= text.length) clearInterval(id);
        return Math.min(n + 1, text.length);
      });
    }, speed);
    return () => clearInterval(id);
  }, [text, speed]);

  return (
    <span className={className}>
      <span className="sr-only">{text}</span>
      <span aria-hidden>
        {text.slice(0, count)}
        <span className="caret">|</span>
        {/* The untyped rest holds its space, so the text wraps once and nothing below it moves. */}
        <span className="invisible">{text.slice(count)}</span>
      </span>
    </span>
  );
}
