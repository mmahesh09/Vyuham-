import type { Metadata } from "next";

import { NotebookScreen } from "@/features/ml-studio/notebook-screen";

export const metadata: Metadata = { title: "Notebook" };

export default async function NotebookPage({ params }: { params: Promise<{ id: string }> }) {
  return <NotebookScreen id={(await params).id} />;
}
