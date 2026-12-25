import type { Metadata } from "next";

import { AdminConnectors } from "@/features/support/admin-connectors";

export const metadata: Metadata = { title: "Connector requests" };

export default function ConnectorRequestsPage() {
  return <AdminConnectors />;
}
