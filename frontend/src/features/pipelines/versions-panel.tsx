"use client";

import { History, Loader2, Rocket, RotateCcw } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useDiff, usePipelineAction, useVersions, type GraphDiff, type Pipeline } from "@/features/platform/api";
import { Chip, ErrorLine, SectionTitle, ago } from "@/features/platform/ui";

/** Published versions, what changed, and the draft. Schedules and normal runs use the published version. */
export function VersionsPanel({ pipeline, dirty }: { pipeline: Pipeline; dirty: boolean }) {
  const versions = useVersions(pipeline.id);
  const actions = usePipelineAction(pipeline.id);
  const [note, setNote] = useState("");
  const [viewing, setViewing] = useState<number | null>(null);
  const current = pipeline.published_version;
  const draftDiff = useDiff(pipeline.id, current ? String(current) : null, "draft");
  const pick = useDiff(pipeline.id, viewing && viewing > 1 ? String(viewing - 1) : null, viewing ? String(viewing) : "draft");

  return (
    <section className="flex flex-col gap-3" aria-label="Versions">
      <SectionTitle>Versions</SectionTitle>
      <div className="flex flex-col gap-2 rounded-xl border border-line bg-surface p-4 text-[13px]">
        <div className="flex flex-wrap items-center gap-2">
          <Chip tone={pipeline.has_unpublished_changes ? "warn" : "success"}>{pipeline.has_unpublished_changes ? "Draft has changes" : "Draft = published"}</Chip>
          <span className="text-muted">Runs and schedules use {current ? `version ${current}` : "the draft (nothing published yet)"}.</span>
        </div>
        {dirty && <p className="text-[12px] text-faint">You have unsaved edits on the canvas. Save them as a draft first, then publish.</p>}
        {pipeline.has_unpublished_changes && draftDiff.data && !draftDiff.data.empty && <DiffList d={draftDiff.data} title={`Changes since version ${current}`} />}
        {pipeline.has_unpublished_changes && (
          <div className="flex flex-wrap items-center gap-2">
            <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="What changed and why (optional)" maxLength={500} className="max-w-sm" />
            <Button size="sm" onClick={() => actions.publish.mutate(note, { onSuccess: () => setNote("") })} disabled={actions.publish.isPending || dirty || pipeline.problems.length > 0}>
              {actions.publish.isPending ? <Loader2 className="animate-spin" /> : <Rocket />} Publish draft
            </Button>
            {pipeline.problems.length > 0 && <span className="text-[12px] text-faint">Fix the draft&apos;s problems before publishing.</span>}
          </div>
        )}
        <ErrorLine error={actions.publish.error ?? actions.restore.error} />
      </div>

      {versions.data?.length ? (
        <ol className="flex flex-col gap-1">
          {versions.data.map((v) => (
            <li key={v.id} className="rounded-lg border border-line p-3 text-[13px]">
              <div className="flex flex-wrap items-center gap-2">
                <History className="size-3.5 text-faint" aria-hidden />
                <span className="font-medium text-text">Version {v.number}</span>
                {v.published && <Chip tone="success">Published</Chip>}
                <span className="text-faint">{ago(v.created_at)}</span>
                <span className="ml-auto flex gap-2">
                  <Button size="sm" variant="ghost" onClick={() => setViewing(viewing === v.number ? null : v.number)}>{viewing === v.number ? "Hide changes" : "Changes"}</Button>
                  {!v.published && (
                    <>
                      <Button size="sm" variant="outline" disabled={actions.restore.isPending || dirty} title="Copy this version into the draft"
                        onClick={() => actions.restore.mutate({ number: v.number, publish: false })}><RotateCcw /> Restore to draft</Button>
                      <Button size="sm" variant="outline" disabled={actions.restore.isPending || dirty} title="Restore and publish as a new version"
                        onClick={() => actions.restore.mutate({ number: v.number, publish: true })}>Restore and publish</Button>
                    </>
                  )}
                </span>
              </div>
              <p className="mt-1 text-muted">{v.summary}{v.note ? ` — ${v.note}` : ""}</p>
              {viewing === v.number && (pick.data ? <DiffList d={pick.data} title={v.number > 1 ? `Compared with version ${v.number - 1}` : "Compared with the draft"} /> : <p className="text-[12px] text-faint">Loading…</p>)}
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-[13px] text-faint">No versions yet. Saving with “Save and publish” creates version 1.</p>
      )}
    </section>
  );
}

function DiffList({ d, title }: { d: GraphDiff; title: string }) {
  if (d.empty) return <p className="text-[12px] text-faint">{title}: no step changes.</p>;
  const show = (v: unknown) => (typeof v === "string" ? v : JSON.stringify(v)) ?? "—";
  return (
    <div className="flex flex-col gap-1 text-[12px]">
      <p className="font-medium text-text">{title}</p>
      <ul className="space-y-0.5 text-muted">
        {d.added.map((x) => <li key={`a${x.id}`}><span className="text-success">+ added</span> {x.label}</li>)}
        {d.removed.map((x) => <li key={`r${x.id}`}><span className="text-accent">− removed</span> {x.label}</li>)}
        {d.changed.map((x) => (
          <li key={`c${x.id}`}>
            <span className="text-highlight">~ changed</span> {x.label}{x.renamed ? " (renamed)" : ""}
            {x.fields.map((f) => (
              <div key={f} className="ml-4 font-mono text-[11px] text-faint">{f}: {show(x.before[f])} → {show(x.after[f])}</div>
            ))}
          </li>
        ))}
        {(d.links_added.length > 0 || d.links_removed.length > 0) && <li>{d.links_added.length} connection(s) added, {d.links_removed.length} removed</li>}
      </ul>
    </div>
  );
}
