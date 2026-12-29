"use client";

import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useEffect, useState } from "react";

import { InlineAlert } from "@/components/app/inline-alert";
import { PageHeader } from "@/components/app/page-header";
import { Status } from "@/components/app/status";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { ApiError } from "@/lib/api/client";

import { AccessMap } from "./access-map";
import { isBusy, useChange, useInstallation, useLeaving, usePlugin, useRefreshHub, type Change, type Installation, type PluginDetail } from "./api";
import { Browse } from "./browse";
import { ConfigFields } from "./config-form";
import { missing, startDraft, toValues } from "./form-values";
import { JobSteps } from "./job-steps";
import { HEALTH, HubError, HubShell, plural, PluginTile, STATE } from "./parts";
import { Section } from "./section";

const when = (at: string) => new Date(at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
type Do = (change: Change, after?: () => void) => void;

const DOING = { install: "Installing", upgrade: "Updating", rollback: "Going back", uninstall: "Uninstalling" };

/** Someone asked for this plugin: what it would be allowed to do, and yes or no. */
function Approval({ i, run, pending }: { i: Installation; run: Do; pending: boolean }) {
  const [reason, setReason] = useState("");
  const asked = i.permissions.filter((p) => p.requested);
  return (
    <Section title={i.can_manage ? `${i.requested_by ?? "Someone"} asked for this` : "Waiting for an admin"} note={i.can_manage ? "Read what it may do before you approve it." : "Nothing is connected until an admin approves it."}>
      <AccessMap plugin={{ ...i, permissions: asked }} />
      {i.can_manage && (
        <>
          <dl className="border-t border-line text-[13px]">
            {Object.entries(i.config).map(([k, v]) => (
              <div key={k} className="grid grid-cols-[140px_minmax(0,1fr)] gap-3 border-b border-line py-2">
                <dt className="text-faint">{k}</dt>
                <dd className="break-words text-text">{String(v)}</dd>
              </div>
            ))}
          </dl>
          <div className="flex flex-wrap items-center gap-2">
            <Button disabled={pending} onClick={() => run({ do: "approve", scopes: asked.map((p) => p.scope) })}>
              Approve and install
            </Button>
            <Input className="w-64" value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} placeholder="Reason, if you turn it down" aria-label="Reason for turning it down" />
            <Button variant="outline" disabled={pending} onClick={() => run({ do: "reject", reason })}>
              Turn down
            </Button>
          </div>
        </>
      )}
    </Section>
  );
}

function Settings({ i, plugin, run, pending, error }: { i: Installation; plugin: PluginDetail; run: Do; pending: boolean; error: Error | null }) {
  const m = plugin.manifest!;
  const [config, setConfig] = useState(() => startDraft(m.configuration_schema, i.config));
  const [secrets, setSecrets] = useState(() => startDraft(m.secrets_schema));
  const [gaps, setGaps] = useState<Record<string, string>>({});
  const saved = Object.fromEntries(i.secrets.map((s) => [s.field, s.last4]));
  const errors = { ...(error instanceof ApiError ? error.fields : undefined), ...gaps };
  return (
    <Section title="Settings" note="New settings are tried first. If they don't work, the old ones stay.">
      <form
        noValidate
        className="flex max-w-lg flex-col gap-5"
        onSubmit={(e) => {
          e.preventDefault();
          const found = { ...missing(m.configuration_schema, config), ...missing(m.secrets_schema, secrets, Object.keys(saved)) };
          setGaps(found);
          if (Object.keys(found).length) return;
          run({ do: "configure", config: toValues(m.configuration_schema, config), secrets: toValues(m.secrets_schema, secrets) as Record<string, string> }, () => setSecrets(startDraft(m.secrets_schema)));
        }}
      >
        <ConfigFields id="config" schema={m.configuration_schema} draft={config} onChange={setConfig} errors={errors} />
        <ConfigFields id="secret" schema={m.secrets_schema} draft={secrets} onChange={setSecrets} errors={errors} secret saved={saved} />
        <Button type="submit" className="w-fit" disabled={pending}>
          {pending ? "Trying them…" : "Test and save"}
        </Button>
      </form>
    </Section>
  );
}

function Uninstall({ i, run }: { i: Installation; run: Do }) {
  const [open, setOpen] = useState(false);
  const leaving = useLeaving(i.slug, open);
  const l = leaving.data;
  return (
    <>
      <Button variant="destructive" onClick={() => setOpen(true)}>
        Uninstall
      </Button>
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Uninstall {i.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              {leaving.error
                ? leaving.error.message
                : !l
                  ? "Checking what depends on it…"
                  : l.needed_by.length
                    ? `${l.needed_by.join(", ")} needs it. Uninstall that first.`
                    : [
                        l.credentials ? `Its ${plural(l.credentials, "saved credential")} will be deleted.` : "",
                        l.connections.length ? `These connections will be removed: ${l.connections.join(", ")}.` : "",
                        l.datasets ? `${plural(l.datasets, "dataset")} it brought in will stay${l.refreshing ? `, but ${l.refreshing} will stop refreshing` : ""}.` : "",
                        "You can install it again later.",
                      ]
                        .filter(Boolean)
                        .join(" ")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={!l || l.needed_by.length > 0}
              onClick={() => {
                setOpen(false);
                run({ do: "uninstall" });
              }}
            >
              Uninstall
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function Versions({ i, run, pending }: { i: Installation; run: Do; pending: boolean }) {
  const [agreed, setAgreed] = useState(false);
  if (!i.update && !i.rollback_to) return null;
  const labels = i.new_scopes.map((s) => i.permissions.find((p) => p.scope === s)?.label ?? s);
  return (
    <Section title="Version" note={`This workspace uses ${i.version}.`}>
      {labels.length > 0 && (
        <label className="flex items-start gap-2.5 text-[13.5px] text-text">
          <Checkbox className="mt-0.5" checked={agreed} onCheckedChange={(v) => setAgreed(v === true)} />
          Version {i.update} also needs to: {labels.join(", ").toLowerCase()}. I approve it.
        </label>
      )}
      <div className="flex gap-2">
        {i.update && (
          <Button disabled={pending || (labels.length > 0 && !agreed)} onClick={() => run({ do: "upgrade", scopes: i.new_scopes })}>
            Update to {i.update}
          </Button>
        )}
        {i.rollback_to && (
          <Button variant="outline" disabled={pending} onClick={() => run({ do: "rollback" })}>
            Go back to {i.rollback_to}
          </Button>
        )}
      </div>
    </Section>
  );
}

function Manage({ i, plugin }: { i: Installation; plugin: PluginDetail }) {
  const change = useChange(i.slug);
  const refresh = useRefreshHub();
  const busy = isBusy(i.state);
  // The job finishes on the server, so the lists elsewhere in the Hub learn about it here.
  useEffect(() => {
    if (!busy) void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busy]);
  const [last, setLast] = useState<Change["do"] | null>(null);
  const run: Do = (c, after) => {
    setLast(c.do);
    change.mutate(c, { onSuccess: after });
  };
  const status = i.state === "installed" ? HEALTH[i.health] : STATE[i.state];
  const live = i.state === "installed" || i.state === "disabled";
  const granted = i.permissions.filter((p) => p.approved).map((p) => p.scope);
  const showJob = i.job && (busy || i.job.status === "failed");

  return (
    <div className="flex flex-col gap-11">
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3 rounded-2xl border border-line bg-surface px-5 py-4">
          <Status {...status} />
          <p className="min-w-0 flex-1 basis-60 text-[13px] text-muted">
            {i.blocked ? `Vyuham stopped this plugin: ${i.blocked}` : i.state === "installed" ? (i.health_detail ?? "It hasn't been checked yet.") : i.error}
            {i.state === "installed" && i.health_checked_at && <span className="text-faint"> Checked {when(i.health_checked_at)}.</span>}
          </p>
          <span className="flex flex-wrap gap-2">
            {i.state === "installed" && (
              <Button variant="outline" size="sm" disabled={change.isPending} onClick={() => run({ do: "test" })}>
                {change.isPending && last === "test" ? "Checking…" : "Check now"}
              </Button>
            )}
            {i.kind && live && (
              <Button variant="outline" size="sm" nativeButton={false} render={<Link href="/connections" />}>
                Open connections
              </Button>
            )}
            {i.can_manage && i.state === "installed" && (
              <Button variant="ghost" size="sm" disabled={change.isPending} onClick={() => run({ do: "disable" })}>
                Turn off
              </Button>
            )}
            {i.can_manage && i.state === "disabled" && (
              <Button size="sm" disabled={change.isPending} onClick={() => run({ do: "enable" })}>
                Turn on
              </Button>
            )}
            {i.can_manage && i.state === "failed" && (
              <Button size="sm" disabled={change.isPending} onClick={() => run({ do: "retry" })}>
                Try again
              </Button>
            )}
            {(i.state === "failed" || i.state === "draft") && (
              <Button variant="outline" size="sm" nativeButton={false} render={<Link href={`/hub/plugins/${i.slug}/install`} />}>
                {i.state === "failed" ? "Change the settings" : "Ask again"}
              </Button>
            )}
          </span>
        </div>
        {change.error && <InlineAlert>{change.error.message}</InlineAlert>}
        {last === "configure" && change.isSuccess && <InlineAlert tone="info">Saved. The new settings work.</InlineAlert>}
      </div>

      {showJob && i.job && (
        <Section title={busy ? `${DOING[i.job.action]} ${i.name}` : `${DOING[i.job.action]} didn't finish`}>
          <JobSteps job={i.job} />
        </Section>
      )}
      {i.state === "awaiting_approval" && <Approval i={i} run={run} pending={change.isPending} />}
      {i.state === "installed" && !i.blocked && i.home && !i.kind && (
        <Section title={`Inside ${i.name}`}>
          <Browse key={granted.join()} installation={i} />
        </Section>
      )}
      {live && i.can_manage && <Versions i={i} run={run} pending={change.isPending} />}
      {live && (
        <Section title="What it may do">
          <AccessMap
            plugin={i}
            side={(scope) => {
              const p = i.permissions.find((x) => x.scope === scope)!;
              if (!p.optional || !i.can_manage) return <span className="text-[12px] font-normal text-faint">{p.approved ? "Allowed" : "Not allowed"}</span>;
              return (
                <label className="flex items-center gap-2 text-[12.5px] font-normal text-muted">
                  <Checkbox checked={p.approved} disabled={change.isPending} aria-label={`Allow: ${p.label}`} onCheckedChange={(v) => run({ do: "permissions", scopes: v === true ? [...granted, scope] : granted.filter((s) => s !== scope) })} />
                  Allow
                </label>
              );
            }}
          />
        </Section>
      )}
      {live && i.can_manage && !i.kind && plugin.manifest && <Settings key={i.version} i={i} plugin={plugin} run={run} pending={change.isPending && last === "configure"} error={last === "configure" ? change.error : null} />}
      {i.events.length > 0 && (
        <Section title="Activity">
          <ol className="flex flex-col">
            {i.events.map((e, n) => (
              <li key={n} className="grid gap-x-6 border-b border-line py-2.5 text-[13px] sm:grid-cols-[170px_minmax(0,1fr)]">
                <time dateTime={e.created_at} className="text-faint">{when(e.created_at)}</time>
                <span className="break-words text-muted">
                  {e.message}
                  {e.by && <span className="text-faint">, {e.by}</span>}
                </span>
              </li>
            ))}
          </ol>
        </Section>
      )}
      {i.can_manage && (live || i.state === "failed") && (
        <Section title="Uninstall" note="Datasets it brought in stay in Vyuham.">
          <div>
            <Uninstall i={i} run={run} />
          </div>
        </Section>
      )}
    </div>
  );
}

export function ManagePage({ slug }: { slug: string }) {
  const plugin = usePlugin(slug);
  const installation = useInstallation(slug);
  const queryClient = useQueryClient();
  const error = plugin.error ?? installation.error;
  const p = plugin.data;
  const gone = installation.data === null;
  useEffect(() => {
    if (gone) void queryClient.invalidateQueries({ queryKey: ["hub", "plugins"] });
  }, [gone, queryClient]);
  return (
    <HubShell className="gap-9">
      {!error && (plugin.isPending || installation.isPending) && <Skeleton className="h-96 rounded-2xl" aria-busy="true" aria-label="Loading plugin" />}
      {error && <HubError error={error} retry={() => void Promise.all([plugin.refetch(), installation.refetch()])} />}
      {p && installation.data !== undefined && (
        <>
          <PageHeader
            crumb={p.name}
            back={{ href: "/hub/installed", label: "Installed" }}
            title={
              <span className="flex min-w-0 items-center gap-3.5">
                <PluginTile plugin={p} />
                <span className="min-w-0">
                  <h1 className="text-[24px] leading-tight font-medium tracking-[-0.02em] text-text">{p.name}</h1>
                  <Link href={`/hub/plugins/${slug}`} className="text-[13px] text-muted hover:text-text">
                    About this plugin
                  </Link>
                </span>
              </span>
            }
          />
          {installation.data ? (
            <Manage i={installation.data} plugin={p} />
          ) : (
            <InlineAlert
              tone="info"
              action={
                <Button size="sm" variant="outline" nativeButton={false} render={<Link href={`/hub/plugins/${slug}`} />}>
                  About {p.name}
                </Button>
              }
            >
              {p.name} isn&apos;t installed in this workspace.
            </InlineAlert>
          )}
        </>
      )}
    </HubShell>
  );
}
