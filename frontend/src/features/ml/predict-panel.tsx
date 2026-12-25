"use client";

import { FlaskConical, LoaderCircle } from "lucide-react";
import { useRef, useState } from "react";

import { EmptyState } from "@/components/app/empty-state";
import { InlineAlert } from "@/components/app/inline-alert";
import { Panel } from "@/components/app/panel";
import { SegmentedControl } from "@/components/app/segmented-control";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { NativeSelect } from "@/components/ui/native-select";
import { Skeleton } from "@/components/ui/skeleton";
import { useMe } from "@/features/auth/hooks";
import { PLANS } from "@/features/billing/plans";
import type { Dataset } from "@/features/datasets/api";

import { isTraining, useModels, usePreview, useTrain, type Preview, type Task, type TrainInput } from "./api";
import { ModelHistory } from "./model-history";
import { ModelView } from "./model-result";

const nf = new Intl.NumberFormat("en-US");
/** The one left-out reason a person may override (backend OVERRIDABLE). */
const CAN_ADD_BACK = "leak";

/** Predict a column: pick it, check what the model learns from, train, read the result. */
export function PredictPanel({ dataset }: { dataset: Dataset }) {
  const permissions = useMe().data?.permissions ?? [];
  const canTrain = permissions.includes("ml.write");
  const canUse = permissions.includes("ml.deploy") && permissions.includes("data.write");
  const models = useModels(dataset.id);
  const train = useTrain(dataset.id);
  const [target, setTarget] = useState("");
  const [task, setTask] = useState<Task | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const resultRef = useRef<HTMLDivElement>(null);

  if (models.isPending) return <Skeleton className="h-48 w-full rounded-2xl" />;
  if (models.isError) return <InlineAlert action={<Button size="sm" variant="outline" onClick={() => void models.refetch()}>Try again</Button>}>{models.error.message}</InlineAlert>;

  const runs = models.data;
  const shown = runs.find((m) => m.id === picked) ?? runs.find((m) => m.in_use) ?? runs[0];

  return (
    <div className="flex flex-col gap-6">
      {canTrain && (
        <Panel className="flex flex-col gap-5">
          <div className="flex flex-wrap items-end gap-4">
            <label className="flex min-w-0 flex-1 basis-56 flex-col gap-1.5 text-[12.5px] text-muted sm:max-w-xs">
              Column to predict
              <NativeSelect
                value={target}
                onChange={(e) => {
                  setTarget(e.target.value);
                  setTask(null);
                  train.reset();
                }}
              >
                <option value="">Choose a column</option>
                {dataset.columns.map((c) => (
                  <option key={c.name} value={c.name}>{c.name}</option>
                ))}
              </NativeSelect>
            </label>
            {!target && <p className="basis-full text-[13px] text-muted">Vyuham learns from the rows where this column is filled in, then predicts it for every row.</p>}
          </div>
          {target && (
            <Setup
              dataset={dataset}
              target={target}
              task={task}
              onTask={(t) => {
                setTask(t);
                train.reset();
              }}
              busy={train.isPending || runs.some(isTraining)}
              error={train.error?.message}
              onTrain={(body) => train.mutate(body, {
                  onSuccess: (m) => {
                    setPicked(m.id);
                    // The set-up form is tall: bring the run into view once it's on the page.
                    requestAnimationFrame(() => resultRef.current?.scrollIntoView({ block: "center" }));
                  },
                })}
            />
          )}
        </Panel>
      )}

      {shown ? (
        <div ref={resultRef}>
          <ModelView key={shown.id} run={shown} />
        </div>
      ) : (
        !canTrain && (
          <EmptyState
            icon={<FlaskConical aria-hidden />}
            title="No models yet"
            description="Your role can read results here but not train a model. Ask an owner, admin or data engineer to train one."
          />
        )
      )}
      {runs.length > 0 && <ModelHistory datasetId={dataset.id} runs={runs} shownId={shown?.id} onShow={setPicked} canDelete={canTrain} canUse={canUse} />}
    </div>
  );
}

function Setup({ dataset, target, task, onTask, ...rest }: {
  dataset: Dataset;
  target: string;
  task: Task | null;
  onTask: (t: Task) => void;
  busy: boolean;
  error?: string;
  onTrain: (body: TrainInput) => void;
}) {
  const preview = usePreview(dataset, target, task);
  const p = preview.data;
  const kind = task ?? (p?.ok ? p.task : null);

  return (
    <>
      <div className="flex flex-col gap-1.5">
        <span className="text-[12.5px] text-muted">Predict it as</span>
        <SegmentedControl<Task | "">
          label="Predict it as"
          value={kind ?? ""}
          onChange={(t) => t && onTask(t)}
          options={[{ value: "classification", label: "A category" }, { value: "regression", label: "A number" }]}
          className="self-start"
        />
      </div>
      {preview.isPending && <Skeleton className="h-32 w-full" aria-label="Checking the columns" />}
      {preview.isError && <InlineAlert action={<Button size="sm" variant="outline" onClick={() => void preview.refetch()}>Try again</Button>}>{preview.error.message}</InlineAlert>}
      {p && !p.ok && <InlineAlert tone="info">{p.error}</InlineAlert>}
      {/* Remounted for another column or kind, so ticks never carry over. */}
      {p?.ok && <Inputs key={`${p.target}:${p.task}`} preview={p} {...rest} />}
    </>
  );
}

function Inputs({ preview: p, busy, error, onTrain }: { preview: Preview; busy: boolean; error?: string; onTrain: (body: TrainInput) => void }) {
  const [chosen, setChosen] = useState(() => new Set(p.inputs));
  const [splitBy, setSplitBy] = useState("");
  const [where, setWhere] = useState<"vyuham" | "kubeflow">("vyuham");
  const maxRows = where === "kubeflow" ? (p.kubeflow_max_train_rows ?? p.max_train_rows) : p.max_train_rows;
  const plan = PLANS.find((x) => (x.features as string[]).includes("ml.predict"))?.name;
  const toggle = (column: string, on: boolean) =>
    setChosen((old) => {
      const next = new Set(old);
      if (on) next.add(column);
      else next.delete(column);
      return next;
    });
  const columns = [...p.inputs.map((column) => ({ column, reason: "", message: "" })), ...p.excluded];

  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        onTrain({ target: p.target, task: p.task, inputs: [...chosen], split_by: splitBy || null, ...(where === "kubeflow" && { where }) });
      }}
    >
      <fieldset className="min-w-0">
        <legend className="mb-1.5 text-[12.5px] text-muted">Learn from</legend>
        <ul className="max-h-80 divide-y divide-line overflow-y-auto rounded-xl border border-line">
          {columns.map(({ column, reason, message }) => {
            const locked = !!reason && reason !== CAN_ADD_BACK;
            return (
              <li key={column}>
                <label className={`flex min-h-11 items-center gap-3 px-3 py-2 ${locked ? "" : "cursor-pointer"}`}>
                  <Checkbox checked={chosen.has(column)} disabled={locked} onCheckedChange={(v) => toggle(column, !!v)} aria-label={message ? `${column}. Left out: ${message}` : column} />
                  <span className="flex min-w-0 flex-col">
                    <span className={`break-words text-[14px] ${locked ? "text-muted" : "text-text"}`}>{column}</span>
                    {message && <span className="text-[12.5px] text-muted">{message}</span>}
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
      </fieldset>

      {p.date_columns.length > 0 && (
        <label className="flex flex-col gap-1.5 text-[12.5px] text-muted sm:max-w-xs">
          Test on
          <NativeSelect value={splitBy} onChange={(e) => setSplitBy(e.target.value)}>
            <option value="">A random fifth of the rows</option>
            {p.date_columns.map((c) => (
              <option key={c} value={c}>The newest fifth, by {c}</option>
            ))}
          </NativeSelect>
        </label>
      )}

      {p.kubeflow_max_train_rows != null && (
        <div className="flex flex-col gap-1.5">
          <span className="text-[12.5px] text-muted">Train in</span>
          <SegmentedControl
            label="Train in"
            value={where}
            onChange={setWhere}
            options={[{ value: "vyuham", label: "Vyuham" }, { value: "kubeflow", label: "Your Kubeflow" }]}
            className="self-start"
          />
          {where === "kubeflow" && (
            <p className="max-w-[70ch] text-[13px] text-muted">
              The ticked columns and {p.target} are sent to your cluster. You get the scores and predictions here, but Vyuham can&apos;t keep predictions up to date with a model trained there.
            </p>
          )}
        </div>
      )}

      {!p.plan_ok && <InlineAlert tone="info">Training a model is part of {plan ? `the ${plan} plan` : "a higher plan"}.</InlineAlert>}
      {error && <InlineAlert>{error}</InlineAlert>}

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Button type="submit" disabled={busy || !p.plan_ok || !p.can_train || chosen.size === 0}>
          {busy && <LoaderCircle className="animate-spin motion-reduce:animate-none" aria-hidden />}
          {busy ? "Training…" : "Train a model"}
        </Button>
        <p className="text-[13px] text-muted">
          {chosen.size === 0
            ? "Tick at least one column to learn from."
            : `${nf.format(p.labelled)} rows to learn from${p.unlabelled ? `, and ${nf.format(p.unlabelled)} where ${p.target} is empty` : ""}.${p.labelled > maxRows ? ` A sample of ${nf.format(maxRows)} is used.` : ""}`}
        </p>
      </div>
    </form>
  );
}
