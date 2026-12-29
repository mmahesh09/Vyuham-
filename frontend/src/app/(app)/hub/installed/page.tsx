import type { Metadata } from "next";

import { Installed } from "@/features/hub/installed";

export const metadata: Metadata = { title: "Installed plugins" };

export default function InstalledPage() {
  return <Installed />;
}
