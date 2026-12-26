import Link from "next/link";

import { getAllDocs, groupDocs } from "@/lib/docs";

/** The product docs, by section: what the help pages list until the help center has articles of its own. */
export async function DocsGuides() {
  return (
    <div className="s-cols">
      {groupDocs(await getAllDocs()).map(({ section, docs }) => (
        <section key={section} className="s-stack-md">
          <h3 className="s-h3">{section}</h3>
          <ul className="s-list s-list--plain">
            {docs.map((d) => (
              <li key={d.slug}>
                <div className="s-stack-2xs">
                  <Link href={`/docs/${d.slug}`} className="s-item s-link-quiet">
                    {d.title}
                  </Link>
                  <p className="s-body">{d.description}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
