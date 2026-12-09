"use client";

import { X } from "lucide-react";

import { NativeSelect } from "@/components/ui/native-select";
import { errorText, usePipelineAction, usePipelines, type Pipeline } from "@/features/platform/api";

/** "Run after": start this pipeline when another one finishes a full run successfully. Saved straight away. */
export function RunAfterField({ pipeline }: { pipeline: Pipeline }) {
  const all = usePipelines().data ?? [];
  const { triggers } = usePipelineAction(pipeline.id);
  const after = pipeline.run_after ?? [];
  const name = (id: string) => all.find((p) => p.id === id)?.name ?? "A deleted pipeline";
  const choices = all.filter((p) => p.id !== pipeline.id && !after.includes(p.id));

  return (
    <div className="flex flex-col gap-1 text-[12px] text-faint">
      <label htmlFor="run-after">Run after</label>
      <div className="flex flex-wrap items-center gap-1.5">
        {after.map((id) => (
          <span key={id} className="flex h-7 items-center gap-1 rounded border border-line bg-surface-2 pl-2 pr-1 text-[12.5px] text-text">
            {name(id)}
            <button
              type="button"
              aria-label={`Stop running after ${name(id)}`}
              disabled={triggers.isPending}
              onClick={() => triggers.mutate(after.filter((a) => a !== id))}
              className="rounded p-0.5 text-faint hover:bg-line hover:text-text"
            >
              <X className="size-3.5" aria-hidden />
            </button>
          </span>
        ))}
        {choices.length > 0 && (
          <NativeSelect
            id="run-after"
            value=""
            disabled={triggers.isPending}
            onChange={(e) => e.target.value && triggers.mutate([...after, e.target.value])}
            className="w-[200px]"
          >
            <option value="">{after.length ? "Add another…" : "Another pipeline succeeds…"}</option>
            {choices.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </NativeSelect>
        )}
      </div>
      {triggers.isError && <span role="alert" className="text-accent">{errorText(triggers.error)}</span>}
    </div>
  );
}
