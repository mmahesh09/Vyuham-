import { PageContainer } from "@/components/app/page-container";
import { PageHeader } from "@/components/app/page-header";
import { Panel } from "@/components/app/panel";
import { RELEASES } from "@/content/releases";

const releaseDate = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** Release notes, newest first, from src/content/releases.ts (the same text as the GitHub releases). */
export function WhatsNewScreen() {
  return (
    <PageContainer width="narrow">
      <PageHeader title="What's new" description="Release notes for Vyuham, newest first." />
      {RELEASES.map((r) => (
        <Panel key={r.version} className="flex flex-col gap-6">
          <header className="flex flex-col gap-1.5">
            <p className="flex items-center gap-2 text-[12.5px] text-faint">
              <span className="rounded-md border border-line px-1.5 py-0.5 font-mono text-[11.5px] text-muted">v{r.version}</span>
              <time dateTime={r.date}>{releaseDate(r.date)}</time>
            </p>
            <h2 className="text-lg font-semibold tracking-tight text-text">{r.title}</h2>
            <p className="max-w-[68ch] text-[14px] leading-relaxed text-muted">{r.summary}</p>
          </header>
          {r.sections.map((s) => (
            <section key={s.title} className="flex flex-col gap-2 border-t border-line pt-5">
              <h3 className="text-[14px] font-medium text-text">{s.title}</h3>
              {s.body.map((p) => (
                <p key={p} className="max-w-[68ch] text-[13.5px] leading-relaxed text-muted">
                  {p}
                </p>
              ))}
            </section>
          ))}
        </Panel>
      ))}
    </PageContainer>
  );
}
