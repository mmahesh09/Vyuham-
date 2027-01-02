import { Database } from "lucide-react";

import { DATABASE_LOGOS } from "@/components/marketing/integration-grid";
import { READY } from "@/content/databases";

/*
 * Logo Cloud Marquee by @olewandowski1 (21st.dev), with the databases Vyuham reads.
 * Logos are claims: name only what the product connects to. The loop moves by half its width, so each
 * half holds the names twice to fill a wide screen; with reduced motion only the first set shows, and the row wraps.
 */

const CSS = `
@keyframes logo-cloud-marquee { to { transform: translateX(-50%); } }
.logo-cloud-track { animation: logo-cloud-marquee 48s linear infinite; }
.logo-cloud-mask:hover .logo-cloud-track { animation-play-state: paused; }
@media (prefers-reduced-motion: reduce) {
  .logo-cloud-mask { mask-image: none; }
  .logo-cloud-track { animation: none; width: auto; }
  .logo-cloud-track ul { flex: 1; flex-wrap: wrap; justify-content: center; row-gap: 20px; }
  .logo-cloud-track ul + ul { display: none; }
}`;

export default function LogoCloud() {
  return (
    <section aria-labelledby="logos-title" className="d-logos">
      <style href="logo-cloud-3" precedence="default">
        {CSS}
      </style>
      <h2 id="logos-title" className="d-logos__title">
        Works with the databases you already use
      </h2>
      <div className="logo-cloud-mask min-w-0 overflow-hidden mask-[linear-gradient(to_right,transparent,black_12%,black_88%,transparent)]">
        <div className="logo-cloud-track flex w-max">
          {[0, 1, 2, 3].map((copy) => (
            <ul key={copy} aria-hidden={copy > 0 || undefined} className="m-0 flex shrink-0 list-none items-center p-0">
              {READY.map((name) => {
                const logo = DATABASE_LOGOS.find((l) => l.name === name);
                return (
                  <li
                    key={name}
                    className="flex shrink-0 items-center gap-2.5 px-5 text-lg font-medium tracking-tight whitespace-nowrap text-(--color-ink-2) transition-colors duration-200 hover:text-(--color-ink) sm:px-8"
                  >
                    {logo ? (
                      <svg viewBox="0 0 24 24" fill="currentColor" className="size-6" aria-hidden>
                        <path d={logo.path} />
                      </svg>
                    ) : (
                      <Database strokeWidth={1.75} className="size-6" aria-hidden />
                    )}
                    {name}
                  </li>
                );
              })}
            </ul>
          ))}
        </div>
      </div>
    </section>
  );
}
