import type { Metadata } from "next";

import { ManagePage } from "@/features/hub/manage-page";

export const metadata: Metadata = { title: "Manage plugin" };

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  return <ManagePage slug={(await params).slug} />;
}
