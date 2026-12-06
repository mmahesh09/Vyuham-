import { ArrowRight, Download, Link2Off, Lock, ShieldCheck } from "lucide-react";
import { TrackedLink } from "@/components/marketing/tracked-link";

import { card, container, h2 } from "@/components/marketing/tokens";

/** The one primary action across the site: a free account. Same words everywhere, so the next step never changes. */
export function PrimaryCta({ children = "Start free", place = "cta" }: { children?: React.ReactNode; place?: string }) {
  return (
    <TrackedLink place={place} href="/signup" className="btn-primary inline-flex h-11 items-center gap-2 px-5 text-[15px] font-medium">
      {children}
      <ArrowRight className="size-4" aria-hidden />
    </TrackedLink>
  );
}

/** The low-commitment path: the sample-data demo, no account. */
export function SecondaryCta({ children = "Try it with sample data", place = "cta" }: { children?: React.ReactNode; place?: string }) {
  return (
    <TrackedLink place={place} href="/try" className="btn-ghost inline-flex h-11 items-center gap-1.5 px-5 text-[15px] font-medium">
      {children}
    </TrackedLink>
  );
}

/** Both actions plus one line of reassurance. */
export function CtaRow({ note = "Free during the beta. No card needed.", className = "" }: { note?: string; className?: string }) {
  return (
    <div className={`flex flex-col items-start gap-4 ${className}`}>
      <div className="flex flex-wrap items-center gap-3">
        <PrimaryCta />
        <SecondaryCta />
      </div>
      <p className="text-[14px] text-faint">{note}</p>
    </div>
  );
}

/** Data-handling facts, each backed by a real setting or endpoint. Shown next to the final ask. */
const TRUST = [
  { icon: Lock, text: "Databases are read in read-only sessions, and every query has a time limit" },
  { icon: ShieldCheck, text: "Masking and access rules are applied inside the query engine" },
  { icon: Link2Off, text: "Nothing is public until you create a share link, and you can switch it off" },
  { icon: Download, text: "Download your data or delete your workspace from your profile" },
];

/**
 * The page's closing ask, shared by the homepage and the blog: one centred panel lit from below, with the line,
 * both actions and the data-handling facts.
 */
export function ClosingCta({ id = "closing-cta" }: { id?: string }) {
  return (
    <section aria-labelledby={id} className="pb-[clamp(64px,8vw,112px)]">
      <div className={container}>
        <div className={`${card} relative isolate flex flex-col items-center gap-10 overflow-hidden px-[clamp(24px,5vw,64px)] pb-10 pt-[clamp(56px,7vw,96px)] text-center`}>
          <div className="cta-glow" aria-hidden />
          <div className="flex max-w-[640px] flex-col items-center gap-5">
            <h2 id={id} className={h2}>
              Start with a file you already have.
            </h2>
            <p className="max-w-[52ch] text-[16px] leading-[1.6] text-muted">
              Create a free account, upload a file or connect a database, and get your first answer in minutes. Your first
              pipeline can run the same day. No card needed.
            </p>
            <div className="mt-2 flex flex-wrap justify-center gap-2.5">
              <PrimaryCta place="closing" />
              <SecondaryCta place="closing" />
            </div>
          </div>
          <ul
            aria-label="How your data is handled"
            className="grid w-full gap-x-8 gap-y-3 border-t border-white/10 pt-6 text-left text-[13.5px] text-text/75 sm:grid-cols-2 lg:grid-cols-4"
          >
            {TRUST.map(({ icon: Icon, text }) => (
              <li key={text} className="flex items-start gap-2.5">
                <Icon className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
                {text}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
