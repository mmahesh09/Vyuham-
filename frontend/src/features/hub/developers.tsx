"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { InlineAlert } from "@/components/app/inline-alert";
import { PageHeader } from "@/components/app/page-header";
import { Status, type StatusTone } from "@/components/app/status";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { download } from "@/features/ml-studio/api";
import { api } from "@/lib/api/client";

import { HubError, HubShell } from "./parts";
import { Section } from "./section";

/** Mirrors backend/app/routers/hub_publish.py. */
export type Submission = { id: string; slug: string; name: string; version: string; state: string; note: string | null; created_at: string; published_at: string | null };
type Publisher = { slug: string; name: string; website: string | null; approved: boolean; suspended: boolean; submissions: Submission[] };
type Developer = { can_manage: boolean; publisher: Publisher | null; template: Record<string, unknown> };
type Check = { valid: boolean; errors: { where: string; message: string }[]; advice: string[] };

const KEY = ["hub", "publisher"];
const SUBMISSION: Record<string, { tone: StatusTone; label: string }> = {
  in_review: { tone: "queued", label: "In review" },
  published: { tone: "success", label: "Listed as planned" },
  rejected: { tone: "failed", label: "Needs changes" },
  deprecated: { tone: "paused", label: "Withdrawn" },
};

function Register({ publisher }: { publisher: Publisher | null }) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState({ slug: publisher?.slug ?? "", name: publisher?.name ?? "", website: publisher?.website ?? "" });
  const save = useMutation({
    mutationFn: () => api<Publisher>("/hub/v1/publisher", { method: "PUT", body: JSON.stringify({ slug: draft.slug.trim(), name: draft.name.trim(), website: draft.website.trim() || null }) }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: KEY }),
  });
  const input = (key: keyof typeof draft, label: string, placeholder: string) => (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={`publisher-${key}`} className="text-[13px] font-medium text-text">{label}</label>
      <Input id={`publisher-${key}`} value={draft[key]} placeholder={placeholder} onChange={(e) => setDraft({ ...draft, [key]: e.target.value })} />
    </div>
  );
  return (
    <form className="flex max-w-lg flex-col gap-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      {input("name", "Publisher name", "Example Labs")}
      {input("slug", "Short name", "example-labs")}
      {input("website", "Website (optional)", "https://example.com")}
      {save.error && <InlineAlert>{save.error.message}</InlineAlert>}
      <Button type="submit" variant={publisher ? "outline" : "default"} className="w-fit" disabled={!draft.name.trim() || !draft.slug.trim() || save.isPending}>
        {save.isPending ? "Saving…" : publisher ? "Save details" : "Register"}
      </Button>
      {publisher && <p className="text-[12.5px] text-faint">If you change these, Vyuham checks them again.</p>}
    </form>
  );
}

function Manifest({ template, publisher }: { template: Developer["template"]; publisher: Publisher | null }) {
  const queryClient = useQueryClient();
  const [text, setText] = useState(() => JSON.stringify(template, null, 2));
  const [broken, setBroken] = useState<string | null>(null);
  const call = useMutation({
    mutationFn: async ({ manifest, submit }: { manifest: unknown; submit: boolean }) => {
      const body = JSON.stringify({ manifest });
      return submit ? { sent: await api<Submission>("/hub/v1/publisher/versions", { method: "POST", body }) } : { check: await api<Check>("/hub/v1/manifests/validate", { method: "POST", body }) };
    },
    onSuccess: (r) => ("sent" in r ? queryClient.invalidateQueries({ queryKey: KEY }) : undefined),
  });
  const go = (submit: boolean) => {
    call.reset();
    setBroken(null);
    try {
      const manifest: unknown = JSON.parse(text);
      if (typeof manifest !== "object" || manifest === null || Array.isArray(manifest)) throw new Error("it has to be one { } object");
      call.mutate({ manifest, submit });
    } catch (e) {
      setBroken(`This isn't valid JSON: ${(e as Error).message}`);
    }
  };
  const check = call.data?.check;
  const sent = call.data?.sent;
  return (
    <div className="flex flex-col gap-3">
      <Textarea aria-label="plugin.json" rows={20} spellCheck={false} className="font-mono text-[12.5px] leading-[1.6]" value={text} onChange={(e) => { setText(e.target.value); call.reset(); }} />
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" disabled={call.isPending} onClick={() => go(false)}>Check it</Button>
        {publisher && !publisher.suspended && <Button disabled={call.isPending} onClick={() => go(true)}>Submit for review</Button>}
        <Button variant="ghost" onClick={() => download("plugin.json", text, "application/json")}>Download</Button>
      </div>
      <div aria-live="polite" className="flex flex-col gap-3">
        {broken && <InlineAlert>{broken}</InlineAlert>}
        {call.error && <InlineAlert>{call.error.message}</InlineAlert>}
        {sent && <InlineAlert tone="info">{sent.name} {sent.version} is waiting for review.</InlineAlert>}
        {check?.valid && <InlineAlert tone="info">This manifest follows the standard.</InlineAlert>}
        {check && !check.valid && (
          <InlineAlert>
            <ul className="flex flex-col gap-1">
              {check.errors.map((e, n) => (
                <li key={n}><span className="font-mono text-[12.5px]">{e.where}</span>: {e.message}</li>
              ))}
            </ul>
          </InlineAlert>
        )}
        {check && check.advice.length > 0 && (
          <ul className="list-disc pl-5 text-[13px] text-muted">
            {check.advice.map((a) => <li key={a}>{a}</li>)}
          </ul>
        )}
      </div>
    </div>
  );
}

function Submissions({ publisher }: { publisher: Publisher }) {
  const queryClient = useQueryClient();
  const withdraw = useMutation({
    mutationFn: ({ slug, version }: Submission) => api<Publisher>("/hub/v1/publisher/deprecate", { method: "POST", body: JSON.stringify({ slug, version }) }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: KEY }),
  });
  if (!publisher.submissions.length) return <p className="text-[13.5px] text-muted">Nothing submitted yet.</p>;
  return (
    <>
      {withdraw.error && <InlineAlert>{withdraw.error.message}</InlineAlert>}
      <ul className="flex flex-col border-t border-line">
        {publisher.submissions.map((s) => (
          <li key={s.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-line py-3 text-[13.5px]">
            <span className="min-w-0 flex-1 basis-48 text-text">
              {s.name} <span className="font-mono text-[12.5px] text-muted">{s.version}</span>
              {s.note && <span className="block text-[12.5px] text-muted">{s.note}</span>}
            </span>
            <Status {...(SUBMISSION[s.state] ?? { tone: "idle" as const, label: s.state })} />
            {s.state === "published" && (
              <Button size="sm" variant="outline" disabled={withdraw.isPending} aria-label={`Withdraw ${s.name} ${s.version}`} onClick={() => withdraw.mutate(s)}>Withdraw</Button>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}

export function Developers() {
  const dev = useQuery({ queryKey: KEY, queryFn: () => api<Developer>("/hub/v1/publisher") });
  const d = dev.data;
  const p = d?.publisher ?? null;
  return (
    <HubShell className="gap-10">
      <PageHeader title="Developers" crumb="Developers" description="Describe a plugin in one file, check it, and submit it to the Hub." />
      <InlineAlert tone="info">You can submit a description of a plugin, not its code. Once approved, it is listed as planned, so people can ask for it.</InlineAlert>
      {dev.error && <HubError error={dev.error} retry={() => void dev.refetch()} />}
      {dev.isPending && <Skeleton className="h-96 rounded-2xl" aria-busy="true" aria-label="Loading" />}
      {d && (
        <>
          <Section title="plugin.json" note="Start from this template. It says what the plugin needs, what it may reach and what it can do.">
            <Manifest template={d.template} publisher={p} />
          </Section>
          {d.can_manage ? (
            <Section title={p ? p.name : "Register as a publisher"} note={p ? undefined : "Your organization needs a name in the Hub before it can submit."}>
              {p && <Status {...(p.suspended ? { tone: "failed" as const, label: "Suspended" } : p.approved ? { tone: "success" as const, label: "Approved" } : { tone: "queued" as const, label: "Waiting for Vyuham to check it" })} />}
              <Register key={p?.slug ?? "new"} publisher={p} />
            </Section>
          ) : (
            <InlineAlert tone="info">Only admins can register and submit for your organization.</InlineAlert>
          )}
          {p && <Section title="Submissions"><Submissions publisher={p} /></Section>}
        </>
      )}
    </HubShell>
  );
}
