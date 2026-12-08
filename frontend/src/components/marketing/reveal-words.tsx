"use client";

import { useEffect, useRef } from "react";

/**
 * A heading whose words rise out of their masks one after another when it scrolls into view (see .s-words in
 * site.css). The server renders it fully visible; only a heading still below the fold when the page opens is
 * hidden, by a class added here, so it shows without JS and with reduced motion.
 */
export function RevealWords({
  as: Tag = "h2",
  text,
  id,
  className,
}: {
  as?: "h2" | "h3";
  text: string;
  id?: string;
  className?: string;
}) {
  const ref = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (el.getBoundingClientRect().top < window.innerHeight * 0.9) return;
    el.classList.add("s-words--wait");
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        el.classList.add("is-in");
        observer.disconnect();
      },
      { rootMargin: "0px 0px -10% 0px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <Tag ref={ref} id={id} className={`s-words ${className ?? ""}`}>
      {text.split(" ").map((word, i) => (
        <span key={i}>
          {i > 0 && " "}
          <span className="s-mw">
            <span style={{ "--i": i } as React.CSSProperties}>{word}</span>
          </span>
        </span>
      ))}
    </Tag>
  );
}
