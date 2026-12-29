import type { Metadata } from "next";

import { PythonHome } from "@/features/hub/python-home";

export const metadata: Metadata = { title: "Python packages" };

export default function Page() {
  return <PythonHome />;
}
