"use client";

import { formatDistanceToNow } from "date-fns";
import { LoaderCircle } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { InlineAlert } from "@/components/app/inline-alert";
import { Status } from "@/components/app/status";
import { Button, buttonVariants } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { useMe } from "@/features/auth/hooks";
import { useDatasets } from "@/features/datasets/api";

import { useModelInUse, useSavePredictions, useScoreDataset, type Model, type ModelResult } from "./api";
import { formatScore, percent } from "./headline";

const nf = new Intl.NumberFormat("en-US");

/** What can be done with a finished model: keep it in use, save its predictions once, or predict another dataset. */
export function ModelUse({ m, r }: { m: Model; r: ModelResult }) {
  const permissions = useMe().data?.permissions ?? [];
  const canSave = permissions.includes("ml.write") && permissions.includes("data.write");
  const canUse = canSave && permissions.includes("ml.deploy");
  const save = useSavePredictions(m);
  const use = useModelInUse(m.dataset_id);
  const [other, setOther] = useState(false);

  if (!r.beat_baseline && !m.in_use) return <p className="max-w-[70ch] text-[13px] text-muted">Its predictions aren&apos;t worth saving. Try other columns, or add rows.</p>;

  const busy = save.isPending || use.isPending;
  return (
    <div className="flex flex-col gap-3">
      {m.in_use && <InUse m={m} r={r} />}
      <div className="flex flex-wrap gap-2">
        {canUse && !m.in_use && !m.not_usable && (
          <Button disabled={busy} onClick={() => use.mutate({ id: m.id, on: true })}>{use.isPending ? "Starting…" : "Use this model"}</Button>
        )}
        {m.predictions_dataset_id ? (
          <Link href={`/data/${m.predictions_dataset_id}`} className={buttonVariants({ variant: "outline" })}>Open the predictions</Link>
        ) : (
          canSave && !m.in_use && (
            <Button variant="outline" disabled={busy} onClick={() => save.mutate()}>{save.isPending ? "Saving…" : "Save predictions once"}</Button>
          )
        )}
        {canSave && !m.not_usable && (
          <Button variant="outline" aria-expanded={other} onClick={() => setOther(!other)}>Predict another dataset</Button>
        )}
        {canUse && m.in_use && (
          <Button variant="ghost" disabled={busy} onClick={() => use.mutate({ id: m.id, on: false })}>{use.isPending ? "Stopping…" : "Stop using"}</Button>
        )}
      </div>
      {canUse && !m.in_use && !m.not_usable && (
        <p className="max-w-[70ch] text-[13px] text-muted">In use, its predictions update whenever this dataset changes, and you&apos;re told if the new data stops looking like what it learned from.</p>
      )}
      {canSave && m.not_usable && <p className="max-w-[70ch] text-[13px] text-muted">{m.not_usable}</p>}
      {(use.isError || save.isError) && <InlineAlert>{(use.error ?? save.error)?.message}</InlineAlert>}
      {other && <AnotherDataset m={m} />}
    </div>
  );
}

function InUse({ m, r }: { m: Model; r: ModelResult }) {
  const h = m.health;
  if (!h || h.status === "pending") {
    return (
      <p role="status" className="flex items-center gap-2 text-[13px] text-muted">
        <LoaderCircle className="size-4 shrink-0 animate-spin text-highlight motion-reduce:animate-none" aria-hidden />
        In use. Predicting the current rows.
      </p>
    );
  }
  const updated = m.last_scored_at && `updated ${formatDistanceToNow(new Date(m.last_scored_at), { addSuffix: true })}`;
  const tone = h.status === "ok" ? "success" : h.status === "drifting" ? "warning" : "failed";
  return (
    <div className="flex flex-col gap-2">
      <Status tone={tone} label={updated ? `In use, ${updated}` : "In use"} />
      {h.status === "failed" && <InlineAlert>Predictions stopped updating. {h.error} {updated && "The earlier predictions are unchanged."}</InlineAlert>}
      {h.status === "drifting" && (
        <InlineAlert tone="info">
          The newest data differs from what this model learned from, so check its predictions or train again.
          <ul className="mt-1 list-disc pl-4">{h.warnings?.map((w) => <li key={w.message} className="break-words">{w.message}</li>)}</ul>
        </InlineAlert>
      )}
      {h.live && (
        <p className="max-w-[70ch] text-[13px] text-muted">
          {h.live.accuracy !== undefined
            ? `Right on ${percent(h.live.accuracy)} of ${nf.format(h.live.rows)} newer rows, against ${percent(r.metrics.accuracy)} in testing.`
            : `Off by ${formatScore(h.live.mae ?? 0)} on average over ${nf.format(h.live.rows)} newer rows, against ${formatScore(r.metrics.mae)} in testing.`}
        </p>
      )}
      {!h.live && h.status !== "failed" && r.split === "random" && (
        <p className="max-w-[70ch] text-[13px] text-muted">Its accuracy on new rows can&apos;t be measured, because it was tested on random rows. If the dataset has a date column, train again and test on the newest rows to track it.</p>
      )}
    </div>
  );
}

function AnotherDataset({ m }: { m: Model }) {
  const datasets = useDatasets();
  const score = useScoreDataset(m.id);
  const [id, setId] = useState("");
  const options = (datasets.data ?? []).filter((d) => d.id !== m.dataset_id && d.id !== m.predictions_dataset_id);
  if (datasets.isSuccess && !options.length) return <p className="text-[13px] text-muted">There is no other dataset in this workspace yet.</p>;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex min-w-0 max-w-full flex-col gap-1.5 text-[12.5px] text-muted">
          Dataset with the same columns
          <NativeSelect value={id} disabled={datasets.isPending} onChange={(e) => { setId(e.target.value); score.reset(); }}>
            <option value="">{datasets.isPending ? "Loading…" : "Choose a dataset"}</option>
            {options.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </NativeSelect>
        </label>
        <Button disabled={!id || score.isPending} onClick={() => score.mutate(id)}>{score.isPending ? "Predicting…" : "Predict"}</Button>
      </div>
      {datasets.isError && <InlineAlert>{datasets.error.message}</InlineAlert>}
      {score.isError && <InlineAlert>{score.error.message}</InlineAlert>}
      {score.isSuccess && (
        <InlineAlert tone="info">
          Saved as a new dataset. <Link className="text-text underline underline-offset-2" href={`/data/${score.data.dataset_id}`}>Open the predictions</Link>
          {score.data.warnings.length > 0 && <span className="mt-1 block">This data differs from the training data: {score.data.warnings.map((w) => w.message).join(" ")}</span>}
        </InlineAlert>
      )}
    </div>
  );
}
