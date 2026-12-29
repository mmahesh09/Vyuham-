import type { Metadata } from "next";

import { InstallPage } from "@/features/hub/install-page";

export const metadata: Metadata = { title: "Install plugin" };

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  return <InstallPage slug={(await params).slug} />;
}
