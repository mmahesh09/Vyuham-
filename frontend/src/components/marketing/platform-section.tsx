import Link from "next/link";

import { StatusBadge } from "@/components/ui/status-badge";
import { FEATURES } from "@/content/features";
import { AREAS } from "@/content/platform";
import { GridBackground } from "@/components/marketing/grid-background";
import { Key, SectionHead } from "@/components/marketing/section-head";

/**
 * The two areas of the platform, each with what works today and, apart from it, what is still to come.
 * Content comes from src/content/platform.ts so it matches the nav, the area pages and /platform.
 */
export function PlatformSection() {
  return (
    <section id="platform" aria-labelledby="platform-title" className="s-section s-rule s-anchor s-gridded">
      <GridBackground />
      <div className="s-container">
        <SectionHead
          id="platform-title"
          label="The platform"
          body="Both work on the same data, the same roles and the same audit log, so the table an engineer builds is the table an analyst asks about."
        >
          Engineering and analytics. <Key>One workspace.</Key>
        </SectionHead>
        <ul className="s-areagrid" data-animate data-stagger>
          {AREAS.map((a) => (
            <li key={a.slug} className="s-areagrid__item">
              <h3 className="s-areagrid__name">
                <Link href={a.href} className="s-areagrid__link">
                  {a.name}
                </Link>{" "}
                <StatusBadge feature={a.slug} />
              </h3>
              <p className="s-areagrid__summary">{a.summary}</p>
              <ul className="s-areagrid__now" aria-label={`${a.name}: available now`}>
                {a.now.slice(0, 4).map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
              {a.roadmap.length > 0 && (
                <ul className="s-later s-areagrid__later" aria-label={`${a.name}: not available yet`}>
                  {a.roadmap.map((id) => (
                    <li key={id}>
                      <p>{FEATURES[id].name}</p>
                      <StatusBadge feature={id} />
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
