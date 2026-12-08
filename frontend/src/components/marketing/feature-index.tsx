export type IndexItem = { title: string; text: string };

/** The details index: two columns of features, one per team, parted by hairlines only. */
export function FeatureIndex({ columns }: { columns: { title: string; lead?: string; items: IndexItem[] }[] }) {
  return (
    <div className="s-cols">
      {columns.map((col) => (
        <div key={col.title} className="s-stack-md">
          <div className="s-stack-2xs">
            <h3 className="s-h3">{col.title}</h3>
            {col.lead && <p className="s-body">{col.lead}</p>}
          </div>
          <ul className="s-list s-list--plain">
            {col.items.map(({ title, text }) => (
              <li key={title}>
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
