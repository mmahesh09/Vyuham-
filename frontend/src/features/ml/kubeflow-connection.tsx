"use client";

import { useState } from "react";

import { InlineAlert } from "@/components/app/inline-alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useMe } from "@/features/auth/hooks";

import { useForgetKubeflow, useKubeflow, useSaveKubeflow, type Kubeflow } from "./api";

const label = "flex flex-col gap-1.5 text-[13px] font-medium text-text";
const hint = "text-[12.5px] font-normal text-muted";

/** The workspace's own Kubeflow, where "Predict a column" can train. Admins only; hidden until the API offers it. */
export function KubeflowConnection() {
  const allowed = !!useMe().data?.permissions?.includes("ml.deploy");
  const { data: server } = useKubeflow(allowed);
  const forget = useForgetKubeflow();
  const [open, setOpen] = useState(false);
  if (!allowed || !server) return null;

  return (
    <section aria-labelledby="kubeflow-heading" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h2 id="kubeflow-heading" className="type-section">Train in your Kubeflow</h2>
          <p className="max-w-[62ch] text-[13.5px] text-muted">
            Predict a column can train on your own cluster instead of Vyuham&apos;s servers, with more rows. The model file stays with you.
          </p>
        </div>
        {!server.configured && <Button variant="outline" size="sm" onClick={() => setOpen(true)}>Connect Kubeflow</Button>}
      </div>
      {server.configured && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-surface px-4 py-3">
          <div className="flex min-w-0 flex-1 basis-56 flex-col gap-0.5">
            <p className="truncate text-[14px] font-medium text-text">{server.url}</p>
            <p className="truncate text-[12.5px] text-faint">{server.namespace ? `Namespace ${server.namespace}` : "Default namespace"}{server.has_token ? "" : ", no token"}</p>
          </div>
          <Button variant="outline" size="sm" onClick={() => setOpen(true)}>Edit</Button>
          <AlertDialog>
            <AlertDialogTrigger render={<Button variant="ghost" size="sm" />}>Disconnect</AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Disconnect Kubeflow?</AlertDialogTitle>
                <AlertDialogDescription>New models train in Vyuham again. Finished results stay. A training still running there is marked as failed.</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Keep it</AlertDialogCancel>
                <AlertDialogAction variant="destructive" disabled={forget.isPending} onClick={() => forget.mutate()}>Disconnect</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      )}
      {forget.isError && <InlineAlert>{forget.error.message}</InlineAlert>}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-[520px]">{open && <Form server={server} onDone={() => setOpen(false)} />}</DialogContent>
      </Dialog>
    </section>
  );
}

function Form({ server, onDone }: { server: Kubeflow; onDone: () => void }) {
  const saved = server.configured ? server : null;
  const save = useSaveKubeflow();
  const [url, setUrl] = useState(saved?.url ?? "");
  const [namespace, setNamespace] = useState(saved?.namespace ?? "");
  const [token, setToken] = useState("");
  return (
    <>
      <DialogHeader>
        <DialogTitle>{saved ? "Edit Kubeflow" : "Connect Kubeflow"}</DialogTitle>
        <DialogDescription>
          Vyuham starts one pipeline run per model. The rows with the columns you choose are sent to your cluster, and the scores and predictions come back.
        </DialogDescription>
      </DialogHeader>
      <form
        id="kubeflow"
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate({ url: url.trim(), namespace: namespace.trim(), token: token || (saved ? null : "") }, { onSuccess: onDone });
        }}
      >
        <label className={label}>
          Kubeflow Pipelines address
          <Input type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://kubeflow.example.com/pipeline" maxLength={500} required />
          <span className={hint}>Needs Pipelines v2, reachable from the internet. On a full Kubeflow it usually ends in /pipeline.</span>
        </label>
        <label className={label}>
          Access token
          <Input type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} placeholder={saved?.has_token ? "Leave empty to keep the saved one" : ""} maxLength={8000} />
        </label>
        <label className={label}>
          Namespace
          <Input value={namespace} onChange={(e) => setNamespace(e.target.value)} placeholder="team-data" maxLength={63} />
          <span className={hint}>Only for a Kubeflow shared by several teams.</span>
        </label>
        {save.isError && <InlineAlert>{save.error.message}</InlineAlert>}
      </form>
      <DialogFooter>
        <Button variant="ghost" onClick={onDone}>Cancel</Button>
        <Button type="submit" form="kubeflow" disabled={!url.trim() || save.isPending}>{save.isPending ? "Checking…" : "Check and save"}</Button>
      </DialogFooter>
    </>
  );
}
