import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { ConnectorStore } from "@/features/connections/connector-store";
import { getCurrentUser } from "@/lib/api/server";

export const metadata: Metadata = { title: "Connector store" };

/** The Hub replaced this page. An API that doesn't have the Hub yet still gets the store. */
export default async function ConnectorStorePage() {
  const user = await getCurrentUser();
  if (user?.permissions?.includes("hub.view")) redirect("/hub/explore?category=databases");
  return <ConnectorStore />;
}
