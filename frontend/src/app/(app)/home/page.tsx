import type { Metadata } from "next";

import { PageContainer } from "@/components/app/page-container";
import { HomeScreen } from "@/features/home/home-panels";

export const metadata: Metadata = { title: "Overview" };

export default function HomePage() {
  return (
    <PageContainer>
      <HomeScreen />
    </PageContainer>
  );
}
