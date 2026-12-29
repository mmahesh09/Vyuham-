import type { Metadata } from "next";

import { ConnectionsScreen } from "@/features/connections/connections-screen";

export const metadata: Metadata = { title: "Connections" };

export default async function ConnectionsPage({ searchParams }: { searchParams: Promise<{ connect?: string }> }) {
  return <ConnectionsScreen connect={(await searchParams).connect} />;
}
