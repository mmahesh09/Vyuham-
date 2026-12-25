import type { Metadata } from "next";

import { ConnectorStore } from "@/features/connections/connector-store";

export const metadata: Metadata = { title: "Connector store" };

export default function ConnectorStorePage() {
  return <ConnectorStore />;
}
