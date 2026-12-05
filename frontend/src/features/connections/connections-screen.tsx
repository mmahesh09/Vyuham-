"use client";

import { Plus } from "lucide-react";
import { useState } from "react";

import { PageContainer } from "@/components/app/page-container";
import { PageHeader } from "@/components/app/page-header";
import { Button } from "@/components/ui/button";
import { useMe } from "@/features/auth/hooks";

import { ConnectDatabaseDialog } from "./connect-database-dialog";
import { ConnectionList } from "./connection-list";
import { RefreshHooks } from "./refresh-hooks";

/** Database connections, the tables synced from each, and the webhooks that trigger refreshes. */
export function ConnectionsScreen() {
  const { data: me } = useMe();
  const canEdit = me?.role !== "viewer";
  const [open, setOpen] = useState(false);
  const [connectionId, setConnectionId] = useState<string | null>(null);

  const connect = (id: string | null = null) => {
    setConnectionId(id);
    setOpen(true);
  };

  return (
    <PageContainer>
      <PageHeader
        title="Connections"
        description="Databases this workspace reads from. Pick tables to sync as datasets, and choose how often they refresh."
        actions={
          canEdit && (
            <Button onClick={() => connect()}>
              <Plus aria-hidden /> Connect database
            </Button>
          )
        }
      />
      <ConnectionList canEdit={canEdit} onAddTables={(id) => connect(id)} />
      <RefreshHooks canEdit={canEdit} />
      {canEdit && <ConnectDatabaseDialog open={open} onOpenChange={setOpen} connectionId={connectionId} />}
    </PageContainer>
  );
}
