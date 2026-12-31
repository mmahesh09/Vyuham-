import Link from "next/link";

import "./developer-nav.css";

const PAGES = [
  ["Overview", "/developers"],
  ["Getting Started", "/docs/quickstart"],
  ["Documentation", "/docs"],
  ["API Reference", "/docs/api-reference"],
  ["Webhooks", "/docs/webhooks"],
  ["Changelog", "/changelog"],
] as const;

/** The developer pages, the same row on each of them. `current` is the page's own address; any other guide counts as Documentation. */
export function DeveloperNav({ current }: { current: string }) {
  const here = PAGES.some(([, href]) => href === current) ? current : "/docs";
  return (
    <nav aria-label="Developer pages" className="dv-nav">
      <ul className="s-container">
        {PAGES.map(([label, href]) => (
          <li key={href}>
            <Link href={href} aria-current={href === here ? (href === current ? "page" : "true") : undefined}>
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
