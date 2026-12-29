"use client";

import { Blocks } from "lucide-react";
import Link from "next/link";

import { EmptyState } from "@/components/app/empty-state";
import { PageHeader } from "@/components/app/page-header";
import { Panel, PanelRow } from "@/components/app/panel";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

import { useCatalog } from "./api";
import { HubError, HubShell, InstallStatus, PluginAction, PluginTile } from "./parts";

export function Installed() {
  const catalog = useCatalog();
  const installed = catalog.data?.plugins.filter((p) => p.install && p.install.state !== "draft") ?? [];
  return (
    <HubShell>
      <PageHeader title="Installed" crumb="Installed" description="What this workspace uses, and whether it is working right now." />
      {catalog.error && <HubError error={catalog.error} retry={() => void catalog.refetch()} />}
      {catalog.isPending && <Skeleton className="h-40 rounded-2xl" aria-busy="true" aria-label="Loading plugins" />}
      {catalog.data && installed.length === 0 && (
        <EmptyState
          icon={<Blocks aria-hidden />}
          title="Nothing installed yet"
          description="Install a plugin or connect a database, and it shows up here with its health."
          action={
            <Button size="sm" nativeButton={false} render={<Link href="/hub/explore?status=available" />}>
              See what works today
            </Button>
          }
        />
      )}
      {installed.length > 0 && (
        <Panel variant="list" role="list">
          {installed.map((p) => (
            <PanelRow key={p.slug} role="listitem" className="flex-wrap py-4">
              <PluginTile plugin={p} />
              <div className="min-w-0 flex-1 basis-40">
                <Link href={`/hub/plugins/${p.slug}`} className="text-[14px] font-medium text-text hover:text-highlight">
                  {p.name}
                </Link>
                <p className="text-[12.5px] text-faint">
                  Version <span className="font-mono text-[12px]">{p.install?.version}</span>, by {p.publisher}
                  {p.install?.update && <span className="text-highlight"> · {p.install.update} is available</span>}
                </p>
              </div>
              <InstallStatus install={p.install} className="mr-4" />
              <PluginAction plugin={p} />
            </PanelRow>
          ))}
        </Panel>
      )}
    </HubShell>
  );
}
