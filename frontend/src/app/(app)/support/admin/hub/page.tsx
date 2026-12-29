import type { Metadata } from "next";

import { AdminHub } from "@/features/support/admin-hub";

export const metadata: Metadata = { title: "Hub admin" };

export default function Page() {
  return <AdminHub />;
}
