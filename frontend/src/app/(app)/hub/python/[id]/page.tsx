import type { Metadata } from "next";

import { PythonEnvironment } from "@/features/hub/python-environment";

export const metadata: Metadata = { title: "Python environment" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <PythonEnvironment id={(await params).id} />;
}
