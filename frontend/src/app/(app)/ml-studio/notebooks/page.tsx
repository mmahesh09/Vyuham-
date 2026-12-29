import type { Metadata } from "next";

import { NotebooksList } from "@/features/ml-studio/notebooks-list";

export const metadata: Metadata = { title: "Notebooks" };

export default function NotebooksPage() {
  return <NotebooksList />;
}
