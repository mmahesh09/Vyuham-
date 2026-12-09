import Link from "next/link";

import { groupDocs, type DocMeta } from "@/lib/docs";
import { cn } from "@/lib/utils";

/** The docs sidebar: every page, grouped by section, with the current one marked. */
export function DocsNav({ docs, current }: { docs: DocMeta[]; current: string }) {
  return (
    <nav aria-label="Documentation" className="flex flex-col gap-6 font-display">
      {groupDocs(docs).map(({ section, docs: items }) => (
        <div key={section} className="flex flex-col gap-1">
          <p className="px-3 pb-1 text-[12px] font-medium text-faint">{section}</p>
          <ul className="flex flex-col gap-0.5">
            {items.map((d) => {
              const active = d.slug === current;
              return (
                <li key={d.slug}>
                  <Link
                    href={`/docs/${d.slug}`}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "flex min-h-9 items-center rounded-full px-3 text-[14px] transition-colors focus-visible:outline-2 focus-visible:outline-highlight motion-reduce:transition-none",
                      active ? "bg-surface-2 font-medium text-text" : "text-muted hover:bg-surface hover:text-text",
                    )}
                  >
                    {d.title}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}
