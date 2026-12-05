import type { LucideIcon } from "lucide-react";

export type IndexItem = { icon: LucideIcon; title: string; text: string };

/** The "and the details" index: two quiet columns of features, one per team, separated by hairlines only. */
export function FeatureIndex({ columns }: { columns: { title: string; items: IndexItem[] }[] }) {
  return (
    <div className="grid gap-x-16 gap-y-12 md:grid-cols-2">
      {columns.map((col) => (
        <div key={col.title} data-animate>
          <h3 className="mb-2 font-mono text-[12px] uppercase tracking-[0.12em] text-faint">{col.title}</h3>
          <ul>
            {col.items.map(({ icon: Icon, title, text }) => (
              <li key={title} className="grid grid-cols-[20px_1fr] gap-x-4 border-b border-line py-5">
                <Icon className="mt-0.5 size-[18px] text-muted" strokeWidth={1.5} aria-hidden />
                <div className="flex flex-col gap-1">
                  <p className="text-[15px] font-medium text-text">{title}</p>
                  <p className="text-[14.5px] leading-[1.6] text-muted">{text}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
