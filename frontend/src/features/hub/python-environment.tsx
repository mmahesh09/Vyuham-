"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

import { Confirm } from "@/components/app/confirm";
import { InlineAlert } from "@/components/app/inline-alert";
import { PageHeader } from "@/components/app/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { download } from "@/features/ml-studio/api";
import { ApiError } from "@/lib/api/client";

import { HubError, HubShell, plural } from "./parts";
import { exportEnvironment, useChangeEnvironment, useDeleteEnvironment, useEnvironment, usePython, useUpdates, type EnvironmentChange, type EnvironmentDetail } from "./python-api";
import { EnvironmentState, RunnerNote, Vulnerabilities } from "./python-parts";
import { Section } from "./section";

const when = (at: string) => new Date(at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
const FILES = { requirements: "requirements.txt", pyproject: "pyproject.toml", lock: "requirements.lock.txt" } as const;
const BUILD: Record<string, string> = { queued: "Waiting", running: "Installing", failed: "Failed", ready: "Installed", done: "Installed" };

function Detail({ env, runner }: { env: EnvironmentDetail; runner: boolean }) {
  const change = useChangeEnvironment(env.id);
  const remove = useDeleteEnvironment();
  const router = useRouter();
  const file = useRef<HTMLInputElement>(null);
  const [add, setAdd] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const busy = env.status === "queued" || env.status === "running";
  const locked = busy || change.isPending;
  const updates = useUpdates(env.id, env.pinned.map((p) => `${p.name}@${p.version}`).join(), env.pinned.length > 0);
  const blocked = env.conflicts.length > 0 || env.pinned.some((p) => p.refused);
  const newest = env.builds[0];

  const run = (c: EnvironmentChange, after?: () => void) => {
    setProblem(null);
    change.mutate(c, { onSuccess: after });
  };
  const save = async (format: keyof typeof FILES) => {
    setProblem(null);
    try {
      download(FILES[format], await exportEnvironment(env.id, format), "text/plain");
    } catch (e) {
      setProblem((e as Error).message);
    }
  };
  const error = change.error?.message ?? remove.error?.message ?? problem;

  return (
    <>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3 rounded-2xl border border-line bg-surface px-5 py-4">
        <EnvironmentState status={env.status} />
        <p className="min-w-0 flex-1 basis-60 text-[13px] text-muted">
          {env.status === "failed" && newest?.error
            ? newest.error
            : env.status === "changed"
              ? "The list has changed. The earlier install stays in place until you install again."
              : env.status === "ready"
                ? `${plural(env.lock.length, "package")} in place, counting what they need.`
                : busy
                  ? "This can take a few minutes. You can leave this page."
                  : "Add packages, then install them together."}
        </p>
        <Button disabled={!runner || locked || blocked || env.pinned.length === 0 || env.status === "ready"} onClick={() => run({ do: "build" })}>
          {busy ? "Installing…" : "Install"}
        </Button>
      </div>
      {error && <InlineAlert>{error}</InlineAlert>}
      {env.conflicts.length > 0 && (
        <InlineAlert>
          These versions don&apos;t fit together:
          <ul className="mt-1 list-disc pl-4">
            {env.conflicts.map((c, n) => (
              <li key={n}>{c.message}</li>
            ))}
          </ul>
        </InlineAlert>
      )}

      <Section title="Packages" note="Exact versions, so everyone gets the same ones.">
        <div className="flex flex-wrap gap-2">
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const [name, version] = add.split("==");
              run({ do: "choose", name: name.trim(), version: version?.trim() }, () => setAdd(""));
            }}
          >
            <Input className="w-64" value={add} onChange={(e) => setAdd(e.target.value)} placeholder="pandas or pandas==2.2.3" aria-label="Package to add" spellCheck={false} autoComplete="off" />
            <Button type="submit" variant="outline" disabled={!add.trim() || locked}>
              Add
            </Button>
          </form>
          <Button variant="ghost" disabled={locked} onClick={() => file.current?.click()}>
            Add from a file
          </Button>
          <input
            ref={file}
            type="file"
            accept=".txt,.toml"
            hidden
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (!f) return;
              if (f.size > 200_000) return setProblem("That file is too large to be a list of packages.");
              run({ do: "import", filename: f.name, text: await f.text() });
            }}
          />
        </div>
        {env.pinned.length > 0 && (
          <ul className="flex flex-col border-t border-line">
            {env.pinned.map((p) => {
              const newer = updates.data?.[p.name];
              return (
                <li key={p.name} className="flex flex-wrap items-start gap-x-4 gap-y-2 border-b border-line py-3">
                  <div className="flex min-w-0 flex-1 basis-64 flex-col gap-1">
                    <p className="text-[13.5px]">
                      <span className="font-medium text-text">{p.name}</span> <span className="font-mono text-[12.5px] text-muted">{p.version}</span>
                      <span className="ml-3 text-[12.5px] text-faint">{p.license ?? "License not stated"}</span>
                    </p>
                    {p.summary && <p className="text-[12.5px] text-muted">{p.summary}</p>}
                    {p.refused && <p className="text-[12.5px] text-accent">{p.refused}</p>}
                    <Vulnerabilities found={p.vulnerabilities} />
                  </div>
                  <span className="flex gap-1.5">
                    {newer && (
                      <Button size="sm" variant="outline" disabled={locked} aria-label={`Update ${p.name} to ${newer}`} onClick={() => run({ do: "choose", name: p.name, version: newer })}>
                        Update to {newer}
                      </Button>
                    )}
                    <Button size="sm" variant="ghost" disabled={locked} aria-label={`Remove ${p.name}`} onClick={() => run({ do: "drop", name: p.name })}>
                      Remove
                    </Button>
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </Section>

      {env.pinned.length > 0 && (
        <Section title="Take it with you" note="Use the same list on your own computer or in another tool.">
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => void save("requirements")}>requirements.txt</Button>
            <Button variant="outline" onClick={() => void save("pyproject")}>pyproject.toml</Button>
            {env.lock.length > 0 && <Button variant="outline" onClick={() => void save("lock")}>Full list with hashes</Button>}
          </div>
        </Section>
      )}

      {env.builds.length > 0 && (
        <Section title="Installs" note="Go back to an earlier one at any time.">
          <ol className="flex flex-col border-t border-line">
            {env.builds.map((b) => (
              <li key={b.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-line py-2.5 text-[13px]">
                <span className="w-14 font-mono text-[12.5px] text-text">#{b.number}</span>
                <span className="min-w-0 flex-1 basis-60 text-muted">
                  {BUILD[b.status] ?? b.status}, <time dateTime={b.created_at}>{when(b.created_at)}</time>
                  {b.installed !== null && `, ${plural(b.installed, "package")}`}
                  {b.size_bytes !== null && `, ${(b.size_bytes / 1_048_576).toFixed(1)} MB`}
                  {b.error && <span className="block break-words text-accent">{b.error}</span>}
                </span>
                {b.id === env.active_build ? (
                  <span className="text-[12.5px] text-success">In use</span>
                ) : (
                  b.installed !== null && (
                    <Button size="sm" variant="outline" disabled={locked} aria-label={`Use install ${b.number}`} onClick={() => run({ do: "activate", build: b.id })}>
                      Use this one
                    </Button>
                  )
                )}
              </li>
            ))}
          </ol>
        </Section>
      )}

      <div>
        <Button variant="destructive" disabled={busy || remove.isPending} onClick={() => setDeleting(true)}>
          Delete environment
        </Button>
      </div>
      <Confirm open={deleting} title={`Delete ${env.name}?`} action="Delete" destructive onClose={() => setDeleting(false)} onConfirm={() => remove.mutate(env.id, { onSuccess: () => router.push("/hub/python") })}>
        The list and everything installed in it are deleted. Export it first if you may need it again.
      </Confirm>
    </>
  );
}

export function PythonEnvironment({ id }: { id: string }) {
  const env = useEnvironment(id);
  const python = usePython();
  const gone = env.error instanceof ApiError && env.error.message === "Environment not found";
  return (
    <HubShell className="gap-9">
      {env.isPending && <Skeleton className="h-72 rounded-2xl" aria-busy="true" aria-label="Loading environment" />}
      {gone ? (
        <InlineAlert tone="info" action={<Button size="sm" variant="outline" nativeButton={false} render={<Link href="/hub/python" />}>All environments</Button>}>
          This environment doesn&apos;t exist any more.
        </InlineAlert>
      ) : (
        env.error && <HubError error={env.error} retry={() => void env.refetch()} />
      )}
      {env.data && (
        <>
          <PageHeader title={env.data.name} crumb={env.data.name} back={{ href: "/hub/python", label: "Python packages" }} description={`Python ${env.data.python_version}`} />
          {python.data && <RunnerNote runner={python.data.runner} />}
          <Detail env={env.data} runner={python.data?.runner === "ready"} />
        </>
      )}
    </HubShell>
  );
}
