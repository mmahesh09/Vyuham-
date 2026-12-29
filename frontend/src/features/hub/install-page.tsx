"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { InlineAlert } from "@/components/app/inline-alert";
import { PageHeader } from "@/components/app/page-header";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { useMe } from "@/features/auth/hooks";
import { ApiError } from "@/lib/api/client";

import { AccessMap } from "./access-map";
import { useChange, useInstallation, usePlugin, type PluginDetail } from "./api";
import { ConfigFields } from "./config-form";
import { missing, startDraft, toValues } from "./form-values";
import { HubError, HubShell, PluginTile } from "./parts";
import { Section } from "./section";

function InstallForm({ plugin: p, manage }: { plugin: PluginDetail; manage: boolean }) {
  const router = useRouter();
  const change = useChange(p.slug);
  const m = p.manifest!;
  const [config, setConfig] = useState(() => startDraft(m.configuration_schema));
  const [secrets, setSecrets] = useState(() => startDraft(m.secrets_schema));
  const [extra, setExtra] = useState<string[]>([]);
  const [agreed, setAgreed] = useState(false);
  const [gaps, setGaps] = useState<Record<string, string>>({});
  const server = change.error instanceof ApiError ? change.error.fields : undefined;
  const errors = { ...server, ...gaps };
  const scopes = p.permissions.filter((x) => !x.optional || extra.includes(x.scope)).map((x) => x.scope);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const found = { ...missing(m.configuration_schema, config), ...missing(m.secrets_schema, secrets) };
    setGaps(found);
    const first = Object.keys(found)[0];
    if (first) {
      document.getElementById(`${first in m.configuration_schema.properties ? "config" : "secret"}-${first}`)?.focus();
      return;
    }
    change.mutate(
      { do: "install", config: toValues(m.configuration_schema, config), secrets: toValues(m.secrets_schema, secrets) as Record<string, string>, scopes, approved: manage && agreed },
      { onSuccess: () => router.push(`/hub/plugins/${p.slug}/manage`) },
    );
  };

  return (
    <form onSubmit={submit} noValidate className="flex max-w-3xl flex-col gap-10">
      <Section title="Before you start">
        <ol className="flex flex-col">
          {m.installation_instructions.map((step, i) => (
            <li key={step} className="grid grid-cols-[28px_minmax(0,1fr)] border-b border-line py-3 text-[13.5px] leading-relaxed text-muted">
              <span className="font-mono text-[12.5px] text-faint">{i + 1}</span>
              {step}
            </li>
          ))}
        </ol>
      </Section>
      <Section title="Settings" note="Credentials are stored encrypted, and nobody can read them back.">
        <div className="flex max-w-lg flex-col gap-5">
          <ConfigFields id="config" schema={m.configuration_schema} draft={config} onChange={setConfig} errors={errors} />
          <ConfigFields id="secret" schema={m.secrets_schema} draft={secrets} onChange={setSecrets} errors={errors} secret />
        </div>
      </Section>
      <Section title="What it may do" note="Optional permissions are off. You can change them later.">
        <AccessMap
          plugin={p}
          side={(scope) => {
            const x = p.permissions.find((y) => y.scope === scope);
            if (!x?.optional) return <span className="text-[12px] font-normal text-faint">Needed</span>;
            return (
              <label className="flex items-center gap-2 text-[12.5px] font-normal text-muted">
                <Checkbox checked={extra.includes(scope)} onCheckedChange={(v) => setExtra(v === true ? [...extra, scope] : extra.filter((y) => y !== scope))} aria-label={`Allow: ${x.label}`} />
                Allow
              </label>
            );
          }}
        />
      </Section>
      <div className="flex flex-col gap-4 border-t border-line pt-6">
        {manage ? (
          <label className="flex items-start gap-2.5 text-[13.5px] text-text">
            <Checkbox className="mt-0.5" checked={agreed} onCheckedChange={(v) => setAgreed(v === true)} />
            I have read what {p.name} may do, and I approve it for this workspace.
          </label>
        ) : (
          <InlineAlert tone="info">An admin has to approve this. They will see what you filled in, except the credentials.</InlineAlert>
        )}
        {change.error && <InlineAlert>{change.error.message}</InlineAlert>}
        <div className="flex gap-2">
          <Button type="submit" size="lg" disabled={change.isPending || (manage && !agreed)}>
            {change.isPending ? "Sending…" : manage ? `Install ${p.name}` : "Ask an admin to approve"}
          </Button>
          <Button variant="ghost" size="lg" nativeButton={false} render={<Link href={`/hub/plugins/${p.slug}`} />}>
            Cancel
          </Button>
        </div>
      </div>
    </form>
  );
}

export function InstallPage({ slug }: { slug: string }) {
  const plugin = usePlugin(slug);
  const installation = useInstallation(slug);
  const { data: me } = useMe();
  const p = plugin.data;
  const error = plugin.error ?? installation.error;
  const again = installation.data && !["draft", "failed"].includes(installation.data.state);
  const loading = !error && (plugin.isPending || installation.isPending || !me);
  const can = me?.permissions?.includes("data.write");
  return (
    <HubShell className="gap-9">
      {loading && <Skeleton className="h-96 rounded-2xl" aria-busy="true" aria-label="Loading plugin" />}
      {error && <HubError error={error} retry={() => void Promise.all([plugin.refetch(), installation.refetch()])} />}
      {p && !loading && (
        <>
          <PageHeader
            crumb={`Install ${p.name}`}
            back={{ href: `/hub/plugins/${slug}`, label: p.name }}
            title={
              <span className="flex items-center gap-3.5">
                <PluginTile plugin={p} />
                <h1 className="text-[24px] leading-tight font-medium tracking-[-0.02em] text-text">Install {p.name}</h1>
              </span>
            }
          />
          {!p.manifest || p.status === "planned" || p.blocked || p.compatible === false ? (
            <InlineAlert tone="info">{p.blocked ? `Vyuham stopped this plugin: ${p.blocked}` : `${p.name} can't be installed yet.`}</InlineAlert>
          ) : again ? (
            <InlineAlert
              tone="info"
              action={
                <Button size="sm" variant="outline" nativeButton={false} render={<Link href={`/hub/plugins/${slug}/manage`} />}>
                  Open it
                </Button>
              }
            >
              {p.name} is already in this workspace.
            </InlineAlert>
          ) : !can ? (
            <InlineAlert tone="info">Viewers can&apos;t install plugins. Ask an admin.</InlineAlert>
          ) : (
            <InstallForm plugin={p} manage={me?.permissions?.includes("hub.manage") ?? false} />
          )}
        </>
      )}
    </HubShell>
  );
}
