import type { Metadata } from "next";

import { PageContainer } from "@/components/app/page-container";
import { AiActivityScreen } from "@/features/intelligence/ai-activity-screen";

export const metadata: Metadata = { title: "AI activity" };

export default function AiActivityPage() {
  return (
    <PageContainer>
      <AiActivityScreen />
    </PageContainer>
  );
}
