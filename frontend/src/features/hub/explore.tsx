"use client";

import { SearchX } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

import { EmptyState } from "@/components/app/empty-state";
import { Facet, FilterBar } from "@/components/app/filter-bar";
import { PageHeader } from "@/components/app/page-header";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

import { useCatalog, type Stability } from "./api";
import { countByCategory, isUsable, select } from "./filter";
import { HubError, HubShell, STABILITY } from "./parts";
import { PluginList } from "./plugin-list";

type StatusFilter = Stability | "available";
const STATUSES: StatusFilter[] = ["available", "production", "beta", "experimental", "planned"];
const statusLabel = (s: StatusFilter) => (s === "available" ? "Works today" : STABILITY[s].label);

export function CardsSkeleton() {
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-busy="true" aria-label="Loading plugins">
      {Array.from({ length: 6 }, (_, i) => (
        <Skeleton key={i} className="h-64 rounded-2xl" />
      ))}
    </div>
  );
}

/** Every plugin, with the search and filters kept in the address so a view can be shared. */
export function Explore() {
  const router = useRouter();
  const params = useSearchParams();
  const catalog = useCatalog();
  const [q, setQ] = useState(params.get("q") ?? "");
  const [category, setCategory] = useState<string | null>(params.get("category"));
  const asked = params.get("status") as StatusFilter | null;
  const [status, setStatus] = useState<StatusFilter | null>(asked && STATUSES.includes(asked) ? asked : null);

  useEffect(() => {
    const next = new URLSearchParams();
    if (q.trim()) next.set("q", q.trim());
    if (category) next.set("category", category);
    if (status) next.set("status", status);
    const query = next.toString();
    if (query === params.toString()) return;
    const wait = setTimeout(() => router.replace(query ? `/hub/explore?${query}` : "/hub/explore", { scroll: false }), 200);
    return () => clearTimeout(wait);
  }, [q, category, status, params, router]);

  const plugins = catalog.data?.plugins ?? [];
  const shown = select(plugins, { q, category, status });
  const clear = () => {
    setQ("");
    setCategory(null);
    setStatus(null);
  };

  return (
    <HubShell>
      <PageHeader title="Explore" crumb="Explore" description="Every plugin in the Hub, and exactly how far along each one is." />
      <FilterBar
        search={q}
        onSearch={setQ}
        placeholder="Search plugins"
        onClear={q || category || status ? clear : undefined}
        trailing={
          <span role="status" className="text-[12.5px] text-faint tabular-nums">
            {catalog.data && `${shown.length} of ${plugins.length}`}
          </span>
        }
      >
        <Facet
          label="Category"
          value={category}
          onChange={setCategory}
          options={countByCategory(catalog.data?.categories ?? [], plugins).map((c) => ({ value: c.id, label: c.label, count: c.plugins.length }))}
        />
        <Facet
          label="Status"
          value={status}
          onChange={setStatus}
          options={STATUSES.map((s) => ({ value: s, label: statusLabel(s), count: plugins.filter((p) => (s === "available" ? isUsable(p) : p.status === s)).length })).filter((o) => o.count > 0)}
        />
      </FilterBar>
      {catalog.error && <HubError error={catalog.error} retry={() => void catalog.refetch()} />}
      {catalog.isPending && <CardsSkeleton />}
      {catalog.data && shown.length === 0 && (
        <EmptyState
          icon={<SearchX aria-hidden />}
          title="No plugins match"
          description="Try another name, or clear the filters to see everything."
          action={
            <Button variant="outline" size="sm" onClick={clear}>
              Clear filters
            </Button>
          }
        />
      )}
      {catalog.data && shown.length > 0 && <PluginList plugins={shown} categories={catalog.data.categories} />}
    </HubShell>
  );
}
