import type { Metadata } from "next";

import { OverviewScreen } from "@/features/engineering/overview-screen";

export const metadata: Metadata = { title: "Data Engineering" };

export default function DataEngineeringPage() {
  return <OverviewScreen />;
}
