import { formatDistanceToNow } from "date-fns";
import type { Metadata } from "next";

import { SiteFooter } from "@/components/marketing/site-footer";
import { SiteHeader } from "@/components/marketing/site-header";
import { publicGet, type ComponentState, type StatusIncident, type StatusSummary } from "@/lib/public-api";
import { openGraph } from "@/lib/site";

export const revalidate = 60;

const TITLE = "System status";
const DESCRIPTION =
  "Live status of the Vyuham API, database, background jobs and file storage, with daily uptime history.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/status" },
  openGraph: openGraph("/status", TITLE, DESCRIPTION),
};

const DAYS = 90;
const STATE: Record<ComponentState, { label: string; banner: string }> = {
  operational: { label: "Operational", banner: "All systems operational" },
  maintenance: { label: "Maintenance", banner: "Scheduled maintenance in progress" },
  degraded: { label: "Degraded", banner: "Some systems are degraded" },
  major_outage: { label: "Outage", banner: "We're having an outage" },
};

function barColor(pct: number | undefined) {
  if (pct === undefined) return "bg-line";
  if (pct >= 99.5) return "bg-success";
  if (pct >= 95) return "bg-warning";
  return "bg-destructive";
}

function lastDays(n: number): string[] {
  const out: string[] = [];
  const today = new Date();
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - i));
    out.push(d.toISOString().slice(0, 10));
  }
  return out;
}

/** "100% over 20 days": the days we have checks for, not the 90 the chart has room for. */
function uptime(pct: number | null, measured: number) {
  return pct === null || measured === 0 ? "No data yet" : `${pct}% over ${measured} ${measured === 1 ? "day" : "days"}`;
}

function Incident({ inc }: { inc: StatusIncident }) {
  return (
    <li className="s-stack-sm">
      <p className="s-item">{inc.title}</p>
      <ol className="s-stack-sm border-l border-line pl-[var(--space-md)]">
        {inc.updates.map((u) => (
          <li key={u.id} className="s-stack-2xs">
            <p className="s-body">
              <span className="font-medium capitalize text-text">{u.status}</span>,{" "}
              <time dateTime={u.created_at}>{formatDistanceToNow(new Date(u.created_at), { addSuffix: true })}</time>
            </p>
            <p className="s-body">{u.message}</p>
          </li>
        ))}
      </ol>
    </li>
  );
}

export default async function StatusPage() {
  const s = await publicGet<StatusSummary>("/status", 60);
  const days = lastDays(DAYS);

  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader />
      <main className="flex-1">
        <header className="s-hero">
          <div className="s-container s-stack-lg">
            <h1 className="s-h1 s-h1--s">{s ? STATE[s.overall].banner : "We can’t reach our API right now"}</h1>
            <p className="s-lead" role="status">
              {s
                ? `Checked every minute, last ${formatDistanceToNow(new Date(s.updated_at), { addSuffix: true })}.`
                : "The status check itself failed, so the state below may be out of date."}
            </p>
          </div>
        </header>

        {!!s?.active_incidents.length && (
          <section aria-labelledby="ongoing" className="s-container s-rule s-pad-top s-stack-lg">
            <h2 id="ongoing" className="s-h2">
              Ongoing
            </h2>
            <ul className="s-stack-xl">
              {s.active_incidents.map((i) => (
                <Incident key={i.id} inc={i} />
              ))}
            </ul>
          </section>
        )}

        {s && (
          <section aria-label="Components" className="s-section--s">
            <div className="s-container">
              <ul className="s-rows">
                {s.components.map((c) => {
                  const measured = days.filter((d) => c.days[d] !== undefined).length;
                  return (
                    <li key={c.id} className="s-uptime">
                      <p className="s-rows__t">{c.name}</p>
                      <p className="s-uptime__state">{STATE[c.state].label}</p>
                      <div className="s-uptime__bars" role="img" aria-label={`${c.name} uptime: ${uptime(c.uptime_90d, measured)}${measured < DAYS ? `. No data for the other ${DAYS - measured} of the last ${DAYS} days` : ""}`}>
                        {days.map((d) => {
                          const pct = c.days[d];
                          return (
                            <span key={d} title={`${d}: ${pct === undefined ? "No data" : `${pct}% up`}`} className={barColor(pct)} />
                          );
                        })}
                      </div>
                      <p className="s-uptime__axis">
                        <span>{DAYS} days ago</span>
                        <span className="s-num">{uptime(c.uptime_90d, measured)}</span>
                        <span>Today</span>
                      </p>
                    </li>
                  );
                })}
              </ul>
              {s.components.some((c) => days.some((d) => c.days[d] === undefined)) && (
                <p className="s-uptime__key">
                  <span aria-hidden className="bg-line" /> No data
                </p>
              )}
            </div>
          </section>
        )}

        <section aria-labelledby="past" className="s-container s-rule s-pad-top s-pad-bottom s-stack-lg">
          <h2 id="past" className="s-h2">
            Past 14 days
          </h2>
          {s?.recent_incidents.length ? (
            <ul className="s-stack-xl">
              {s.recent_incidents.map((i) => (
                <Incident key={i.id} inc={i} />
              ))}
            </ul>
          ) : (
            <p className="s-body">No incidents reported.</p>
          )}
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
