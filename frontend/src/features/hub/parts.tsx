"use client";

import { ArrowRight, Check } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useContext, useState } from "react";

import { InlineAlert } from "@/components/app/inline-alert";
import { PageContainer } from "@/components/app/page-container";
import { Status, type StatusTone } from "@/components/app/status";
import { Badge } from "@/components/reui/badge";
import { Button } from "@/components/ui/button";
import { useMe } from "@/features/auth/hooks";
import { ConnectDatabaseDialog } from "@/features/connections/connect-database-dialog";
import type { ConnectionKind } from "@/features/connections/api";
import { ApiError } from "@/lib/api/client";
import { cn } from "@/lib/utils";

import { useRefreshHub, useRequestPlugin, type Install, type InstallState, type Plugin, type Stability } from "./api";
import { isUsable, letters } from "./filter";
import { LOGOS } from "./logos";

export const STABILITY: Record<Stability, { label: string; variant: "success-light" | "warning-light" | "info-light" | "outline"; means: string }> = {
  production: { label: "Production ready", variant: "success-light", means: "Tested against a real server on every change." },
  beta: { label: "Beta", variant: "warning-light", means: "Works, but not yet tested on every change against the real service." },
  experimental: { label: "Experimental", variant: "info-light", means: "Partly finished. Its limits are listed on its page." },
  planned: { label: "Planned", variant: "outline", means: "Not built yet. You can ask for it." },
};

export function StabilityBadge({ status, className }: { status: Stability; className?: string }) {
  const s = STABILITY[status];
  return (
    <Badge variant={s.variant} title={s.means} className={className}>
      {s.label}
    </Badge>
  );
}

/** The product's own mark in the text colour, or two letters when we have no licensed file for it. */
export function PluginMark({ slug, name, className }: { slug: string; name: string; className?: string }) {
  const path = LOGOS[slug];
  return path ? (
    <svg viewBox="0 0 24 24" fill="currentColor" className={cn("size-5", className)} aria-hidden>
      <path d={path} />
    </svg>
  ) : (
    <span className={cn("flex size-5 items-center justify-center font-mono text-[13px] font-medium leading-none", className)} aria-hidden>
      {letters(name)}
    </span>
  );
}

export function PluginTile({ plugin, size = "md" }: { plugin: Pick<Plugin, "slug" | "name" | "status">; size?: "sm" | "md" | "lg" }) {
  return (
    <span
      className={cn(
        "flex shrink-0 items-center justify-center border border-line bg-surface-2",
        size === "sm" ? "size-8 rounded-lg" : size === "md" ? "size-11 rounded-xl" : "size-14 rounded-2xl",
        isUsable(plugin) ? "text-text" : "text-faint",
      )}
    >
      <PluginMark slug={plugin.slug} name={plugin.name} className={size === "sm" ? "size-4 text-[11px]" : size === "md" ? "size-[22px]" : "size-7 text-[18px]"} />
    </span>
  );
}

export const STATE: Record<Exclude<InstallState, "installed">, { tone: StatusTone; label: string }> = {
  draft: { tone: "idle", label: "Not installed" },
  awaiting_approval: { tone: "queued", label: "Waiting for approval" },
  installing: { tone: "running", label: "Installing" },
  upgrading: { tone: "running", label: "Changing version" },
  uninstalling: { tone: "running", label: "Uninstalling" },
  failed: { tone: "failed", label: "Install failed" },
  disabled: { tone: "paused", label: "Turned off" },
};
export const HEALTH: Record<Install["health"], { tone: StatusTone; label: string }> = {
  ok: { tone: "success", label: "Working" },
  failing: { tone: "failed", label: "Not working" },
  unknown: { tone: "queued", label: "Not checked yet" },
};

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export function InstallStatus({ install, className }: { install: Install | null; className?: string }) {
  if (!install || install.state === "draft") return <Status tone="idle" label="Not installed" className={className} />;
  const { state, connections, failing, paused } = install;
  if (state !== "installed") return <Status {...STATE[state]} className={className} />;
  if (!connections) return <Status {...HEALTH[install.health]} className={className} />;
  if (failing) return <Status tone="failed" label={connections === 1 ? "Connection failing" : `${failing} of ${connections} failing`} className={className} />;
  if (paused === connections) return <Status tone="paused" label="Paused" className={className} />;
  return <Status tone="success" label={plural(connections, "connection")} className={className} />;
}

// ---------- actions ----------

const ConnectContext = createContext<(kind: ConnectionKind) => void>(() => {});

/** Connect, manage or request: whichever this person can do with this plugin right now. */
export function PluginAction({ plugin, size = "sm" }: { plugin: Plugin; size?: "sm" | "default" }) {
  const connect = useContext(ConnectContext);
  const { data: me } = useMe();
  const ask = useRequestPlugin();
  if (!isUsable(plugin)) {
    return (
      <span className="flex items-center gap-2">
        {ask.error && <span role="alert" className="text-[12px] text-accent">{ask.error.message}</span>}
        <Button
          variant={plugin.requested ? "ghost" : "outline"}
          size={size}
          aria-pressed={plugin.requested}
          aria-label={plugin.requested ? `Withdraw the request for ${plugin.name}` : `Request ${plugin.name}`}
          title={plugin.requested ? "Withdraw this request" : undefined}
          disabled={ask.isPending}
          onClick={() => ask.mutate({ slug: plugin.slug, requested: !plugin.requested })}
        >
          {plugin.requested && <Check aria-hidden />}
          {plugin.requested ? "Requested" : "Request"}
        </Button>
      </span>
    );
  }
  if (plugin.blocked) return <span className="text-[12.5px] text-faint">Stopped by Vyuham</span>;
  if (plugin.compatible === false) return <span className="text-[12.5px] text-faint">Needs a different Vyuham version</span>;
  if (plugin.install && plugin.install.state !== "draft") {
    return (
      <Button variant="outline" size={size} nativeButton={false} aria-label={`Manage ${plugin.name}`} render={<Link href={`/hub/plugins/${plugin.slug}/manage`} />}>
        Manage
      </Button>
    );
  }
  if (!plugin.kind) {
    if (!me?.permissions?.includes("data.write")) return <span className="text-[12.5px] text-faint">An admin can install this</span>;
    return (
      <Button size={size} nativeButton={false} aria-label={`Install ${plugin.name}`} render={<Link href={`/hub/plugins/${plugin.slug}/install`} />}>
        Install
      </Button>
    );
  }
  if (!me?.permissions?.includes("sources.manage")) return <span className="text-[12.5px] text-faint">An admin can connect this</span>;
  return (
    <Button size={size} aria-label={`Connect ${plugin.name}`} onClick={() => plugin.kind && connect(plugin.kind)}>
      Connect
    </Button>
  );
}

// ---------- the frame every Hub page sits in ----------

const TABS = [
  { href: "/hub", label: "Home" },
  { href: "/hub/explore", label: "Explore" },
  { href: "/hub/categories", label: "Categories" },
  { href: "/hub/integrations", label: "Integrations" },
  { href: "/hub/installed", label: "Installed" },
  { href: "/hub/python", label: "Python packages" },
  { href: "/hub/developers", label: "Developers" },
];

export function HubShell({ children, className }: { children: React.ReactNode; className?: string }) {
  const pathname = usePathname();
  const refresh = useRefreshHub();
  const [connecting, setConnecting] = useState<ConnectionKind | null>(null);
  return (
    <ConnectContext.Provider value={setConnecting}>
      <PageContainer className={cn("gap-7", className)}>
        <nav aria-label="Hub" className="-mx-4 -mt-1 overflow-x-auto border-b border-line px-4 sm:mx-0 sm:px-0">
          <ul className="flex gap-5">
            {TABS.map((t) => {
              const active = pathname === t.href || (t.href === "/hub/python" && pathname.startsWith("/hub/python/"));
              return (
                <li key={t.href}>
                  <Link
                    href={t.href}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "-mb-px flex h-10 items-center border-b-2 text-[13px] font-medium whitespace-nowrap transition-colors",
                      active ? "border-primary text-text" : "border-transparent text-muted hover:text-text",
                    )}
                  >
                    {t.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
        {children}
      </PageContainer>
      <ConnectDatabaseDialog
        key={connecting ?? "closed"}
        open={connecting !== null}
        kind={connecting ?? undefined}
        onOpenChange={(open) => {
          if (open) return;
          setConnecting(null);
          void refresh();
        }}
      />
    </ConnectContext.Provider>
  );
}

/** The catalogue didn't load. An older API has no Hub at all, which retrying won't fix. */
export function HubError({ error, retry }: { error: Error; retry: () => void }) {
  const missing = error instanceof ApiError && error.status === 404;
  return (
    <InlineAlert
      action={
        !missing && (
          <Button variant="outline" size="sm" onClick={retry}>
            Try again
          </Button>
        )
      }
    >
      {missing ? "The Hub isn't available on this server yet." : `The Hub didn't load. ${error.message}`}
    </InlineAlert>
  );
}

export function MoreLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="group flex w-fit items-center gap-1 rounded text-[13px] text-muted transition-colors hover:text-text">
      {children}
      <ArrowRight className="size-3.5 transition-transform duration-150 group-hover:translate-x-0.5 motion-reduce:transition-none" aria-hidden />
    </Link>
  );
}
