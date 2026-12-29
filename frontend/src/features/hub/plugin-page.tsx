"use client";

import { ArrowUpRight, Check, Minus } from "lucide-react";
import Link from "next/link";

import { InlineAlert } from "@/components/app/inline-alert";
import { PageHeader } from "@/components/app/page-header";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ApiError } from "@/lib/api/client";
import { cn } from "@/lib/utils";

import { AccessMap } from "./access-map";
import { useCatalog, usePlugin, type PluginDetail } from "./api";
import { isUsable } from "./filter";
import { HubError, HubShell, InstallStatus, PluginAction, PluginTile, STABILITY, StabilityBadge } from "./parts";
import { Section } from "./section";

const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

function Facts({ plugin: p }: { plugin: PluginDetail }) {
  const catalog = useCatalog();
  const label = (id: string) => catalog.data?.categories.find((c) => c.id === id)?.label ?? id;
  const m = p.manifest;
  const rows: [string, React.ReactNode][] = [
    ["Status", STABILITY[p.status].means],
    ...(m
      ? ([
          ["Version", <span key="v" className="font-mono text-[12.5px]">{p.version}</span>],
          ["Publisher", p.publisher],
          ["License", p.license],
          ["Works with", m.maximum_vyuham_version ? `Vyuham ${m.minimum_vyuham_version} to ${m.maximum_vyuham_version}` : `Vyuham ${m.minimum_vyuham_version} and newer`],
          ["First released", p.released && day(p.released)],
        ] as [string, React.ReactNode][])
      : []),
    [
      "Categories",
      <span key="c" className="flex flex-wrap gap-x-3 gap-y-1">
        {[p.category, ...p.more_categories].map((c) => (
          <Link key={c} href={`/hub/explore?category=${c}`} className="underline decoration-line-strong underline-offset-4 hover:text-text">
            {label(c)}
          </Link>
        ))}
      </span>,
    ],
  ];
  return (
    <aside className="flex flex-col gap-4 lg:sticky lg:top-20 lg:self-start">
      <dl className="border-t border-line">
        {rows.map(([term, value]) => (
          <div key={term} className="grid grid-cols-[108px_minmax(0,1fr)] gap-3 border-b border-line py-2.5 text-[13px]">
            <dt className="text-faint">{term}</dt>
            <dd className="text-muted">{value}</dd>
          </div>
        ))}
      </dl>
      {p.documentation_url && (
        <a href={p.documentation_url} target="_blank" rel="noopener noreferrer" className="flex w-fit items-center gap-1 text-[13px] text-highlight underline-offset-4 hover:underline">
          {p.name} documentation <ArrowUpRight className="size-3.5" aria-hidden />
          <span className="sr-only">(opens in a new tab)</span>
        </a>
      )}
    </aside>
  );
}

function Body({ plugin: p }: { plugin: PluginDetail }) {
  return (
    <div className="grid gap-x-14 gap-y-10 lg:grid-cols-[minmax(0,1fr)_300px]">
      <div className="flex min-w-0 flex-col gap-11">
        {!isUsable(p) && (
          <div className="flex flex-col gap-3 rounded-2xl border border-dashed border-line-strong p-6">
            <h2 className="text-[17px] font-medium tracking-[-0.01em] text-text">This isn&apos;t built yet</h2>
            <p className="max-w-[60ch] text-[13.5px] leading-relaxed text-muted">
              There is nothing to install. Ask for it, and your workspace counts towards what we build next. What it will be able to reach is listed here before you can connect it.
            </p>
          </div>
        )}
        {p.blocked && <InlineAlert>Vyuham stopped this plugin: {p.blocked}</InlineAlert>}
        {p.today && <InlineAlert tone="info">{p.today}</InlineAlert>}
        {p.permissions.length > 0 && (
          <Section title="What it can reach" note="Everything this plugin is allowed to do. Nothing outside this list.">
            <AccessMap plugin={p} />
          </Section>
        )}
        {p.capabilities.length > 0 && (
          <Section title="What it does">
            <ul className="grid gap-x-10 sm:grid-cols-2">
              {p.capabilities.map((c) => (
                <li key={c.id} className="flex items-center gap-2.5 border-b border-line py-2.5 text-[13.5px]">
                  {c.supported ? <Check className="size-4 text-success" aria-hidden /> : <Minus className="size-4 text-faint" aria-hidden />}
                  <span className={cn(c.supported ? "text-text" : "text-faint")}>{c.label}</span>
                  {!c.supported && <span className="ml-auto text-[12px] text-faint">Not supported</span>}
                </li>
              ))}
            </ul>
          </Section>
        )}
        {p.manifest && (
          <>
            <Section title="Before you connect">
              <ol className="flex flex-col">
                {p.manifest.installation_instructions.map((step, i) => (
                  <li key={step} className="grid grid-cols-[28px_minmax(0,1fr)] border-b border-line py-3 text-[13.5px] leading-relaxed text-muted">
                    <span className="font-mono text-[12.5px] text-faint">{i + 1}</span>
                    {step}
                  </li>
                ))}
              </ol>
            </Section>
            <Section title="Changes">
              <ul className="flex flex-col gap-4">
                {p.manifest.changelog.map((c) => (
                  <li key={c.version} className="grid gap-x-6 gap-y-1 text-[13.5px] sm:grid-cols-[120px_minmax(0,1fr)]">
                    <span>
                      <span className="font-mono text-[12.5px] text-text">{c.version}</span>
                      <span className="block text-[12.5px] text-faint">{day(c.date)}</span>
                    </span>
                    <ul className="text-muted">
                      {c.changes.map((t) => (
                        <li key={t}>{t}</li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            </Section>
          </>
        )}
      </div>
      <Facts plugin={p} />
    </div>
  );
}

export function PluginPage({ slug }: { slug: string }) {
  const query = usePlugin(slug);
  const p = query.data;
  const unknown = query.error instanceof ApiError && query.error.message === "Plugin not found";
  return (
    <HubShell className="gap-9">
      {query.isPending && (
        <div className="flex flex-col gap-6" aria-busy="true" aria-label="Loading plugin">
          <Skeleton className="h-16 w-80 max-w-full rounded-xl" />
          <Skeleton className="h-72 rounded-2xl" />
        </div>
      )}
      {unknown ? (
        <div className="flex flex-col items-start gap-3">
          <PageHeader title="We don't have that plugin" crumb="Not found" description="It may have been renamed or removed." />
          <Button variant="outline" size="sm" nativeButton={false} render={<Link href="/hub/explore" />}>
            Explore the Hub
          </Button>
        </div>
      ) : (
        query.error && <HubError error={query.error} retry={() => void query.refetch()} />
      )}
      {p && (
        <>
          <PageHeader
            crumb={p.name}
            back={{ href: "/hub/explore", label: "Explore" }}
            title={
              <span className="flex min-w-0 items-center gap-4">
                <PluginTile plugin={p} size="lg" />
                <span className="min-w-0">
                  <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <h1 className="text-[26px] leading-tight font-medium tracking-[-0.02em] text-text">{p.name}</h1>
                    <StabilityBadge status={p.status} />
                  </span>
                  <span className="mt-0.5 block text-[13.5px] text-muted">{p.description}</span>
                </span>
              </span>
            }
            actions={
              <>
                {isUsable(p) && <InstallStatus install={p.install} className="mr-2" />}
                <PluginAction plugin={p} size="default" />
              </>
            }
          />
          <Body plugin={p} />
        </>
      )}
    </HubShell>
  );
}
