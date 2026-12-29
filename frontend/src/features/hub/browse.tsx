"use client";

import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { Confirm } from "@/components/app/confirm";
import { InlineAlert } from "@/components/app/inline-alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

import { pressButton, useBrowse, type Imported, type Installation, type Open } from "./api";

type Place = Open & { label: string };

const DATE = /^\d{4}-\d\d-\d\dT/;
function show(v: unknown): string {
  if (v === null || v === undefined || v === "") return "–";
  if (typeof v === "number") return v.toLocaleString();
  if (typeof v === "string" && DATE.test(v) && !Number.isNaN(Date.parse(v))) return new Date(v).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
  return typeof v === "object" ? JSON.stringify(v) : String(v);
}

/** One screen for every plugin: lists, what is inside each row, and the buttons the plugin offers. */
export function Browse({ installation: i }: { installation: Installation }) {
  const starts = i.actions.filter((a) => a.opens && a.allowed);
  const [path, setPath] = useState<Place[]>(() => (i.home ? [{ action: i.home, params: {}, label: starts.find((a) => a.name === i.home)?.label ?? i.name }] : []));
  const [asking, setAsking] = useState<(Open & { label: string; confirm: string }) | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [said, setSaid] = useState<{ error?: string; message?: string; imported?: Imported } | null>(null);
  const here = path.at(-1) ?? null;
  const rows = useBrowse(i.slug, here && { action: here.action, params: here.params });
  const table = rows.data;

  const go = (next: Place[]) => {
    setSaid(null);
    setPath(next);
  };
  const press = async (b: Open, key: string) => {
    setBusy(key);
    setSaid(null);
    try {
      const { imported, message } = await pressButton(i.slug, b);
      setSaid({ imported, message: message ?? undefined });
      if (!imported) void rows.refetch();
    } catch (e) {
      setSaid({ error: (e as Error).message });
    } finally {
      setBusy(null);
    }
  };

  if (!here) return null;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav aria-label="Where you are" className="flex min-w-0 flex-wrap items-center gap-1 text-[13px]">
          {path.map((p, n) => (
            <span key={n} className="flex min-w-0 items-center gap-1">
              {n > 0 && <ChevronRight className="size-3.5 text-faint" aria-hidden />}
              {n === path.length - 1 ? (
                <span aria-current="page" className="truncate font-medium text-text">{table?.title && n > 0 ? table.title : p.label}</span>
              ) : (
                <button type="button" onClick={() => go(path.slice(0, n + 1))} className="truncate rounded text-muted hover:text-text">
                  {p.label}
                </button>
              )}
            </span>
          ))}
        </nav>
        {starts.length > 1 && (
          <span className="flex gap-1.5">
            {starts.map((a) => (
              <Button key={a.name} size="sm" variant={path[0].action === a.name ? "secondary" : "ghost"} aria-pressed={path[0].action === a.name} onClick={() => go([{ action: a.name, params: {}, label: a.label }])}>
                {a.label}
              </Button>
            ))}
          </span>
        )}
      </div>
      <div role="status" className="empty:hidden">
        {said?.message && <InlineAlert tone="info">{said.message}</InlineAlert>}
        {said?.imported && (
          <InlineAlert
            tone="info"
            action={
              <Button size="sm" variant="outline" nativeButton={false} render={<Link href={`/data/${said.imported.dataset_id}`} />}>
                Open dataset
              </Button>
            }
          >
            Imported {said.imported.rows.toLocaleString()} rows as “{said.imported.name}”.{said.imported.truncated && " It reached the row limit, so the rest was left out."}
          </InlineAlert>
        )}
      </div>
      {said?.error && <InlineAlert>{said.error}</InlineAlert>}
      {rows.isPending && <Skeleton className="h-56 rounded-2xl" aria-busy="true" aria-label={`Asking ${i.name}`} />}
      {rows.error && (
        <InlineAlert action={<Button size="sm" variant="outline" onClick={() => void rows.refetch()}>Try again</Button>}>{rows.error.message}</InlineAlert>
      )}
      {table && table.rows.length === 0 && <p className="rounded-2xl border border-dashed border-line-strong px-5 py-10 text-center text-[13.5px] text-muted">{table.empty}</p>}
      {table && table.rows.length > 0 && (
        <div className="overflow-x-auto rounded-2xl border border-line bg-surface" tabIndex={0} role="region" aria-label={table.title}>
          <table className="w-full text-left text-[13px]">
            <thead className="border-b border-line text-[12.5px] text-faint">
              <tr>
                {table.columns.map((c) => (
                  <th key={c.id} scope="col" className={cn("px-4 py-2.5 font-medium whitespace-nowrap", c.numeric && "text-right")}>{c.label}</th>
                ))}
                {table.rows.some((r) => r.buttons.length > 0) && <th scope="col"><span className="sr-only">Actions</span></th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {table.rows.map((r, n) => {
                const first = show(r.cells[table.columns[0].id]);
                return (
                  <tr key={n} className="hover:bg-surface-2">
                    {table.columns.map((c, k) => (
                      <td key={c.id} className={cn("max-w-[420px] truncate px-4 py-2.5", c.numeric ? "text-right tabular-nums" : k === 0 ? "text-text" : "text-muted")} title={show(r.cells[c.id])}>
                        {k === 0 && r.open ? (
                          <button type="button" onClick={() => go([...path, { ...r.open!, label: first }])} className="max-w-full truncate rounded text-left font-medium text-text underline decoration-line-strong underline-offset-4 hover:text-highlight">
                            {first}
                          </button>
                        ) : (
                          show(r.cells[c.id])
                        )}
                      </td>
                    ))}
                    {r.buttons.length > 0 && (
                      <td className="px-4 py-1.5 text-right whitespace-nowrap">
                        {r.buttons.map((b) => {
                          const key = `${n}-${b.label}`;
                          return (
                            <Button key={key} size="sm" variant="outline" className="ml-1.5" disabled={busy !== null} aria-label={`${b.label}: ${first}`} onClick={() => (b.confirm ? setAsking({ ...b, confirm: b.confirm }) : void press(b, key))}>
                              {busy === key ? "Working…" : b.label}
                            </Button>
                          );
                        })}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {table && (table.note || table.next) && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="max-w-[70ch] text-[12.5px] text-faint">{table.note}</p>
          {table.next && (
            <Button size="sm" variant="outline" onClick={() => go([...path, { ...table.next!, label: table.next!.action === here.action ? "Next page" : (i.actions.find((a) => a.name === table.next!.action)?.label ?? "More") }])}>
              {table.next.action === here.action ? "Next page" : (i.actions.find((a) => a.name === table.next!.action)?.label ?? "More")}
            </Button>
          )}
        </div>
      )}
      <Confirm open={asking !== null} title={asking?.label ?? ""} action={asking?.label ?? ""} onClose={() => setAsking(null)} onConfirm={() => asking && void press(asking, "asked")}>
        {asking?.confirm}
      </Confirm>
    </div>
  );
}
