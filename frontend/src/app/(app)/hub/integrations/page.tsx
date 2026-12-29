import type { Metadata } from "next";

import { Integrations } from "@/features/hub/categories";

export const metadata: Metadata = { title: "Integrations" };

export default function IntegrationsPage() {
  return <Integrations />;
}
