"use client";

import { Package as PackageIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useDeferredValue, useState } from "react";

import { EmptyState } from "@/components/app/empty-state";
import { InlineAlert } from "@/components/app/inline-alert";
import { PageHeader } from "@/components/app/page-header";
import { Panel, PanelRow } from "@/components/app/panel";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { useMe } from "@/features/auth/hooks";

import { HubError, HubShell, plural } from "./parts";
import { useCreateEnvironment, usePackage, usePackageSearch, usePython, useSavePolicy, type Overview, type Package, type Policy } from "./python-api";
import { EnvironmentState, RunnerNote, Vulnerabilities } from "./python-parts";
import { Section } from "./section";

export function PackageFacts({ p }: { p: Package }) {
  const latest = p.releases.find((r) => r.version === p.version);
  const rows: [string, React.ReactNode][] = [
    ["Newest version", <span key="v"><span className="font-mono">{p.version}</span>{latest?.date && `, ${new Date(latest.date).toLocaleDateString(undefined, { dateStyle: "medium" })}`}</span>],
    ["License", p.license ?? "Not stated"],
    ["Made by", p.author ?? "Not stated"],
    ["Installs on", p.pythons.length ? `Python ${p.pythons.join(", ")}` : "No ready-made build for the Pythons we offer"],
    ["Needs", p.requires.length ? `${plural(p.requires.length, "other package")}: ${p.requires.slice(0, 8).join(", ")}${p.requires.length > 8 ? "…" : ""}` : "Nothing else"],
    ["Releases", p.release_count.toLocaleString()],
  ];
  return (
    <div className="flex flex-col gap-4 rounded-2xl border border-line bg-surface p-5">
      <div>
        <h3 className="text-[17px] font-medium text-text">{p.title}</h3>
        <p className="mt-0.5 text-[13.5px] text-muted">{p.summary}</p>
      </div>
      {p.refused && <InlineAlert>{p.refused}</InlineAlert>}
      <dl className="border-t border-line text-[13px]">
        {rows.map(([k, v]) => (
          <div key={k} className="grid grid-cols-[112px_minmax(0,1fr)] gap-3 border-b border-line py-2">
            <dt className="text-faint">{k}</dt>
            <dd className="break-words text-muted">{v}</dd>
          </div>
        ))}
      </dl>
      {p.vulnerabilities.length ? <Vulnerabilities found={p.vulnerabilities} /> : <p className="text-[12.5px] text-faint">PyPI lists no known vulnerabilities for this version.</p>}
      <a href={p.page} target="_blank" rel="noopener noreferrer" className="w-fit text-[13px] text-highlight underline-offset-4 hover:underline">
        See it on PyPI<span className="sr-only"> (opens in a new tab)</span>
      </a>
    </div>
  );
}

function Search({ suggested }: { suggested: Overview["suggested"] }) {
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<string | null>(null);
  const search = usePackageSearch(useDeferredValue(q.trim()));
  const pkg = usePackage(picked);
  const typed = q.trim().length > 1;
  const chip = (n: string) => (
    <li key={n}>
      <Button size="sm" variant={picked === n ? "secondary" : "outline"} aria-pressed={picked === n} onClick={() => setPicked(n)}>
        {n}
      </Button>
    </li>
  );
  return (
    <Section title="Find a package" note="Matches names only, because PyPI can't be searched by description.">
      <Input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="pandas" aria-label="Search packages by name" className="max-w-md" maxLength={60} />
      <div className="grid items-start gap-8 lg:grid-cols-2">
        <div className="flex flex-col gap-4">
          {typed ? (
            <>
              {search.error && <InlineAlert>{search.error.message}</InlineAlert>}
              <p role="status" className="text-[12.5px] text-faint empty:hidden">
                {search.data?.state === "loading" ? "Fetching the list of names from PyPI. The first time takes a minute." : search.data && !search.data.names.length ? "No package has a name like that." : ""}
              </p>
              <ul className="flex flex-wrap gap-1.5">{search.data?.names.map(chip)}</ul>
            </>
          ) : (
            Object.entries(suggested).map(([group, names]) => (
              <div key={group} className="flex flex-col gap-2">
                <h3 className="text-[12.5px] text-faint">{group}</h3>
                <ul className="flex flex-wrap gap-1.5">{names.map(chip)}</ul>
              </div>
            ))
          )}
        </div>
        <div aria-live="polite">
          {picked && pkg.isPending && <Skeleton className="h-64 rounded-2xl" aria-label={`Loading ${picked}`} />}
          {pkg.error && <InlineAlert>{pkg.error.message}</InlineAlert>}
          {pkg.data && <PackageFacts p={pkg.data} />}
        </div>
      </div>
    </Section>
  );
}

function NewEnvironment({ pythons }: { pythons: string[] }) {
  const router = useRouter();
  const create = useCreateEnvironment();
  const [name, setName] = useState("");
  const [python, setPython] = useState(pythons[0]);
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        create.mutate({ name: name.trim(), python_version: python }, { onSuccess: (env) => router.push(`/hub/python/${env.id}`) });
      }}
    >
      <div className="flex flex-wrap gap-2">
        <Input className="w-56" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="Environment name" aria-label="Environment name" />
        <NativeSelect value={python} onChange={(e) => setPython(e.target.value)} aria-label="Python version">
          {pythons.map((v) => (
            <NativeSelectOption key={v} value={v}>
              Python {v}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        <Button type="submit" disabled={!name.trim() || create.isPending}>
          {create.isPending ? "Creating…" : "Create"}
        </Button>
      </div>
      {create.error && <InlineAlert>{create.error.message}</InlineAlert>}
    </form>
  );
}

const lines = (text: string) => text.split(/[\n,]/).map((s) => s.trim()).filter(Boolean);

function Rules({ policy }: { policy: Policy }) {
  const save = useSavePolicy();
  const [draft, setDraft] = useState({ allow: policy.allow.join("\n"), block: policy.block.join("\n"), licenses: policy.licenses.join("\n"), strict: policy.vulnerable === "block" });
  const box = (key: "allow" | "block" | "licenses", label: string, note: string) => (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={`rule-${key}`} className="text-[13px] font-medium text-text">{label}</label>
      <Textarea id={`rule-${key}`} rows={4} spellCheck={false} aria-describedby={`rule-${key}-note`} className="font-mono text-[12.5px]" value={draft[key]} onChange={(e) => setDraft({ ...draft, [key]: e.target.value })} />
      <p id={`rule-${key}-note`} className="text-[12.5px] text-faint">{note}</p>
    </div>
  );
  return (
    <Section title="Package rules" note="Checked when someone picks a package, and again before each install.">
      <form
        className="flex flex-col gap-5"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate({ allow: lines(draft.allow), block: lines(draft.block), licenses: lines(draft.licenses), vulnerable: draft.strict ? "block" : "warn" });
        }}
      >
        <div className="grid gap-5 md:grid-cols-3">
          {box("allow", "Only allow", "One name on each line. Empty: any package.")}
          {box("block", "Never allow", "One name on each line.")}
          {box("licenses", "Allowed licenses", "Such as MIT or Apache-2.0. Empty: any license.")}
        </div>
        <label className="flex items-center gap-2.5 text-[13.5px] text-text">
          <Checkbox checked={draft.strict} onCheckedChange={(v) => setDraft({ ...draft, strict: v === true })} />
          Refuse versions with known vulnerabilities
        </label>
        {save.error && <InlineAlert>{save.error.message}</InlineAlert>}
        <div className="flex items-center gap-3">
          <Button type="submit" variant="outline" disabled={save.isPending}>
            {save.isPending ? "Saving…" : "Save rules"}
          </Button>
          <span role="status" className="text-[13px] text-muted">{save.isSuccess && "Saved."}</span>
        </div>
      </form>
    </Section>
  );
}

export function PythonHome() {
  const python = usePython();
  const { data: me } = useMe();
  const may = me?.permissions?.includes("hub.python") ?? false;
  const d = python.data;
  return (
    <HubShell className="gap-10">
      <PageHeader title="Python packages" crumb="Python packages" description="Check a package before you use it, and keep pinned lists your team can rebuild." />
      {python.error && <HubError error={python.error} retry={() => void python.refetch()} />}
      {python.isPending && <Skeleton className="h-72 rounded-2xl" aria-busy="true" aria-label="Loading" />}
      {d && (
        <>
          <RunnerNote runner={d.runner} />
          {may && (
            <Section title="Environments" note="A Python version and a list of exact package versions. Nothing in one is ever run by Vyuham." actions={<NewEnvironment pythons={d.pythons} />}>
              {d.environments.length ? (
                <Panel variant="list" role="list">
                  {d.environments.map((e) => (
                    <PanelRow key={e.id} role="listitem" interactive className="relative flex-wrap">
                      <div className="min-w-0 flex-1 basis-40">
                        <Link href={`/hub/python/${e.id}`} className="text-[14px] font-medium text-text after:absolute after:inset-0">
                          {e.name}
                        </Link>
                        <p className="text-[12.5px] text-faint">
                          Python {e.python_version}, {plural(e.packages, "package")}
                        </p>
                      </div>
                      <EnvironmentState status={e.status} />
                    </PanelRow>
                  ))}
                </Panel>
              ) : (
                <EmptyState compact icon={<PackageIcon aria-hidden />} title="No environments yet" description="Name one above, then add packages or a requirements.txt." />
              )}
            </Section>
          )}
          <Search suggested={d.suggested} />
          {d.can_manage && <Rules policy={d.policy} />}
        </>
      )}
    </HubShell>
  );
}
