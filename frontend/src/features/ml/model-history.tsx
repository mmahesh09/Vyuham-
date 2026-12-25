"use client";

import { formatDistanceToNow } from "date-fns";
import { Trash2 } from "lucide-react";
import { useState } from "react";

import { InlineAlert } from "@/components/app/inline-alert";
import { Panel, PanelHeader } from "@/components/app/panel";
import { Status } from "@/components/app/status";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { isTraining, useDeleteModel, useModelInUse, type Model } from "./api";

function RunStatus({ m }: { m: Model }) {
  if (m.in_use) return <Status tone={m.health?.status === "failed" ? "failed" : m.health?.status === "drifting" ? "warning" : "success"} label="In use" />;
  if (m.status === "queued") return <Status tone="queued" label="Waiting" />;
  if (m.status === "running") return <Status tone="running" label="Training" />;
  if (m.status === "failed") return <Status tone="failed" />;
  return m.result?.beat_baseline ? <Status tone="success" label="Beat guessing" /> : <Status tone="idle" label="Didn't beat guessing" />;
}

/** Every run on this dataset, newest first. Choosing one shows its result above. */
export function ModelHistory({ datasetId, runs, shownId, onShow, canDelete, canUse }: {
  datasetId: string;
  runs: Model[];
  shownId?: string;
  onShow: (id: string) => void;
  canDelete: boolean;
  canUse: boolean;
}) {
  const remove = useDeleteModel(datasetId);
  const [asking, setAsking] = useState<Model | null>(null);
  const use = useModelInUse(datasetId);
  const [switching, setSwitching] = useState<Model | null>(null);

  return (
    <Panel variant="list">
      <PanelHeader title="Runs on this dataset" />
      {remove.isError && <InlineAlert className="m-3">{remove.error.message}</InlineAlert>}
      {use.isError && <InlineAlert className="m-3">{use.error.message}</InlineAlert>}
      {runs.map((m) => (
        <div key={m.id} className={cn("flex items-center gap-2 pr-2", m.id === shownId && "bg-surface-2")}>
          <button
            type="button"
            aria-pressed={m.id === shownId}
            onClick={() => onShow(m.id)}
            className="flex min-h-12 min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2 text-left hover:bg-surface-2"
          >
            <span className="min-w-0 flex-1 basis-40 truncate text-[14px] text-text">{m.target}</span>
            <RunStatus m={m} />
            <span className="text-[12.5px] text-muted">{formatDistanceToNow(new Date(m.created_at), { addSuffix: true })}</span>
          </button>
          {/* Only to replace another model for the same column; the first use starts from the result above. */}
          {canUse && !m.in_use && !m.not_usable && runs.some((x) => x.in_use && x.target === m.target) && (
            <Button variant="ghost" size="sm" disabled={use.isPending} onClick={() => setSwitching(m)}>Use this one instead</Button>
          )}
          {canDelete && (
            <Button variant="ghost" size="icon" aria-label={`Delete the ${m.target} model`} disabled={isTraining(m) || m.in_use || remove.isPending} onClick={() => setAsking(m)}>
              <Trash2 aria-hidden />
            </Button>
          )}
        </div>
      ))}
      <AlertDialog open={!!switching} onOpenChange={(open) => !open && setSwitching(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Use this model instead?</AlertDialogTitle>
            <AlertDialogDescription>
              It replaces the model now predicting {switching?.target}. The predictions dataset is updated in place, so dashboards built on it keep working. You can switch back.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep the current one</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (switching) use.mutate({ id: switching.id, on: true }, { onSuccess: (m) => onShow(m.id) });
                setSwitching(null);
              }}
            >
              Use this model
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={!!asking} onOpenChange={(open) => !open && setAsking(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this model?</AlertDialogTitle>
            <AlertDialogDescription>The model for {asking?.target} and its results are deleted for everyone. A dataset you saved from it stays.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (asking) remove.mutate(asking.id);
                setAsking(null);
              }}
            >
              Delete model
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Panel>
  );
}
