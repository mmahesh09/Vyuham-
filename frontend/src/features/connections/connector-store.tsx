"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Database, SearchX } from "lucide-react";
import { useState } from "react";

import { EmptyState } from "@/components/app/empty-state";
import { Facet, FilterBar } from "@/components/app/filter-bar";
import { InlineAlert } from "@/components/app/inline-alert";
import { PageContainer } from "@/components/app/page-container";
import { PageHeader } from "@/components/app/page-header";
import { Badge } from "@/components/reui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useMe } from "@/features/auth/hooks";
import { api } from "@/lib/api/client";
import { cn } from "@/lib/utils";

import { KIND_TINT, type ConnectionKind } from "./api";
import { ConnectDatabaseDialog } from "./connect-database-dialog";

/** Mirrors backend/app/connectors/catalog.py. */
export type ConnectorStatus = "available" | "beta" | "coming_soon";
type Connector = {
  id: string;
  name: string;
  category: string;
  status: ConnectorStatus;
  description: string;
  kind: ConnectionKind | null;
  setup: string[];
  permissions: string[];
  capabilities: string[];
  docs: string | null;
  requested: boolean;
};
type Store = { categories: { id: string; label: string }[]; connectors: Connector[] };

const KEY = ["connectors"];
const STATUS = {
  available: { label: "Available", variant: "success-light" },
  beta: { label: "Beta", variant: "warning-light" },
  coming_soon: { label: "Coming soon", variant: "outline" },
} as const;
const CAPABILITY: Record<string, string> = {
  schemas: "Browse schemas",
  scheduled_refresh: "Hourly or daily refresh",
  incremental: "Read only new and changed rows",
  delete_detection: "Detect deleted rows",
  client_certificates: "Client certificates",
};

export function ConnectorStatusBadge({ status }: { status: ConnectorStatus }) {
  return <Badge variant={STATUS[status].variant}>{STATUS[status].label}</Badge>;
}

function useRequestConnector() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, requested }: { id: string; requested: boolean }) =>
      api<void>(`/connectors/${id}/request`, { method: requested ? "PUT" : "DELETE" }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: KEY }),
  });
}

function List({ title, items }: { title: string; items: string[] }) {
  return (
    <div>
      <p className="font-medium text-text">{title}</p>
      <ul className="mt-1 list-disc space-y-1 pl-4">
        {items.map((t) => (
          <li key={t}>{t}</li>
        ))}
      </ul>
    </div>
  );
}

/** Everything Vyuham can connect to, and what's still to come. People ask for those here. */
export function ConnectorStore() {
  const { data: me } = useMe();
  const store = useQuery({ queryKey: KEY, queryFn: () => api<Store>("/connectors") });
  const ask = useRequestConnector();
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<string | null>(null);
  const [connecting, setConnecting] = useState<ConnectionKind | null>(null);
  const canConnect = Boolean(me) && me?.role !== "viewer";

  const q = search.trim().toLowerCase();
  const shown = (store.data?.connectors ?? []).filter(
    (c) => (!category || c.category === category) && (!q || `${c.name} ${c.description}`.toLowerCase().includes(q)),
  );
  const clear = () => {
    setSearch("");
    setCategory(null);
  };

  return (
    <PageContainer>
      <PageHeader
        back={{ href: "/connections", label: "Connections" }}
        title="Connector store"
        description="What Vyuham can connect to. Ask for one that isn't ready, and your workspace's request helps decide what we build next."
      />
      <FilterBar search={search} onSearch={setSearch} placeholder="Search connectors" onClear={q || category ? clear : undefined}>
        <Facet
          label="Category"
          value={category}
          onChange={setCategory}
          options={(store.data?.categories ?? []).map((c) => ({
            value: c.id,
            label: c.label,
            count: store.data?.connectors.filter((x) => x.category === c.id).length,
          }))}
        />
      </FilterBar>
      {(store.error || ask.error) && <InlineAlert>{(store.error ?? ask.error)?.message}</InlineAlert>}
      {store.isPending && (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3" aria-busy="true" aria-label="Loading connectors">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-40 rounded-xl" />
          ))}
        </div>
      )}
      {store.data && shown.length === 0 && (
        <EmptyState
          icon={<SearchX aria-hidden />}
          title="No connectors match"
          description="Try another name or category."
          action={
            <Button variant="outline" size="sm" onClick={clear}>
              Clear filters
            </Button>
          }
        />
      )}
      <ul className="grid items-start gap-3 md:grid-cols-2 xl:grid-cols-3">
        {shown.map((c) => (
          <li key={c.id} className="flex min-w-0 flex-col gap-3 rounded-xl border border-line bg-surface p-4">
            <div className="flex items-start gap-3">
              <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-lg", c.kind ? KIND_TINT[c.kind] : "bg-surface-2 text-faint")}>
                <Database className="size-[18px]" aria-hidden />
              </span>
              <div className="min-w-0 flex-1">
                <h2 className="font-medium text-text">{c.name}</h2>
                <p className="text-[13px] text-muted">{c.description}</p>
              </div>
              <ConnectorStatusBadge status={c.status} />
            </div>
            {c.status !== "coming_soon" && (
              <details className="text-[13px] text-muted">
                <summary className="cursor-pointer font-medium text-text">Setup and permissions</summary>
                <div className="mt-3 flex flex-col gap-3">
                  <List title="Before you connect" items={c.setup} />
                  <List title="Permissions needed" items={c.permissions} />
                  <List title="What it can do" items={c.capabilities.map((k) => CAPABILITY[k] ?? k)} />
                  {c.docs && (
                    <a href={c.docs} target="_blank" rel="noopener" className="w-fit text-highlight underline-offset-4 hover:underline">
                      Read more about {c.name}
                    </a>
                  )}
                </div>
              </details>
            )}
            <div className="flex min-h-8 items-center border-t border-line pt-3">
              {c.status === "coming_soon" ? (
                <Button
                  variant={c.requested ? "ghost" : "outline"}
                  size="sm"
                  aria-pressed={c.requested}
                  aria-label={c.requested ? `Withdraw the request for ${c.name}` : `Request ${c.name}`}
                  title={c.requested ? "Withdraw this request" : undefined}
                  disabled={ask.isPending && ask.variables.id === c.id}
                  onClick={() => ask.mutate({ id: c.id, requested: !c.requested })}
                >
                  {c.requested && <Check aria-hidden />}
                  {c.requested ? "Requested" : "Request"}
                </Button>
              ) : canConnect ? (
                <Button size="sm" aria-label={`Connect ${c.name}`} onClick={() => setConnecting(c.kind)}>
                  Connect
                </Button>
              ) : (
                <p className="text-[13px] text-faint">An editor or owner can connect this.</p>
              )}
            </div>
          </li>
        ))}
      </ul>
      {canConnect && (
        <ConnectDatabaseDialog open={connecting !== null} onOpenChange={(open) => !open && setConnecting(null)} kind={connecting ?? undefined} />
      )}
    </PageContainer>
  );
}
