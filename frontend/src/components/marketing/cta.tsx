import { ArrowRight, Download, Link2Off, Lock, ShieldCheck } from "lucide-react";
import Link from "next/link";

import { container, delay } from "@/components/marketing/tokens";
import { DotPattern } from "@/components/ui/dot-pattern";

/** The one primary action across the site: a free account. Same words everywhere, so the next step never changes. */
export function PrimaryCta({ children = "Start free" }: { children?: React.ReactNode }) {
  return (
    <Link href="/signup" className="btn-primary inline-flex h-12 items-center gap-2 rounded-md px-6 text-[15px] font-semibold">
      {children}
      <ArrowRight className="size-4" strokeWidth={1.5} aria-hidden />
    </Link>
  );
}

/** The low-commitment path: the sample-data demo, no account. */
export function SecondaryCta({ children = "Try it with sample data" }: { children?: React.ReactNode }) {
  return (
    <Link href="/try" className="btn-ghost inline-flex h-12 items-center gap-1.5 rounded-md px-6 text-[15px] font-semibold">
      {children}
    </Link>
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
 * The page's closing ask, shared by the homepage and the blog: a two-tone line, both actions, and the
 * data-handling facts, over a dot texture that fades in from the corner.
 */
export function ClosingCta({ id = "closing-cta" }: { id?: string }) {
  return (
    <section aria-labelledby={id} className="pb-[clamp(56px,8vw,96px)]">
      <div className={container}>
        <div className="relative isolate flex flex-col items-start overflow-hidden border-t border-line-strong pt-[clamp(56px,8vw,112px)]">
          <DotPattern
            width={22}
            height={22}
            cr={1}
            className="-z-10 text-line-strong [mask-image:radial-gradient(70%_90%_at_100%_100%,#000_10%,transparent_70%)]"
          />
          <h2 id={id} data-animate className="max-w-[14ch] text-balance text-[clamp(40px,6.4vw,96px)] font-semibold leading-[0.95] tracking-[-0.05em]">
            <span className="text-white">Start with a file you already have.</span>
          </h2>
          <p data-animate style={delay(80)} className="mt-6 max-w-[50ch] text-[17px] leading-relaxed text-muted">
            Create a free account, upload a file or connect a database, and get your first answer in minutes. Your first
            pipeline can run the same day. No card needed.
          </p>
          <div data-animate className="mt-10 flex flex-wrap gap-3" style={delay(160)}>
            <PrimaryCta />
            <SecondaryCta />
          </div>
          <ul
            data-animate
            style={delay(240)}
            aria-label="How your data is handled"
            className="mt-12 grid max-w-[880px] gap-x-8 gap-y-3 pb-16 text-[14px] text-muted sm:grid-cols-2"
          >
            {TRUST.map(({ icon: Icon, text }) => (
              <li key={text} className="flex items-start gap-2.5">
                <Icon className="mt-0.5 size-4 shrink-0 text-faint" strokeWidth={1.5} aria-hidden />
                {text}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
