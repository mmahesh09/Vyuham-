"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Plus } from "lucide-react";
import { useState } from "react";

import { InlineAlert } from "@/components/app/inline-alert";
import { PageContainer } from "@/components/app/page-container";
import { PageHeader } from "@/components/app/page-header";
import { Badge } from "@/components/reui/badge";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import type { PublicCompany } from "@/features/showcase/types";
import { api } from "@/lib/api/client";

import { AdminNav } from "./admin-nav";

/** Mirrors CompanyOut in backend/app/routers/showcase.py. */
type Company = PublicCompany & { has_logo: boolean; permission_by: string | null; permission_on: string | null; visible: boolean; updated_at: string };
const PATH = "/support/admin/companies";
const KEY = ["companies", "admin"];
const TEXT_FIELDS = [
  ["name", "Company name", "text", true],
  ["website_url", "Website", "url", true],
  ["case_study_url", "Case study link (optional)", "url", false],
  ["description", "Description (optional)", "text", false],
  ["permission_by", "Who gave permission", "text", false],
  ["permission_on", "Date of permission", "date", false],
] as const;
const MAX = { name: 120, website_url: 2000, case_study_url: 2000, description: 300, permission_by: 200, permission_on: undefined };

function CompanyForm({ company, onDone }: { company: Company | null; onDone: () => void }) {
  const qc = useQueryClient();
  // Once the first save has made the company, a second try (a refused logo) updates it instead of adding another
  const [id, setId] = useState(company?.id);
  const [visible, setVisible] = useState(company?.visible ?? false);
  const save = useMutation({
    mutationFn: async (form: FormData) => {
      const text = Object.fromEntries(TEXT_FIELDS.map(([name]) => [name, form.get(name)]));
      const logo = form.get("logo");
      const put = (shown: boolean, to = id) =>
        api<Company>(to ? `${PATH}/${to}` : PATH, { method: to ? "PUT" : "POST", body: JSON.stringify({ ...text, visible: shown }) });
      if (!(logo instanceof File) || logo.size === 0) return put(visible);
      // The logo first, then the switch: a company can't be shown without one
      const saved = await put(company?.visible ? visible : false);
      setId(saved.id);
      const body = new FormData();
      body.set("file", logo);
      await api(`${PATH}/${saved.id}/logo`, { method: "PUT", body });
      return visible === saved.visible ? saved : put(visible, saved.id);
    },
    onSuccess: onDone,
    onSettled: () => qc.invalidateQueries({ queryKey: KEY }),
  });
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate(new FormData(e.currentTarget));
      }}
    >
      <DialogHeader>
        <DialogTitle>{company ? company.name : "Add a company"}</DialogTitle>
        <DialogDescription>Only add a company that uses Vyuham or works with us, and that agreed to be shown.</DialogDescription>
      </DialogHeader>
      <div className="grid gap-4 sm:grid-cols-2">
        {TEXT_FIELDS.map(([name, label, type, required]) => (
          <Field key={name}>
            <FieldLabel htmlFor={`co-${name}`}>{label}</FieldLabel>
            <Input id={`co-${name}`} name={name} type={type} defaultValue={company?.[name] ?? ""} required={required} maxLength={MAX[name]} />
          </Field>
        ))}
      </div>
      <Field>
        <FieldLabel htmlFor="co-logo">{company?.has_logo ? "Replace the logo" : "Logo"} (SVG, PNG or WebP, up to 200 KB)</FieldLabel>
        <Input id="co-logo" name="logo" type="file" accept=".svg,.png,.webp" aria-describedby="co-logo-hint" />
        <FieldDescription id="co-logo-hint">Use a transparent logo that is clear on both a dark and a light background.</FieldDescription>
      </Field>
      <label className="flex items-center gap-2 text-[14px] text-text">
        <Checkbox checked={visible} onCheckedChange={(v) => setVisible(v === true)} />
        Show on the website
      </label>
      {save.error && <InlineAlert>{save.error.message}</InlineAlert>}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={save.isPending}>
          {save.isPending ? "Saving…" : "Save company"}
        </Button>
      </DialogFooter>
    </form>
  );
}

/** The companies on the website's "Trusted by" section: who they are, who agreed, and in what order. */
export function AdminCompanies() {
  const qc = useQueryClient();
  const { data, error, isPending } = useQuery({ queryKey: KEY, queryFn: () => api<Company[]>(PATH) });
  const [editing, setEditing] = useState<Company | "new" | null>(null);
  const [removing, setRemoving] = useState<Company | null>(null);
  const refresh = { onSettled: () => qc.invalidateQueries({ queryKey: KEY }) };
  const order = useMutation({ mutationFn: (ids: string[]) => api(`${PATH}/order`, { method: "PUT", body: JSON.stringify({ ids }) }), ...refresh });
  const remove = useMutation({ mutationFn: (id: string) => api(`${PATH}/${id}`, { method: "DELETE" }), ...refresh });
  const problem = error ?? order.error ?? remove.error;

  const move = (from: number, to: number) => {
    const ids = data!.map((c) => c.id);
    ids.splice(to, 0, ...ids.splice(from, 1));
    order.mutate(ids);
  };

  return (
    <PageContainer>
      <PageHeader
        title="Trusted companies"
        description="Companies shown on the homepage. A change reaches the website within an hour."
        actions={
          <Button onClick={() => setEditing("new")}>
            <Plus aria-hidden /> Add a company
          </Button>
        }
      />
      <AdminNav />
      {problem && <InlineAlert>{problem.message}</InlineAlert>}
      {isPending && <Skeleton className="h-48 rounded-xl" />}
      {data?.length === 0 && (
        <p className="rounded-xl border border-line bg-surface p-6 text-[14px] text-muted">
          No companies yet, so the homepage doesn&apos;t show this section. Add the first one when a company agrees to be shown.
        </p>
      )}
      {data && data.length > 0 && (
        <ul className="divide-y divide-line rounded-xl border border-line bg-surface">
          {data.map((c, i) => (
            <li key={c.id} className="flex flex-wrap items-center gap-x-4 gap-y-3 p-4">
              <div className="flex h-12 w-28 shrink-0 items-center justify-center rounded-lg bg-surface-2 p-2 text-[12.5px] text-faint">
                {c.has_logo ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={`/api${PATH}/${c.id}/logo?v=${c.logo_version}`} alt="" className="max-h-full max-w-full object-contain" />
                ) : (
                  "No logo"
                )}
              </div>
              <div className="min-w-48 flex-1">
                <p className="break-words font-medium text-text">
                  {c.name} <Badge variant={c.visible ? "success-light" : "outline"}>{c.visible ? "Shown" : "Hidden"}</Badge>
                </p>
                <p className="break-words text-[13.5px] text-muted">
                  {c.permission_by && c.permission_on ? `Permission: ${c.permission_by}, ${c.permission_on}` : "No permission recorded"}
                </p>
              </div>
              <div className="flex gap-2">
                <Button variant="outline" size="icon" disabled={i === 0 || order.isPending} onClick={() => move(i, i - 1)} aria-label={`Move ${c.name} up`}>
                  <ArrowUp aria-hidden />
                </Button>
                <Button variant="outline" size="icon" disabled={i === data.length - 1 || order.isPending} onClick={() => move(i, i + 1)} aria-label={`Move ${c.name} down`}>
                  <ArrowDown aria-hidden />
                </Button>
                <Button variant="outline" onClick={() => setEditing(c)} aria-label={`Edit ${c.name}`}>
                  Edit
                </Button>
                <Button variant="outline" onClick={() => setRemoving(c)} aria-label={`Remove ${c.name}`}>
                  Remove
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <Dialog open={editing !== null} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className="sm:max-w-xl">
          {editing && <CompanyForm key={editing === "new" ? "new" : editing.id} company={editing === "new" ? null : editing} onDone={() => setEditing(null)} />}
        </DialogContent>
      </Dialog>
      <AlertDialog open={removing !== null} onOpenChange={(o) => !o && setRemoving(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove {removing?.name}?</AlertDialogTitle>
            <AlertDialogDescription>This deletes its logo and the permission you recorded. To take it off the website for now, edit it and hide it instead.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                remove.mutate(removing!.id);
                setRemoving(null);
              }}
            >
              Remove company
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </PageContainer>
  );
}
