"use client";

import { format } from "date-fns";
import { ArrowRight, Cable, Check, FlaskConical, LayoutDashboard, LoaderCircle, Upload, Users, Workflow } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import posthog from "@/lib/analytics";
import { useEffect, useRef, useState } from "react";

import { InlineAlert } from "@/components/app/inline-alert";
import { PageHeader } from "@/components/app/page-header";
import { Panel, PanelHeader } from "@/components/app/panel";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useMe } from "@/features/auth/hooks";
import { AskBox } from "@/features/command/ask-box";
import { ConnectDatabaseDialog } from "@/features/connections/connect-database-dialog";
import { useStarterDashboard } from "@/features/dashboards/hooks";
import { isCopying, useDataset, useDatasetRows, useUploadDataset, type Dataset } from "@/features/datasets/api";
import { isWizardFile } from "@/features/datasets/types";
import { UploadDropzone } from "@/features/datasets/upload-dropzone";
import { UploadWizard } from "@/features/datasets/upload-wizard";
import { cn } from "@/lib/utils";

import { withRecentDates } from "./sample";

const nf = new Intl.NumberFormat("en-US");
const SAMPLE = "/demo/sample-sales.csv";
const STEPS = ["Bring in data", "Check it", "Ask a question"];

type Source = "sample" | "upload" | "database";

/** Each step is one event, so a funnel in PostHog shows where people stop. No names, questions or data are sent. */
function track(event: "first_run_step_viewed" | "first_run_data_added" | "first_run_answered" | "first_run_left", props?: Record<string, string>) {
  if (process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN?.trim()) posthog.capture(event, props);
}

/** /start: the first run, from an empty workspace to a first answer. Every step can be skipped and come back to. */
export function StartScreen() {
  const { data: me } = useMe();
  const router = useRouter();
  const params = useSearchParams();
  const datasetId = params.get("dataset");
  const step = !datasetId ? 0 : params.get("step") === "ask" ? 2 : 1;

  const viewer = me?.role === "viewer";
  const seen = useRef<number | null>(null); // effects run twice in development
  useEffect(() => {
    if (viewer || seen.current === step) return;
    seen.current = step;
    track("first_run_step_viewed", { step: ["data", "check", "ask"][step] });
  }, [step, viewer]);

  if (viewer)
    return (
      <>
        <PageHeader title="Get started" />
        <Panel className="flex flex-col items-start gap-3 text-[13.5px] text-muted">
          Your role can read dashboards and reports. To add data, ask a workspace admin for data engineer access.
          <Button nativeButton={false} render={<Link href="/home" />}>
            Go to your workspace
          </Button>
        </Panel>
      </>
    );

  const added = (dataset: Dataset, source: Source) => {
    track("first_run_data_added", { source });
    router.push(`/start?dataset=${dataset.id}`);
  };

  return (
    <>
      <PageHeader
        title="Get started"
        description={
          <>
            {me ? <span className="font-medium text-text">{me.workspace.name}</span> : "Your workspace"} is where your team keeps its data, pipelines and
            dashboards. Only people you invite can open it. Three short steps take you to a first answer.
          </>
        }
        actions={
          <Button variant="outline" nativeButton={false} render={<Link href="/home" onClick={() => track("first_run_left", { step: ["data", "check", "ask"][step] })} />}>
            {step === 2 ? "Go to workspace" : "Skip for now"}
          </Button>
        }
      >
        <ol className="flex flex-wrap items-center gap-x-6 gap-y-2" aria-label="Steps">
          {STEPS.map((label, i) => (
            <li key={label} aria-current={i === step ? "step" : undefined} className="flex items-center gap-2 text-[13px]">
              <span
                className={cn(
                  "flex size-5 shrink-0 items-center justify-center rounded-full border text-[11px] font-semibold",
                  i < step ? "border-primary bg-primary text-primary-foreground" : i === step ? "border-primary text-highlight" : "border-line-strong text-faint",
                )}
                aria-hidden
              >
                {i < step ? <Check className="size-3" strokeWidth={3} /> : i + 1}
              </span>
              <span className={i === step ? "font-medium text-text" : "text-faint"}>
                {label}
                {i < step && <span className="sr-only"> (done)</span>}
              </span>
            </li>
          ))}
        </ol>
      </PageHeader>
      {step === 0 && <ChooseData onAdded={added} />}
      {datasetId && step === 1 && <CheckData id={datasetId} />}
      {datasetId && step === 2 && <FirstQuestion id={datasetId} />}
    </>
  );
}

/* ---------- 1. Bring in data ---------- */

function ChooseData({ onAdded }: { onAdded: (dataset: Dataset, source: Source) => void }) {
  const upload = useUploadDataset();
  const [file, setFile] = useState<File | null>(null);
  const [sampleError, setSampleError] = useState<string>();
  const [fetching, setFetching] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const synced = useRef<Dataset | null>(null);

  const trySample = async () => {
    setSampleError(undefined);
    upload.reset();
    setFetching(true);
    try {
      const res = await fetch(SAMPLE);
      if (!res.ok) throw new Error();
      const csv = withRecentDates(await res.text(), format(new Date(), "yyyy-MM-dd"));
      const sample = new File([csv], "Sample sales.csv", { type: "text/csv" });
      upload.mutate({ file: sample }, { onSuccess: (d) => onAdded(d, "sample") });
    } catch {
      setSampleError("The sample file couldn't be loaded. Check your connection and try again.");
    } finally {
      setFetching(false);
    }
  };
  const pick = (picked: File) => {
    upload.reset();
    if (isWizardFile(picked.name)) setFile(picked);
    else upload.mutate({ file: picked }, { onSuccess: (d) => onAdded(d, "upload") });
  };
  const busy = fetching || upload.isPending;

  if (file)
    return (
      <Panel variant="flush">
        <PanelHeader title={file.name} description="Check how the file was read, then save it" />
        <div className="p-4">
          <UploadWizard key={`${file.name}-${file.lastModified}`} file={file} onSaved={(d) => onAdded(d, "upload")} onCancel={() => setFile(null)} />
        </div>
      </Panel>
    );

  return (
    <div className="flex flex-col gap-4">
      <div aria-live="polite" className="empty:hidden">
        {(sampleError || upload.isError) && <InlineAlert>{sampleError ?? upload.error?.message}</InlineAlert>}
        {busy && (
          <p className="flex items-center gap-2 text-[13px] text-muted">
            <LoaderCircle className="size-3.5 animate-spin text-faint" aria-hidden /> Saving your data…
          </p>
        )}
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <Panel className="flex flex-col gap-4 md:col-span-2">
          <Heading icon={Upload} title="Upload a file" text="CSV, Excel or Parquet, up to 10 MB. The first row should hold the column names." />
          <UploadDropzone onFile={pick} />
        </Panel>
        <Panel className="flex flex-col items-start gap-4">
          <Heading icon={FlaskConical} title="Try it with sample data" text="123 made-up sales orders with dates, regions, products and amounts. You can delete them at any time." />
          <Button variant="outline" className="mt-auto" onClick={trySample} disabled={busy}>
            Use sample data
          </Button>
        </Panel>
        <Panel className="flex flex-col items-start gap-4">
          <Heading icon={Cable} title="Connect a database" text="PostgreSQL, MySQL, SQL Server or Amazon Redshift. Vyuham copies the tables you pick and never changes your database." />
          <Button variant="outline" className="mt-auto" onClick={() => setConnecting(true)} disabled={busy}>
            Connect a database
          </Button>
        </Panel>
      </div>
      {connecting && (
        <ConnectDatabaseDialog
          open
          onOpenChange={(open) => {
            if (open) return;
            setConnecting(false);
            if (synced.current) onAdded(synced.current, "database");
          }}
          onSynced={(datasets) => (synced.current = datasets[0] ?? null)}
        />
      )}
    </div>
  );
}

function Heading({ icon: Icon, title, text }: { icon: typeof Upload; title: string; text: string }) {
  return (
    <div className="flex items-start gap-3">
      <Icon className="mt-0.5 size-4 shrink-0 text-highlight" strokeWidth={1.75} aria-hidden />
      <div className="flex flex-col gap-1">
        <h2 className="text-[14px] font-medium text-text">{title}</h2>
        <p className="text-[13px] leading-relaxed text-muted">{text}</p>
      </div>
    </div>
  );
}

/* ---------- 2. Check it ---------- */

function CheckData({ id }: { id: string }) {
  const { data: dataset, error } = useDataset(id);
  if (error) return <Trouble>{error.message}</Trouble>;
  if (!dataset) return <Skeleton className="h-72" />;
  if (dataset.sync_error) return <Trouble>The first copy didn&apos;t finish: {dataset.sync_error}</Trouble>;
  if (isCopying(dataset))
    return (
      <Panel role="status" className="flex items-center gap-2.5 text-[13.5px] text-muted">
        <LoaderCircle className="size-4 animate-spin text-faint" aria-hidden /> Copying “{dataset.name}” from your database. You can leave this page; copying carries on.
      </Panel>
    );
  return <Preview dataset={dataset} />;
}

function Trouble({ children }: { children: React.ReactNode }) {
  return (
    <InlineAlert
      action={
        <Link href="/start" className="shrink-0 text-[12.5px] font-medium text-highlight hover:underline">
          Choose other data
        </Link>
      }
    >
      {children}
    </InlineAlert>
  );
}

function Preview({ dataset }: { dataset: Dataset }) {
  const rows = useDatasetRows(dataset.id, { page: 0, size: 8 });
  return (
    <>
      <Panel variant="flush">
        <PanelHeader title={dataset.name} description={`${nf.format(dataset.row_count)} rows, ${dataset.columns.length} columns`} />
        {rows.isError ? (
          <div className="p-4">
            <InlineAlert>{rows.error.message}</InlineAlert>
          </div>
        ) : (
          <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="The first rows, scrollable">
            <table className="w-full border-collapse text-left text-[13px]">
              <thead>
                <tr>
                  {dataset.columns.map((c) => (
                    <th key={c.name} scope="col" className="whitespace-nowrap border-b border-line px-5 py-2.5 font-medium text-text">
                      {c.name} <span className="ml-1 text-[12px] font-normal text-faint">{c.type}</span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.data?.rows.map((r, i) => (
                  <tr key={i} className="border-b border-line last:border-0">
                    {dataset.columns.map((c) => (
                      <td key={c.name} className="max-w-[260px] truncate whitespace-nowrap px-5 py-2 text-muted">
                        {r[c.name] == null ? <span className="text-faint">empty</span> : String(r[c.name])}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            {rows.isPending && <Skeleton className="m-4 h-48" />}
          </div>
        )}
      </Panel>
      <p className="max-w-[80ch] text-[13px] leading-relaxed text-muted">
        Check that dates say “date” and amounts say “number”: questions and charts depend on it. You can change a column&apos;s type on the{" "}
        <Link href={`/data/${dataset.id}`} className="text-highlight hover:underline">
          dataset page
        </Link>
        .
      </p>
      <div className="flex flex-wrap gap-2">
        <Button nativeButton={false} render={<Link href={`/start?dataset=${dataset.id}&step=ask`} />}>
          Looks right, continue <ArrowRight aria-hidden />
        </Button>
        <Button variant="outline" nativeButton={false} render={<Link href="/start" />}>
          Choose other data
        </Button>
      </div>
    </>
  );
}

/* ---------- 3. Ask, then what next ---------- */

function FirstQuestion({ id }: { id: string }) {
  const { data: dataset, error } = useDataset(id);
  const [answered, setAnswered] = useState(false);
  if (error) return <Trouble>{error.message}</Trouble>;

  return (
    <>
      <p className="max-w-[80ch] text-[13.5px] leading-relaxed text-muted">
        Ask about {dataset ? <span className="font-medium text-text">{dataset.name}</span> : "your data"} in your own words, or pick one of the examples. Vyuham
        works out the answer from your rows and shows how it got there.
      </p>
      <AskBox
        onAnswered={() => {
          if (!answered) track("first_run_answered");
          setAnswered(true);
        }}
      />
      {answered && (
        <p role="status" className="max-w-[80ch] text-[13px] leading-relaxed text-muted">
          That is your first answer. The line above the chart sums it up, and the line below it says which column and dates were read. If it read the wrong
          column, name the column in your question.
        </p>
      )}
      <NextSteps id={id} answered={answered} />
    </>
  );
}

function NextSteps({ id, answered }: { id: string; answered: boolean }) {
  const router = useRouter();
  const starter = useStarterDashboard();
  const { data: me } = useMe();
  return (
    <section aria-labelledby="next" className="flex flex-col gap-3">
      <h2 id="next" className="text-[14px] font-semibold text-text">
        {answered ? "What to do next" : "Or go straight to"}
      </h2>
      {starter.isError && <InlineAlert>{starter.error.message}</InlineAlert>}
      <Panel variant="list">
        <Next icon={LayoutDashboard} title="Make a dashboard from this data" text="Vyuham picks a few charts to start with. You can change or remove any of them.">
          <Button
            size="sm"
            onClick={() => starter.mutate(id, { onSuccess: (d) => (track("first_run_left", { step: "dashboard" }), router.push(`/dashboards/${d.id}`)) })}
            disabled={starter.isPending}
          >
            {starter.isPending ? "Making it…" : "Make a dashboard"}
          </Button>
        </Next>
        <Next icon={Workflow} title="Build a pipeline" text="Clean, join and check the data in steps, then run them on a schedule.">
          <Button size="sm" variant="outline" nativeButton={false} render={<Link href="/pipelines/new" onClick={() => track("first_run_left", { step: "pipeline" })} />}>
            Build a pipeline
          </Button>
        </Next>
        {(me?.role === "owner" || me?.role === "admin") && (
          <Next icon={Users} title="Invite a teammate" text="They see this workspace with the role you give them.">
            <Button size="sm" variant="outline" nativeButton={false} render={<Link href="/team" onClick={() => track("first_run_left", { step: "team" })} />}>
              Invite people
            </Button>
          </Next>
        )}
      </Panel>
    </section>
  );
}

function Next({ icon: Icon, title, text, children }: { icon: typeof Upload; title: string; text: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-3 px-5 py-4">
      <Icon className="size-4 shrink-0 text-faint" strokeWidth={1.75} aria-hidden />
      <div className="min-w-0 flex-[1_1_240px]">
        <h3 className="text-[13.5px] font-medium text-text">{title}</h3>
        <p className="text-[12.5px] leading-relaxed text-muted">{text}</p>
      </div>
      {children}
    </div>
  );
}
