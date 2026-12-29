"use client";

import { Plus, Store } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { PageContainer } from "@/components/app/page-container";
import { PageHeader } from "@/components/app/page-header";
import { Button } from "@/components/ui/button";
import { useMe } from "@/features/auth/hooks";
import { KubeflowConnection } from "@/features/ml/kubeflow-connection";

import { KIND_LABEL, useConnectionSettings, type ConnectionKind } from "./api";
import { ConnectDatabaseDialog } from "./connect-database-dialog";
import { ConnectionList } from "./connection-list";
import { RefreshHooks } from "./refresh-hooks";

/** Database connections, the tables synced from each, and the webhooks that trigger refreshes. */
export function ConnectionsScreen({ connect: asked }: { connect?: string }) {
  const router = useRouter();
  const { data: me } = useMe();
  const canEdit = me?.role !== "viewer";
  // The website can be newer than the API: offer the store once the API has it.
  const hasStore = useConnectionSettings().data?.databases.some((d) => d.status);
  // /connections?connect=postgres opens the dialog on that database (setup and Home link here).
  const kind = asked && asked in KIND_LABEL ? (asked as ConnectionKind) : undefined;
  const [open, setOpen] = useState(!!kind);
  const [connectionId, setConnectionId] = useState<string | null>(null);

  const connect = (id: string | null = null) => {
    setConnectionId(id);
    setOpen(true);
  };

  const close = (next: boolean) => {
    setOpen(next);
    if (!next && asked) router.replace("/connections", { scroll: false }); // so a reload doesn't open it again
  };

  return (
    <PageContainer>
      <PageHeader
        title="Connections"
        description="Databases this workspace reads from. Pick tables to sync as datasets, and choose how often they refresh."
        actions={
          <>
            {hasStore && (
              <Button variant="outline" nativeButton={false} render={<Link href="/connections/store" />}>
                <Store aria-hidden /> Connector store
              </Button>
            )}
            {canEdit && (
              <Button onClick={() => connect()}>
                <Plus aria-hidden /> Connect database
              </Button>
            )}
          </>
        }
      />
      <ConnectionList canEdit={canEdit} onAddTables={(id) => connect(id)} />
      <RefreshHooks canEdit={canEdit} />
      <KubeflowConnection />
      {canEdit && <ConnectDatabaseDialog open={open} onOpenChange={close} connectionId={connectionId} kind={kind} />}
    </PageContainer>
  );
}
