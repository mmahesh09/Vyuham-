"use client";

import Link from "next/link";
import { useState } from "react";

import { cn } from "@/lib/utils";

import type { Plugin } from "./api";
import { isUsable, score } from "./filter";
import { PluginMark, STABILITY } from "./parts";

/**
 * Every plugin on one board: lit works today, dim is planned. It answers the search as you type.
 * Hidden from screen readers and the Tab key on purpose: Explore holds the same plugins as a real list.
 */
export function PluginBoard({ plugins, query }: { plugins: Plugin[]; query: string }) {
  const [over, setOver] = useState<Plugin | null>(null);
  const searching = query.trim() !== "";
  // Four cells each for what works today, first, so the board shows the split at a glance.
  const tiles = [...plugins].sort((a, b) => Number(isUsable(b)) - Number(isUsable(a)) || a.name.localeCompare(b.name));
  return (
    <div aria-hidden className="min-w-0" onMouseLeave={() => setOver(null)}>
      <ul className="grid grid-flow-row-dense grid-cols-7 gap-1.5 sm:grid-cols-11">
        {tiles.map((p) => {
          const hit = searching && score(p, query) > 0;
          const lit = isUsable(p);
          return (
            <li key={p.slug} className={cn(lit && "col-span-2 row-span-2")}>
              <Link
                href={`/hub/plugins/${p.slug}`}
                tabIndex={-1}
                prefetch={false}
                onMouseEnter={() => setOver(p)}
                className={cn(
                  "relative flex h-full items-center justify-center border transition-[color,background-color,border-color,opacity] duration-150",
                  lit ? "rounded-xl border-line-strong bg-surface-2 text-text hover:border-faint" : "aspect-square rounded-lg border-line bg-transparent text-faint/55 hover:text-text",
                  hit && "border-primary bg-primary/10 text-highlight",
                  searching && !hit && "opacity-25",
                )}
              >
                <PluginMark slug={p.slug} name={p.name} className={lit ? "size-9 text-[22px]" : "size-[18px] text-[12px]"} />
                {p.install && p.install.state !== "draft" && <span className={cn("absolute top-2 right-2 size-2 rounded-full", p.install.health === "failing" || p.install.state === "failed" ? "bg-destructive" : "bg-success")} />}
              </Link>
            </li>
          );
        })}
      </ul>
      <p className="mt-3 flex h-5 items-center gap-4 text-[12.5px] text-faint">
        {over ? (
          <span className="truncate">
            <span className="text-text">{over.name}</span> {STABILITY[over.status].label}
          </span>
        ) : (
          <>
            <span className="flex items-center gap-1.5">
              <span className="size-2.5 rounded-[3px] border border-line-strong bg-text" /> Works today
            </span>
            <span className="flex items-center gap-1.5">
              <span className="size-2.5 rounded-[3px] border border-line-strong" /> Planned
            </span>
          </>
        )}
      </p>
    </div>
  );
}
