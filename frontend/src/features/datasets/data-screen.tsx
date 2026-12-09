"use client";

import { Cable, LoaderCircle, Plus, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

import { InlineAlert } from "@/components/app/inline-alert";
import { PageContainer } from "@/components/app/page-container";
import { PageHeader } from "@/components/app/page-header";
import { Panel, PanelHeader } from "@/components/app/panel";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { useMe } from "@/features/auth/hooks";

import { AddDataOptions } from "./add-data-options";
import { useDatasets, useUploadDataset, type Dataset } from "./api";
import { ColumnSummary } from "./column-summary";
import { DataPreviewTable } from "./data-preview-table";
import { DatasetsTable } from "./datasets-table";
import { isWizardFile } from "./types";
import { UploadDropzone } from "./upload-dropzone";
import { UploadWizard } from "./upload-wizard";
import { useParsedFile } from "./use-parsed-file";

const nf = new Intl.NumberFormat("en-US");

/** Datasets: the workspace's tables first; adding data (files, links, SQL) opens in place above them. */
export function DataScreen() {
  const { state, parse, selectSheet, reset } = useParsedFile();
  const upload = useUploadDataset();
  const { data: me } = useMe();
  const { data: datasets } = useDatasets();
  const [saved, setSaved] = useState<Dataset | null>(null);
  const [otherError, setOtherError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [wizardFile, setWizardFile] = useState<File | null>(null);
  const canSave = me?.role !== "viewer";

  // An empty workspace starts with the add-data panel open: there is nothing else to look at.
  useEffect(() => {
    if (datasets && datasets.length === 0 && canSave) setAdding(true);
  }, [datasets, canSave]);

  function save() {
    if (state.status !== "done") return;
    upload.mutate(
      { file: state.file, sheet: state.result.activeSheet },
      {
        onSuccess: (dataset) => {
          setSaved(dataset);
          reset();
          setAdding(false);
        },
      },
    );
  }

  function pick(file: File) {
    setSaved(null);
    upload.reset();
    if (isWizardFile(file.name)) {
      reset();
      setWizardFile(file); // read on the server, so detection and column choices match what is saved
    } else {
      setWizardFile(null);
      parse(file);
    }
  }

  function wizardSaved(dataset: Dataset) {
    setSaved(dataset);
    setWizardFile(null);
    setAdding(false);
  }

  const reviewing = state.status === "done";

  return (
    <PageContainer>
      <PageHeader
        title="Datasets"
        description="Every table in the workspace: uploaded files, synced database tables and datasets built with SQL or pipelines."
        actions={
          canSave && (
            <>
              <Button variant="outline" nativeButton={false} render={<Link href="/connections" />}>
                <Cable aria-hidden /> Connections
              </Button>
              {reviewing ? (
                <Button onClick={save} disabled={upload.isPending}>
                  {upload.isPending ? (
                    <>
                      <LoaderCircle className="animate-spin" aria-hidden /> Saving…
                    </>
                  ) : (
                    "Save dataset"
                  )}
                </Button>
              ) : (
                <Button onClick={() => setAdding((a) => !a)} aria-expanded={adding}>
                  <Plus aria-hidden /> Add data
                </Button>
              )}
            </>
          )
        }
      />

      <div aria-live="polite" className="flex flex-col gap-2 empty:hidden">
        {state.status === "parsing" && (
          <p className="flex items-center gap-2 text-[13px] text-muted">
            <LoaderCircle className="size-3.5 animate-spin text-faint" aria-hidden />
            Reading {state.fileName}…
          </p>
        )}
        {otherError && <InlineAlert>{otherError}</InlineAlert>}
        {upload.isError && <InlineAlert>{upload.error.message}</InlineAlert>}
        {saved && (
          <InlineAlert
            tone="info"
            action={
              <Link href={`/data/${saved.id}`} className="shrink-0 text-[12.5px] font-medium text-highlight hover:underline">
                Open
              </Link>
            }
          >
            Saved “{saved.name}”: {nf.format(saved.row_count)} rows, {saved.columns.length} columns.
          </InlineAlert>
        )}
        {state.status === "error" && <InlineAlert>{state.error}</InlineAlert>}
      </div>

      {wizardFile && canSave && (
        <Panel variant="flush">
          <PanelHeader title={wizardFile.name} description="Check how the file was read, then save it" />
          <div className="p-4">
            <UploadWizard key={`${wizardFile.name}-${wizardFile.lastModified}`} file={wizardFile} onSaved={wizardSaved} onCancel={() => setWizardFile(null)} />
          </div>
        </Panel>
      )}

      {!wizardFile && (adding || reviewing) && canSave && (
        <Panel variant="flush">
          <PanelHeader
            title={reviewing ? state.result.fileName : "Add data"}
            description={
              reviewing
                ? `${nf.format(state.result.totalRows)} rows · ${state.result.columns.length} columns${
                    state.result.totalRows > state.result.rows.length ? ` · previewing the first ${nf.format(state.result.rows.length)}` : ""
                  }`
                : "Upload a file, import from a link or build from SQL"
            }
            actions={
              <>
                {reviewing && state.result.sheets.length > 1 && (
                  <label className="flex items-center gap-2 text-[12.5px] text-faint">
                    Sheet
                    <NativeSelect size="sm" value={state.result.activeSheet ?? ""} onChange={(e) => selectSheet(e.target.value)}>
                      {state.result.sheets.map((s) => (
                        <option key={s}>{s}</option>
                      ))}
                    </NativeSelect>
                  </label>
                )}
                <button
                  type="button"
                  onClick={() => {
                    if (reviewing) {
                      upload.reset();
                      reset();
                    } else setAdding(false);
                  }}
                  aria-label={reviewing ? "Discard file" : "Close"}
                  className="flex size-7 items-center justify-center rounded-md text-faint transition-colors hover:bg-surface-2 hover:text-text"
                >
                  <X className="size-4" aria-hidden />
                </button>
              </>
            }
          />
          <div className="flex flex-col gap-4 p-4">
            <UploadDropzone onFile={pick} compact={reviewing} />
            {reviewing ? (
              <>
                <section aria-label="Columns" className="flex flex-col gap-2">
                  <h3 className="text-[12.5px] font-medium text-faint">Columns we found</h3>
                  <ColumnSummary columns={state.result.columns} />
                </section>
                <section aria-label="Preview" className="flex flex-col gap-2">
                  <h3 className="text-[12.5px] font-medium text-faint">Preview</h3>
                  <DataPreviewTable columns={state.result.columns} rows={state.result.rows} />
                </section>
              </>
            ) : (
              <AddDataOptions onSaved={(d) => (setOtherError(null), setSaved(d), setAdding(false))} onError={setOtherError} onFile={pick} />
            )}
          </div>
        </Panel>
      )}

      <DatasetsTable />
    </PageContainer>
  );
}
