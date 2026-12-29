"use client";

import Link from "next/link";

import { cn } from "@/lib/utils";

import type { Category, Plugin } from "./api";
import { isUsable } from "./filter";
import { InstallStatus, PluginAction, PluginTile, StabilityBadge } from "./parts";

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11.5px] text-faint">{label}</dt>
      <dd className="truncate text-[12.5px] text-muted">{children}</dd>
    </div>
  );
}

/** A plugin that works today, with everything you'd check before connecting it. */
export function PluginCard({ plugin: p, categories }: { plugin: Plugin; categories: Category[] }) {
  return (
    <li className="group relative flex min-w-0 flex-col rounded-2xl border border-line bg-surface transition-colors duration-100 focus-within:border-line-strong hover:border-line-strong">
      <div className="flex flex-1 flex-col gap-3.5 p-5">
        <div className="flex items-start justify-between gap-3">
          <PluginTile plugin={p} />
          <StabilityBadge status={p.status} />
        </div>
        <div>
          <h3 className="text-[15px] font-medium text-text">
            {/* The whole card opens the plugin; the buttons sit above this link. */}
            <Link href={`/hub/plugins/${p.slug}`} className="outline-none after:absolute after:inset-0 after:rounded-2xl focus-visible:after:ring-2 focus-visible:after:ring-ring">
              {p.name}
            </Link>
          </h3>
          <p className="mt-1 text-[13px] leading-relaxed text-muted">{p.description}</p>
        </div>
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 border-t border-line px-5 py-4">
        <Fact label="Category">{categories.find((c) => c.id === p.category)?.label ?? p.category}</Fact>
        <Fact label="Publisher">{p.publisher}</Fact>
        <Fact label="Version">
          <span className="font-mono text-[12px]">{p.version}</span>, {p.compatible ? "works with yours" : "not for your version"}
        </Fact>
        <Fact label="License">{p.license}</Fact>
      </dl>
      <div className="flex min-h-13 items-center justify-between gap-3 border-t border-line px-5 py-2.5">
        <InstallStatus install={p.install} />
        <span className="relative">
          <PluginAction plugin={p} />
        </span>
      </div>
    </li>
  );
}

/** Something people can ask for: one line, because there is nothing to install or compare yet. */
export function PlannedRow({ plugin: p }: { plugin: Plugin }) {
  return (
    <li className="relative flex min-w-0 items-center gap-3 border-b border-line py-3">
      <PluginTile plugin={p} size="sm" />
      <div className="min-w-0 flex-1">
        <h3 className="truncate text-[13.5px] font-medium text-text">
          <Link href={`/hub/plugins/${p.slug}`} className="outline-none after:absolute after:inset-0 after:rounded-lg focus-visible:after:ring-2 focus-visible:after:ring-ring">
            {p.name}
          </Link>
        </h3>
        <p className="truncate text-[12.5px] text-faint" title={p.description}>
          {p.description}
        </p>
      </div>
      <span className="relative shrink-0">
        <PluginAction plugin={p} />
      </span>
    </li>
  );
}

/** What works today as cards, what is planned as rows below, so the two never look alike. */
export function PluginList({
  plugins,
  categories,
  compact,
}: {
  plugins: Plugin[];
  categories: Category[];
  /** Beside a group title: fewer columns, and the group already has a heading. */
  compact?: boolean;
}) {
  const ready = plugins.filter(isUsable);
  const planned = plugins.filter((p) => !isUsable(p));
  return (
    <div className={cn("flex min-w-0 flex-col", compact ? "gap-6" : "gap-8")}>
      {ready.length > 0 && (
        <section aria-label="Works today" className="flex flex-col gap-3">
          <h2 className={cn("type-section text-text", compact && "sr-only")}>
            Works today <span className="font-mono text-[12px] text-faint">{ready.length}</span>
          </h2>
          <ul className={cn("grid gap-4 sm:grid-cols-2 xl:grid-cols-3", !compact && "2xl:grid-cols-4")}>
            {ready.map((p) => (
              <PluginCard key={p.slug} plugin={p} categories={categories} />
            ))}
          </ul>
        </section>
      )}
      {planned.length > 0 && (
        <section aria-label="Planned">
          <h2 className="type-section text-text">
            Planned <span className="font-mono text-[12px] text-faint">{planned.length}</span>
          </h2>
          {!compact && <p className="mt-0.5 text-[13px] text-muted">Not built yet. Requests help decide what comes next.</p>}
          <ul className="mt-1 grid gap-x-8 md:grid-cols-2 xl:grid-cols-3">
            {planned.map((p) => (
              <PlannedRow key={p.slug} plugin={p} />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
