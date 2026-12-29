import type { Metadata } from "next";

import { PluginPage } from "@/features/hub/plugin-page";

export const metadata: Metadata = { title: "Plugin" };

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  return <PluginPage slug={(await params).slug} />;
}
