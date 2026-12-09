import type { Metadata } from "next";

import { ConnectionExplorer } from "@/features/connections/connection-explorer";

export const metadata: Metadata = { title: "Connection" };

export default async function ConnectionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ConnectionExplorer id={id} />;
}
