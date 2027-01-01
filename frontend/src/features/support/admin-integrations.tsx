"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { InlineAlert } from "@/components/app/inline-alert";
import { PageContainer } from "@/components/app/page-container";
import { PageHeader } from "@/components/app/page-header";
import { Badge } from "@/components/reui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { GRID_CATEGORIES, INTEGRATION_LABEL, type IntegrationStatus } from "@/features/integrations/grid";
import { api } from "@/lib/api/client";

import { AdminNav } from "./admin-nav";
import { ago } from "./parts";

/** Mirrors IntegrationOut in backend/app/routers/connector_store.py. */
type Row = { integration_id: string; name: string; category: string; status: IntegrationStatus; evidence: IntegrationStatus; note: string | null; changed_at: string | null };
const PATH = "/support/admin/connectors/integrations";
const KEY = ["integrations", "admin"];
const VARIANT = { integrated: "success-light", testing: "warning-light", not_integrated: "destructive-light", unverified: "outline" } as const;
const CATEGORY = Object.fromEntries(GRID_CATEGORIES.map((c) => [c.id, c.label]));
const CELL = "px-4 py-2.5";

function ChangeStatus({ row, onDone }: { row: Row; onDone: () => void }) {
  const qc = useQueryClient();
  const [status, setStatus] = useState(row.status);
  const [note, setNote] = useState("");
  const save = useMutation({
    mutationFn: () => api<Row>(`${PATH}/${row.integration_id}`, { method: "PUT", body: JSON.stringify({ status, note }) }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: KEY });
      onDone();
    },
  });
  const options = (Object.keys(INTEGRATION_LABEL) as IntegrationStatus[]).filter((s) => s !== "integrated" || row.evidence === "integrated");
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <DialogHeader>
        <DialogTitle>Status of {row.name}</DialogTitle>
        <DialogDescription>
          The code proves “{INTEGRATION_LABEL[row.evidence]}”.
          {row.evidence !== "integrated" && " It can be shown as integrated once people can connect it and its test passes on a real server."}
        </DialogDescription>
      </DialogHeader>
      <Field>
        <FieldLabel htmlFor="int-status">Show on the website</FieldLabel>
        <NativeSelect id="int-status" value={status} onChange={(e) => setStatus(e.target.value as IntegrationStatus)}>
          {options.map((s) => (
            <NativeSelectOption key={s} value={s}>
              {INTEGRATION_LABEL[s]}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </Field>
      <Field>
        <FieldLabel htmlFor="int-note">Reason, for staff only</FieldLabel>
        <Textarea id="int-note" value={note} onChange={(e) => setNote(e.target.value)} rows={3} required minLength={3} maxLength={500} />
      </Field>
      {save.error && <InlineAlert>{save.error.message}</InlineAlert>}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={save.isPending}>
          {save.isPending ? "Saving…" : "Save status"}
        </Button>
      </DialogFooter>
    </form>
  );
}

/** What the website's integration grid says about each tool, next to what the code can prove. */
export function AdminIntegrations() {
  const { data, error, isPending } = useQuery({ queryKey: KEY, queryFn: () => api<Row[]>(PATH) });
  const [editing, setEditing] = useState<Row | null>(null);
  return (
    <PageContainer>
      <PageHeader title="Integration statuses" description="What the website shows for each tool. A change reaches the website within an hour." />
      <AdminNav />
      {error && <InlineAlert>{error.message}</InlineAlert>}
      {isPending && <Skeleton className="h-48 rounded-xl" />}
      {data && (
        <div className="overflow-x-auto rounded-xl border border-line bg-surface">
          <table className="w-full text-left text-[13.5px]">
            <thead className="border-b border-line text-[12.5px] text-faint">
              <tr>
                {["Integration", "Category", "On the website", "Changed by staff"].map((h) => (
                  <th key={h} scope="col" className={`${CELL} font-medium`}>
                    {h}
                  </th>
                ))}
                <th scope="col" className={CELL}>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {data.map((r) => (
                <tr key={r.integration_id}>
                  <th scope="row" className={`${CELL} whitespace-nowrap font-medium text-text`}>{r.name}</th>
                  <td className={`${CELL} whitespace-nowrap text-muted`}>{CATEGORY[r.category]}</td>
                  <td className={CELL}><Badge variant={VARIANT[r.status]}>{INTEGRATION_LABEL[r.status]}</Badge></td>
                  <td className={`${CELL} min-w-52 break-words text-muted`}>{r.note ? `${r.note} (${ago(r.changed_at!)})` : "No"}</td>
                  <td className={`${CELL} text-right`}>
                    <Button variant="outline" size="sm" onClick={() => setEditing(r)} aria-label={`Change the status of ${r.name}`}>
                      Change
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Dialog open={editing !== null} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent>{editing && <ChangeStatus key={editing.integration_id} row={editing} onDone={() => setEditing(null)} />}</DialogContent>
      </Dialog>
    </PageContainer>
  );
}
