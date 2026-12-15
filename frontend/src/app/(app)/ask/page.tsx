import type { Metadata } from "next";

import { PageContainer } from "@/components/app/page-container";
import { AskScreen } from "@/features/intelligence/ask-screen";

export const metadata: Metadata = { title: "Ask" };

export default function AskPage() {
  return (
    <PageContainer>
      <AskScreen />
    </PageContainer>
  );
}
