"use client";

import { useState } from "react";

import { InlineAlert } from "@/components/app/inline-alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Kbd } from "@/components/ui/kbd";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";

import { readVersion, useVersions, type Version } from "./api";
import type { NotebookFile } from "./notebook-model";

const KEYS: { title: string; rows: [string | string[], string][] }[] = [
  {
    title: "Anywhere in a notebook",
    rows: [
      [["mod", "Enter"], "Run the cell"],
      [["shift", "Enter"], "Run the cell and go to the next"],
      [["alt", "Enter"], "Run the cell and add one below"],
      [["mod", "S"], "Save, and keep a version"],
    ],
  },
  {
    title: "With a cell selected (press Esc in the editor)",
    rows: [
      ["Enter", "Edit the cell"],
      ["↑", "Select the cell above"],
      ["↓", "Select the cell below"],
      ["A", "Add a cell above"],
      ["B", "Add a cell below"],
      ["D D", "Delete the cell"],
      ["Z", "Bring back a deleted cell"],
      ["M", "Change to text"],
      ["Y", "Change to code"],
      ["?", "Show these shortcuts"],
    ],
  },
];

export function Shortcuts({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Keyboard shortcuts</DialogTitle>
          <DialogDescription>The same keys as Jupyter.</DialogDescription>
        </DialogHeader>
        {KEYS.map((g) => (
          <section key={g.title} aria-label={g.title}>
            <h3 className="text-[12.5px] font-medium text-faint">{g.title}</h3>
            <ul className="flex flex-col divide-y divide-line">
              {g.rows.map(([keys, label]) => (
                <li key={label} className="flex items-center justify-between gap-4 py-2 text-[13px]">
                  <span className="text-muted">{label}</span>
                  {typeof keys === "string" && keys.includes(" ") ? <span className="flex gap-1">{keys.split(" ").map((k, i) => <Kbd key={i} keys={k} />)}</span> : <Kbd keys={keys} />}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </DialogContent>
    </Dialog>
  );
}

const when = (at: string) => new Date(at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

export function Versions({ id, open, canEdit, onClose, onRestore }: { id: string; open: boolean; canEdit: boolean; onClose: () => void; onRestore: (version: number) => Promise<void> }) {
  const versions = useVersions(id, open);
  const [shown, setShown] = useState<{ version: Version; content?: NotebookFile; problem?: string } | null>(null);
  const [restoring, setRestoring] = useState(false);
  const show = async (version: Version) => {
    setShown({ version });
    try {
      setShown({ version, content: (await readVersion(id, version.version)).content });
    } catch (e) {
      setShown({ version, problem: e instanceof Error ? e.message : "It couldn't be loaded." });
    }
  };
  const restore = async () => {
    if (!shown) return;
    setRestoring(true);
    try {
      await onRestore(shown.version.version);
      setShown(null);
      onClose();
    } catch (e) {
      setShown({ ...shown, problem: e instanceof Error ? e.message : "It couldn't be restored." });
    } finally {
      setRestoring(false);
    }
  };
  return (
    <Sheet open={open} onOpenChange={(o) => { if (!o) { setShown(null); onClose(); } }}>
      <SheetContent className="w-[min(92vw,560px)] data-[side=right]:sm:max-w-xl">
        <SheetHeader>
          <SheetTitle>{shown ? `Version ${shown.version.version}` : "Versions"}</SheetTitle>
          <SheetDescription>
            {shown ? `${when(shown.version.created_at)}${shown.version.created_by ? `, ${shown.version.created_by}` : ""}` : "Kept when you save, and every 10 minutes while you work. They hold the code and text, not the results. The newest 50 stay."}
          </SheetDescription>
        </SheetHeader>
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 pb-4">
          {!shown && versions.isPending && <p className="text-[13px] text-faint">Loading…</p>}
          {!shown && versions.error && <InlineAlert>The versions couldn&apos;t be loaded.</InlineAlert>}
          {!shown && (
            <ul className="flex flex-col">
              {versions.data?.map((v) => (
                <li key={v.version}>
                  <button type="button" onClick={() => void show(v)} className="flex w-full items-baseline justify-between gap-3 rounded-lg px-2 py-2.5 text-left text-[13px] hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-ring">
                    <span className="text-text">{when(v.created_at)}</span>
                    <span className="truncate text-[12px] text-faint">{v.created_by ?? "Unknown"} · {v.version}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {shown?.problem && <InlineAlert>{shown.problem}</InlineAlert>}
          {shown && !shown.content && !shown.problem && <p className="text-[13px] text-faint">Loading…</p>}
          {shown?.content?.cells.map((c) => (
            <pre key={c.id} className="shrink-0 overflow-x-auto whitespace-pre-wrap rounded-lg border border-line bg-surface p-3 font-mono text-[12.5px] leading-[1.6] text-text">{c.source || " "}</pre>
          ))}
        </div>
        {shown && (
          <div className="flex justify-end gap-2 border-t border-line p-4">
            <Button variant="outline" onClick={() => setShown(null)}>All versions</Button>
            {canEdit && <Button disabled={!shown.content || restoring} onClick={() => void restore()}>{restoring ? "Restoring…" : "Restore this version"}</Button>}
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}

/** Someone else saved first. Nothing is written until the person picks. */
export function Conflict({ open, message, onTheirs, onCopy, onMine }: { open: boolean; message: string; onTheirs: () => Promise<void>; onCopy: () => Promise<void>; onMine: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const pick = (what: () => Promise<void>) => async () => {
    setBusy(true);
    setProblem(null);
    try {
      await what();
    } catch (e) {
      setProblem(e instanceof Error ? e.message : "That didn't work. Try again.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={() => {}}>
      <DialogContent showCloseButton={false} className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>This notebook has a newer version</DialogTitle>
          <DialogDescription>{message} Your latest changes aren&apos;t saved yet. What would you like to do?</DialogDescription>
        </DialogHeader>
        {problem && <InlineAlert>{problem}</InlineAlert>}
        <div className="flex flex-col gap-2">
          <Button disabled={busy} onClick={pick(onCopy)}>Save my changes as a new notebook</Button>
          <Button variant="outline" disabled={busy} onClick={pick(onTheirs)}>Use the newer version and drop my changes</Button>
          <Button variant="outline" disabled={busy} onClick={pick(onMine)}>Replace it with mine</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
