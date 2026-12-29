"use client";

import { Search } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

import { useCatalog, type Plugin } from "./api";
import { PluginBoard } from "./board";
import { countByCategory, isUsable, select } from "./filter";
import { HubError, HubShell, InstallStatus, MoreLink, PluginAction, PluginMark, PluginTile, plural, StabilityBadge } from "./parts";

const SHOWN = 5;

function Results({ plugins, query }: { plugins: Plugin[]; query: string }) {
  const found = select(plugins, { q: query });
  const search = `/hub/explore?q=${encodeURIComponent(query.trim())}`;
  return (
    <div className="flex flex-col gap-1">
      <p role="status" className="sr-only">
        {found.length === 0 ? "No plugins found" : `${found.length} found`}
      </p>
      {found.length === 0 ? (
        <p className="py-2 text-[13px] text-muted">Nothing here goes by that name. Try the product&apos;s full name, or a word like storage.</p>
      ) : (
        <ul className="-mx-2">
          {found.slice(0, SHOWN).map((p) => (
            <li key={p.slug}>
              <Link href={`/hub/plugins/${p.slug}`} className="flex items-center gap-3 rounded-lg px-2 py-2 transition-colors hover:bg-surface-2">
                <PluginTile plugin={p} size="sm" />
                <span className="min-w-0 flex-1 truncate text-[13.5px] text-text">{p.name}</span>
                <StabilityBadge status={p.status} />
              </Link>
            </li>
          ))}
        </ul>
      )}
      {found.length > SHOWN && <MoreLink href={search}>See all {found.length}</MoreLink>}
    </div>
  );
}

function Heading({ title, more }: { title: string; more?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <h2 className="text-[17px] font-medium tracking-[-0.01em] text-text">{title}</h2>
      {more}
    </div>
  );
}

/** One large row per plugin that works today: there are few, so each can say what it does. */
function Ready({ plugin: p }: { plugin: Plugin }) {
  return (
    <li className="relative flex min-w-0 flex-col gap-5 bg-surface p-6 transition-colors duration-100 hover:bg-surface-2/60">
      <div className="flex items-start justify-between gap-3">
        <PluginTile plugin={p} size="lg" />
        <StabilityBadge status={p.status} />
      </div>
      <div className="flex-1">
        <h3 className="text-[19px] font-medium tracking-[-0.01em] text-text">
          <Link href={`/hub/plugins/${p.slug}`} className="outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset">
            {p.name}
          </Link>
        </h3>
        <p className="mt-1.5 max-w-[44ch] text-[13.5px] leading-relaxed text-muted">{p.description}</p>
      </div>
      <div className="flex min-h-7 items-center justify-between gap-3">
        <InstallStatus install={p.install} />
        <span className="relative">
          <PluginAction plugin={p} />
        </span>
      </div>
    </li>
  );
}

export function HubHome() {
  const router = useRouter();
  const catalog = useCatalog();
  const [query, setQuery] = useState("");
  const plugins = catalog.data?.plugins ?? [];
  const ready = plugins.filter(isUsable);
  const installed = plugins.filter((p) => p.install && p.install.state !== "draft");
  const asked = plugins.filter((p) => p.requested);
  const planned = plugins.length - ready.length;
  const find = (slug: string) => plugins.find((p) => p.slug === slug);
  const suggested = (catalog.data?.recommended ?? []).flatMap(({ slug, reason }) => (find(slug) ? [{ plugin: find(slug)!, reason }] : []));
  const wanted = (catalog.data?.most_requested ?? []).flatMap(({ slug, workspaces }) => (find(slug) ? [{ plugin: find(slug)!, workspaces }] : []));

  return (
    <HubShell className="gap-12">
      <section className="grid items-start gap-x-14 gap-y-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        <div className="flex flex-col gap-5 lg:pt-3">
          <div>
            <h1 className="text-[clamp(28px,3.4vw,40px)] leading-[1.08] font-medium tracking-[-0.03em] text-balance text-text">Connect the tools your data already lives in</h1>
            <p className="mt-3 max-w-[50ch] text-[14px] leading-relaxed text-muted">
              {catalog.data
                ? `${ready.length} work today. ${planned} more are planned, and you can ask for any of them.`
                : "See what works today, what is planned, and what each plugin can reach before you connect it."}
            </p>
          </div>
          <form
            role="search"
            onSubmit={(e) => {
              e.preventDefault();
              router.push(query.trim() ? `/hub/explore?q=${encodeURIComponent(query.trim())}` : "/hub/explore");
            }}
          >
            <label className="relative flex items-center">
              <span className="sr-only">Search the Hub</span>
              <Search className="pointer-events-none absolute left-4 size-[18px] text-faint" aria-hidden />
              <input
                type="search"
                name="q"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Postgres, Kafka, storage"
                autoComplete="off"
                className="h-12 w-full rounded-xl border border-line-strong bg-surface pr-4 pl-11 text-[16px] text-text outline-none placeholder:text-faint focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/25 [&::-webkit-search-cancel-button]:hidden"
              />
            </label>
          </form>
          {query.trim() && catalog.data ? <Results plugins={plugins} query={query} /> : <MoreLink href="/hub/explore">Browse everything</MoreLink>}
        </div>
        {catalog.data ? (
          <PluginBoard plugins={plugins} query={query} />
        ) : catalog.isPending ? (
          <Skeleton className="h-72 rounded-2xl" aria-label="Loading plugins" aria-busy="true" />
        ) : null}
      </section>

      {catalog.error && <HubError error={catalog.error} retry={() => void catalog.refetch()} />}

      {installed.length > 0 && (
        <section className="flex flex-col gap-4">
          <Heading title="In your workspace" more={<MoreLink href="/hub/installed">All installed</MoreLink>} />
          <ul className="flex flex-wrap gap-2.5">
            {installed.map((p) => (
              <li key={p.slug}>
                <Link href={`/hub/plugins/${p.slug}`} className="flex items-center gap-3 rounded-xl border border-line bg-surface py-2 pr-4 pl-2 transition-colors hover:border-line-strong">
                  <PluginTile plugin={p} size="sm" />
                  <span className="text-[13.5px] font-medium text-text">{p.name}</span>
                  <InstallStatus install={p.install} />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {suggested.length > 0 && (
        <section className="flex flex-col gap-3">
          <Heading title="Suggested for this workspace" />
          <ul className="flex flex-col border-t border-line">
            {suggested.map(({ plugin: p, reason }) => (
              <li key={p.slug} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line py-3">
                <PluginTile plugin={p} size="sm" />
                <span className="min-w-0 flex-1 basis-52 text-[13.5px]">
                  <Link href={`/hub/plugins/${p.slug}`} className="font-medium text-text hover:text-highlight">
                    {p.name}
                  </Link>
                  <span className="block text-[12.5px] text-muted">{reason}</span>
                </span>
                <PluginAction plugin={p} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {ready.length > 0 && (
        <section className="flex flex-col gap-4">
          <Heading title="Ready to connect" more={<MoreLink href="/hub/explore?status=available">Compare them</MoreLink>} />
          <ul className="grid gap-px overflow-hidden rounded-2xl border border-line bg-line sm:grid-cols-2 xl:grid-cols-4">
            {ready.map((p) => (
              <Ready key={p.slug} plugin={p} />
            ))}
          </ul>
        </section>
      )}

      {catalog.data && (
        <section className="flex flex-col gap-3">
          <Heading title="Browse by category" more={<MoreLink href="/hub/categories">All categories</MoreLink>} />
          <ul className="grid gap-x-10 sm:grid-cols-2 lg:grid-cols-3">
            {countByCategory(catalog.data.categories, plugins).map((c) => (
              <li key={c.id}>
                <Link href={`/hub/explore?category=${c.id}`} className="group flex items-baseline justify-between gap-4 border-b border-line py-2.5 text-[13.5px]">
                  <span className="truncate text-text transition-colors group-hover:text-highlight">{c.label}</span>
                  <span className="shrink-0 text-[12.5px] text-faint tabular-nums">{c.ready ? `${c.ready} of ${c.plugins.length} ready` : `${c.plugins.length} planned`}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {wanted.length > 0 && (
        <section className="flex flex-col gap-3">
          <Heading title="Most requested" />
          <ul className="grid gap-x-10 sm:grid-cols-2 lg:grid-cols-3">
            {wanted.map(({ plugin: p, workspaces }) => (
              <li key={p.slug}>
                <Link href={`/hub/plugins/${p.slug}`} className="flex items-baseline justify-between gap-4 border-b border-line py-2.5 text-[13.5px] text-text hover:text-highlight">
                  <span className="truncate">{p.name}</span>
                  <span className="shrink-0 text-[12.5px] text-faint tabular-nums">{plural(workspaces, "workspace")}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {asked.length > 0 && (
        <section className="flex flex-col gap-3">
          <Heading title="Your workspace asked for" />
          <ul className="flex flex-wrap gap-2">
            {asked.map((p) => (
              <li key={p.slug}>
                <Button variant="outline" nativeButton={false} render={<Link href={`/hub/plugins/${p.slug}`} />}>
                  <PluginMark slug={p.slug} name={p.name} className="size-4 text-[11px]" /> {p.name}
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </HubShell>
  );
}
