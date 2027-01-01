import type { Metadata } from "next";

import { AdminIntegrations } from "@/features/support/admin-integrations";

export const metadata: Metadata = { title: "Integration statuses" };

export default function IntegrationStatusesPage() {
  return <AdminIntegrations />;
}
