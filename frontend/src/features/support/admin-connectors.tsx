"use client";

import { useQuery } from "@tanstack/react-query";

import { InlineAlert } from "@/components/app/inline-alert";
import { PageContainer } from "@/components/app/page-container";
import { PageHeader } from "@/components/app/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import type { ConnectorStatus } from "@/features/connectors/status";
import { ConnectorStatusBadge } from "@/features/connectors/status-badge";
import { api } from "@/lib/api/client";

import { AdminNav } from "./admin-nav";
import { ago } from "./parts";

type RequestCount = { id: string; name: string; status: ConnectorStatus; workspaces: number; last_requested_at: string | null };

/** How many workspaces asked for each connector, most wanted first. */
export function AdminConnectors() {
  const { data, error, isPending } = useQuery({ queryKey: ["connectors", "admin"], queryFn: () => api<RequestCount[]>("/support/admin/connectors") });
  return (
    <PageContainer>
      <PageHeader title="Connector requests" description="How many workspaces asked for each connector in the store." />
      <AdminNav />
      {error && <InlineAlert>{error.message}</InlineAlert>}
      {isPending && <Skeleton className="h-48 rounded-xl" />}
      {data && (
        <div className="overflow-x-auto rounded-xl border border-line bg-surface">
          <table className="w-full text-left text-[13.5px]">
            <thead className="border-b border-line text-[12.5px] text-faint">
              <tr>
                <th scope="col" className="px-4 py-2.5 font-medium">Connector</th>
                <th scope="col" className="px-4 py-2.5 font-medium">Status</th>
                <th scope="col" className="px-4 py-2.5 text-right font-medium">Workspaces</th>
                <th scope="col" className="px-4 py-2.5 font-medium">Last request</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {data.map((c) => (
                <tr key={c.id}>
                  <th scope="row" className="px-4 py-2.5 font-medium text-text">{c.name}</th>
                  <td className="px-4 py-2.5"><ConnectorStatusBadge status={c.status} /></td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{c.workspaces}</td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-muted">{c.last_requested_at ? ago(c.last_requested_at) : "None yet"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </PageContainer>
  );
}
