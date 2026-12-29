"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { InlineAlert } from "@/components/app/inline-alert";
import { PageContainer } from "@/components/app/page-container";
import { PageHeader } from "@/components/app/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import type { Submission } from "@/features/hub/developers";
import { api } from "@/lib/api/client";

import { AdminNav } from "./admin-nav";
import { ago } from "./parts";

type Staff = {
  submissions: (Submission & { publisher: string; publisher_approved: boolean; manifest: Record<string, unknown>; advice: string[] })[];
  publishers: { id: string; slug: string; name: string; website: string | null; approved: boolean; suspended: boolean; created_at: string }[];
  plugins: { slug: string; name: string; publisher: string; builtin: boolean; status: string; listed: boolean; version: string | null; blocked: string | null; installed: number; failed: number; requests: number }[];
  failures: { plugin: string; action: string; step: string | null; error: string | null; created_at: string }[];
};

const ROOT = "/support/admin/hub";
const KEY = ["hub", "staff"];

function useStaffAction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ path, method, body }: { path: string; method: string; body: unknown }) => api<unknown>(`${ROOT}${path}`, { method, body: JSON.stringify(body) }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: KEY }),
  });
}

function Part({ title, empty, children }: { title: string; empty?: string | false; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-[17px] font-medium text-text">{title}</h2>
      {empty ? <p className="text-[13.5px] text-muted">{empty}</p> : children}
    </section>
  );
}

function Review({ s }: { s: Staff["submissions"][number] }) {
  const act = useStaffAction();
  const [note, setNote] = useState("");
  const send = (approve: boolean) => act.mutate({ path: `/versions/${s.id}/review`, method: "POST", body: { approve, note } });
  return (
    <li className="flex flex-col gap-3 rounded-xl border border-line bg-surface p-5">
      <p className="text-[14px] text-text">
        <span className="font-medium">{s.name}</span> <span className="font-mono text-[12.5px]">{s.version}</span>
        <span className="text-muted"> from {s.publisher}{!s.publisher_approved && " (publisher not approved)"}, {ago(s.created_at)}</span>
      </p>
      {s.advice.length > 0 && <ul className="list-disc pl-5 text-[13px] text-muted">{s.advice.map((a) => <li key={a}>{a}</li>)}</ul>}
      <details className="text-[13px]">
        <summary className="cursor-pointer text-muted">Read the manifest</summary>
        <pre className="mt-2 max-h-96 overflow-auto rounded-lg border border-line bg-surface-2 p-3 font-mono text-[12px]">{JSON.stringify(s.manifest, null, 2)}</pre>
      </details>
      {act.error && <InlineAlert>{act.error.message}</InlineAlert>}
      <div className="flex flex-wrap gap-2">
        <Input className="w-80" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder="Note to the publisher" aria-label={`Note about ${s.name}`} />
        <Button disabled={act.isPending} onClick={() => send(true)}>Approve</Button>
        <Button variant="outline" disabled={act.isPending || !note.trim()} title={note.trim() ? undefined : "Say what has to change first"} onClick={() => send(false)}>Send back</Button>
      </div>
    </li>
  );
}

function PluginRow({ p }: { p: Staff["plugins"][number] }) {
  const act = useStaffAction();
  const [reason, setReason] = useState<string | null>(null);
  const block = (why: string | null) => act.mutate({ path: `/plugins/${p.slug}/block`, method: "PUT", body: { reason: why } }, { onSuccess: () => setReason(null) });
  return (
    <tr>
      <th scope="row" className="px-4 py-2.5 font-medium text-text">
        {p.name}
        {p.blocked && <span className="block text-[12.5px] font-normal text-accent">Stopped: {p.blocked}</span>}
        {act.error && <span role="alert" className="block text-[12.5px] font-normal text-accent">{act.error.message}</span>}
      </th>
      <td className="px-4 py-2.5 text-muted">{p.status}{!p.listed && ", hidden"}</td>
      <td className="px-4 py-2.5 text-right tabular-nums">{p.installed}</td>
      <td className="px-4 py-2.5 text-right tabular-nums">{p.failed}</td>
      <td className="px-4 py-2.5 text-right tabular-nums">{p.requests}</td>
      <td className="px-4 py-2 text-right whitespace-nowrap">
        {p.blocked ? (
          <Button size="sm" variant="outline" disabled={act.isPending} aria-label={`Allow ${p.name} again`} onClick={() => block(null)}>Allow again</Button>
        ) : reason === null ? (
          p.status !== "planned" && <Button size="sm" variant="ghost" aria-label={`Stop ${p.name}`} onClick={() => setReason("")}>Stop…</Button>
        ) : (
          <form className="flex justify-end gap-2" onSubmit={(e) => { e.preventDefault(); block(reason.trim()); }}>
            <Input autoFocus className="h-7 w-56" value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} placeholder="Reason customers will see" aria-label={`Why ${p.name} is being stopped`} />
            <Button size="sm" variant="destructive" type="submit" disabled={!reason.trim() || act.isPending}>Stop for everyone</Button>
            <Button size="sm" variant="ghost" type="button" onClick={() => setReason(null)}>Cancel</Button>
          </form>
        )}
      </td>
    </tr>
  );
}

/** Vyuham's own view of the Hub: what is waiting for review, who publishes, what is failing, and the stop switch. */
export function AdminHub() {
  const { data, error, isPending } = useQuery({ queryKey: KEY, queryFn: () => api<Staff>(ROOT) });
  const act = useStaffAction();
  const publisher = (id: string, body: { approved?: boolean; suspended?: boolean }) => act.mutate({ path: `/publishers/${id}`, method: "PATCH", body });
  return (
    <PageContainer className="gap-8">
      <PageHeader title="Hub" description="Submissions, publishers, failures and the switch that stops a plugin everywhere." />
      <AdminNav />
      {error && <InlineAlert>{error.message}</InlineAlert>}
      {act.error && <InlineAlert>{act.error.message}</InlineAlert>}
      {isPending && <Skeleton className="h-64 rounded-xl" aria-label="Loading" aria-busy="true" />}
      {data && (
        <>
          <Part title="Waiting for review" empty={!data.submissions.length && "Nothing is waiting."}>
            <ul className="flex flex-col gap-3">{data.submissions.map((s) => <Review key={s.id} s={s} />)}</ul>
          </Part>
          <Part title="Publishers" empty={!data.publishers.length && "Nobody has registered yet."}>
            <ul className="flex flex-col border-t border-line">
              {data.publishers.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center gap-3 border-b border-line py-3 text-[13.5px]">
                  <span className="min-w-0 flex-1 basis-60 text-text">
                    {p.name} <span className="font-mono text-[12.5px] text-faint">{p.slug}</span>
                    {p.website && <span className="block text-[12.5px] break-all text-muted">{p.website}</span>}
                  </span>
                  <span className="text-[13px] text-muted">{p.suspended ? "Suspended" : p.approved ? "Approved" : "Not checked"}</span>
                  <Button size="sm" variant="outline" disabled={act.isPending} onClick={() => publisher(p.id, { approved: !p.approved })}>{p.approved ? "Take back approval" : "Approve"}</Button>
                  <Button size="sm" variant="ghost" disabled={act.isPending} onClick={() => publisher(p.id, { suspended: !p.suspended })}>{p.suspended ? "Lift suspension" : "Suspend"}</Button>
                </li>
              ))}
            </ul>
          </Part>
          <Part title="Recent failures" empty={!data.failures.length && "No failed jobs."}>
            <ul className="flex flex-col border-t border-line text-[13px]">
              {data.failures.map((f, n) => (
                <li key={n} className="grid gap-x-6 border-b border-line py-2.5 sm:grid-cols-[220px_minmax(0,1fr)_110px]">
                  <span className="text-text">{f.plugin}, {f.action}</span>
                  <span className="break-words text-muted">{f.step && `${f.step}: `}{f.error}</span>
                  <span className="text-faint">{ago(f.created_at)}</span>
                </li>
              ))}
            </ul>
          </Part>
          <Part title="Plugins">
            <div className="overflow-x-auto rounded-xl border border-line bg-surface">
              <table className="w-full text-left text-[13.5px]">
                <thead className="border-b border-line text-[12.5px] text-faint">
                  <tr>
                    <th scope="col" className="px-4 py-2.5 font-medium">Plugin</th>
                    <th scope="col" className="px-4 py-2.5 font-medium">Status</th>
                    <th scope="col" className="px-4 py-2.5 text-right font-medium">Installed</th>
                    <th scope="col" className="px-4 py-2.5 text-right font-medium">Failed</th>
                    <th scope="col" className="px-4 py-2.5 text-right font-medium">Requests</th>
                    <th scope="col"><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">{data.plugins.map((p) => <PluginRow key={p.slug} p={p} />)}</tbody>
              </table>
            </div>
          </Part>
        </>
      )}
    </PageContainer>
  );
}
