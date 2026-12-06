import type { LucideIcon } from "lucide-react";

export type IndexItem = { icon: LucideIcon; title: string; text: string };

/** The details index: two columns of features, one per team, parted by hairlines only. */
export function FeatureIndex({ columns }: { columns: { title: string; items: IndexItem[] }[] }) {
  return (
    <div className="s-cols">
      {columns.map((col) => (
        <div key={col.title} className="s-stack-md">
          <h3 className="s-h3">{col.title}</h3>
          <ul className="s-list">
            {col.items.map(({ icon: Icon, title, text }) => (
              <li key={title}>
                <Icon strokeWidth={1.5} aria-hidden />
                <div className="s-stack-2xs">
                  <p className="s-item">{title}</p>
                  <p className="s-body">{text}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
