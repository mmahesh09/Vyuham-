"use client";

import { ArrowRight, NotebookText } from "lucide-react";
import Link from "next/link";

import { EmptyState } from "@/components/app/empty-state";
import { InlineAlert } from "@/components/app/inline-alert";
import { PageContainer } from "@/components/app/page-container";
import { PageHeader } from "@/components/app/page-header";
import { Panel, PanelHeader, PanelRow } from "@/components/app/panel";
import { Button } from "@/components/ui/button";
import { useDatasets } from "@/features/datasets/api";

import { useAccess, useNotebooks } from "./api";
import { NotAvailable, Row, useStart } from "./notebooks-list";

const CAN = ["pandas, NumPy, SciPy, Polars and scikit-learn", "XGBoost, LightGBM and statsmodels", "matplotlib, seaborn and Plotly charts", "Other packages from PyPI that are written in pure Python"];
const CANNOT = ["PyTorch, TensorFlow and Spark", "GPUs", "Notebooks on a schedule, or with the page closed", "Parquet files read with pandas (datasets load normally)"];

export function StudioHome() {
  const access = useAccess();
  const notebooks = useNotebooks(access.view);
  const datasets = useDatasets();
  const start = useStart();
  if (!access.loading && !access.view) return <NotAvailable />;
  const count = (n: number | undefined, one: string) => (n === undefined ? undefined : `${n.toLocaleString()} ${n === 1 ? one : `${one}s`}`);
  return (
    <PageContainer>
      <PageHeader title="ML Studio" description="Explore this workspace's data and train models in Python notebooks." actions={access.write && start.buttons} />
      {start.problem}
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <Panel variant="list">
          <PanelHeader title="Recent notebooks" description={count(notebooks.data?.length, "notebook")} actions={!!notebooks.data?.length && <Button variant="ghost" size="sm" nativeButton={false} render={<Link href="/ml-studio/notebooks" />}>See all <ArrowRight /></Button>} />
          {notebooks.isPending && <p className="px-5 py-4 text-[13px] text-faint" role="status">Loading…</p>}
          {notebooks.error && <div className="p-4"><InlineAlert action={<Button size="sm" variant="outline" onClick={() => void notebooks.refetch()}>Try again</Button>}>The notebooks couldn&apos;t be loaded.</InlineAlert></div>}
          {notebooks.data?.length === 0 && <div className="p-4"><EmptyState compact icon={<NotebookText />} title="No notebooks yet" description={access.write ? "Start a new one, or import an .ipynb file from Jupyter or Colab." : "When a colleague creates one, it appears here."} /></div>}
          {notebooks.data?.slice(0, 6).map((n) => <Row key={n.id} notebook={n} />)}
        </Panel>
        <Panel variant="list">
          <PanelHeader title="Data you can load" description={count(datasets.data?.length, "dataset")} />
          {datasets.isPending && <p className="px-5 py-4 text-[13px] text-faint" role="status">Loading…</p>}
          {datasets.error && <div className="p-4"><InlineAlert>The datasets couldn&apos;t be loaded.</InlineAlert></div>}
          {datasets.data?.length === 0 && <p className="px-5 py-4 text-[13px] text-muted">No datasets yet. <Link href="/data" className="text-highlight underline underline-offset-2">Add one</Link> to use it in a notebook.</p>}
          {datasets.data?.slice(0, 6).map((d) => (
            <PanelRow key={d.id} interactive>
              <Link href={`/data/${d.id}`} className="flex min-w-0 flex-1 items-baseline justify-between gap-3 text-[13.5px] text-text">
                <span className="truncate">{d.name}</span>
                <span className="shrink-0 text-[12px] tabular-nums text-faint">{d.row_count.toLocaleString()} rows</span>
              </Link>
            </PanelRow>
          ))}
        </Panel>
      </div>
      <section aria-labelledby="runtime">
        <h2 id="runtime" className="text-[15px] font-medium text-text">Where notebooks run</h2>
        <p className="mt-1 max-w-[75ch] text-[13px] leading-relaxed text-muted">
          In your browser, on your own computer. The code can&apos;t reach your Vyuham sign-in, and data loaded into a notebook isn&apos;t sent anywhere else. Memory is limited to what the browser allows, at most 4 GB.
        </p>
        <div className="mt-4 grid gap-x-10 gap-y-5 sm:grid-cols-2">
          {([["Works here", CAN], ["Not available", CANNOT]] as const).map(([title, items]) => (
            <div key={title}>
              <h3 className="text-[13px] font-medium text-text">{title}</h3>
              <ul className="mt-1.5 flex flex-col gap-1.5 text-[13px] text-muted">{items.map((i) => <li key={i} className="border-t border-line pt-1.5">{i}</li>)}</ul>
            </div>
          ))}
        </div>
      </section>
    </PageContainer>
  );
}
