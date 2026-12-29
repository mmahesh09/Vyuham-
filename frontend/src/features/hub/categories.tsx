"use client";

import Link from "next/link";

import { PageHeader } from "@/components/app/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

import { useCatalog } from "./api";
import { countByCategory, inCategory, isUsable } from "./filter";
import { CardsSkeleton } from "./explore";
import { HubError, HubShell, PluginMark } from "./parts";
import { PluginList } from "./plugin-list";

const MARKS = 14;

/** Each category as one wide row with its marks: lit works today, dim is planned. */
export function Categories() {
  const catalog = useCatalog();
  return (
    <HubShell>
      <PageHeader title="Categories" crumb="Categories" description="A plugin can sit in more than one. Kafka is both streaming and Apache." />
      {catalog.error && <HubError error={catalog.error} retry={() => void catalog.refetch()} />}
      {catalog.isPending && (
        <div className="flex flex-col gap-2" aria-busy="true" aria-label="Loading categories">
          {Array.from({ length: 8 }, (_, i) => (
            <Skeleton key={i} className="h-16 rounded-xl" />
          ))}
        </div>
      )}
      {catalog.data && (
        <ul className="border-t border-line">
          {countByCategory(catalog.data.categories, catalog.data.plugins).map((c) => (
            <li key={c.id} className="border-b border-line">
              <Link
                href={`/hub/explore?category=${c.id}`}
                className="group grid items-center gap-x-8 gap-y-3 py-4 md:grid-cols-[minmax(0,240px)_minmax(0,1fr)_auto]"
              >
                <span className="text-[16px] font-medium tracking-[-0.01em] text-text transition-colors group-hover:text-highlight">{c.label}</span>
                <span className="flex flex-wrap items-center gap-x-4 gap-y-2" aria-hidden>
                  {c.plugins.slice(0, MARKS).map((p) => (
                    <PluginMark key={p.slug} slug={p.slug} name={p.name} className={cn("size-[18px] text-[12px]", isUsable(p) ? "text-text" : "text-faint/60")} />
                  ))}
                  {c.plugins.length > MARKS && <span className="text-[12px] text-faint">+{c.plugins.length - MARKS}</span>}
                </span>
                <span className="text-[12.5px] text-faint tabular-nums md:text-right">
                  {c.ready ? `${c.ready} ready, ${c.plugins.length - c.ready} planned` : `${c.plugins.length} planned`}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </HubShell>
  );
}

const FAMILIES = [
  { id: "aws", label: "Amazon Web Services", has: (slug: string) => slug.startsWith("aws-") || slug === "redshift" },
  { id: "google", label: "Google Cloud", has: (slug: string) => slug.startsWith("google-") || slug === "bigquery" },
  { id: "azure", label: "Microsoft Azure", has: (slug: string) => slug.startsWith("azure-") },
];

/** The same plugins, arranged by whose systems they connect to. */
export function Integrations() {
  const catalog = useCatalog();
  const plugins = catalog.data?.plugins.filter((p) => !inCategory(p, "custom")) ?? [];
  const cloud = plugins.filter((p) => FAMILIES.some((f) => f.has(p.slug)));
  const apache = plugins.filter((p) => inCategory(p, "apache"));
  const groups = [
    { id: "everyday", label: "Databases and tools", plugins: plugins.filter((p) => !cloud.includes(p) && !apache.includes(p)) },
    ...FAMILIES.map((f) => ({ ...f, plugins: plugins.filter((p) => f.has(p.slug)) })),
    { id: "apache", label: "Apache", plugins: apache },
  ].filter((g) => g.plugins.length > 0);
  return (
    <HubShell className="gap-10">
      <PageHeader title="Integrations" crumb="Integrations" description="The systems you already run, grouped by who makes them." />
      {catalog.error && <HubError error={catalog.error} retry={() => void catalog.refetch()} />}
      {catalog.isPending && <CardsSkeleton />}
      {groups.map((g) => (
        <section key={g.id} aria-labelledby={`group-${g.id}`} className="grid gap-x-10 gap-y-4 border-t border-line pt-6 lg:grid-cols-[200px_minmax(0,1fr)]">
          <h2 id={`group-${g.id}`} className="text-[17px] font-medium tracking-[-0.01em] text-text lg:sticky lg:top-20 lg:self-start">
            {g.label}
          </h2>
          <PluginList plugins={g.plugins} categories={catalog.data?.categories ?? []} compact />
        </section>
      ))}
    </HubShell>
  );
}
