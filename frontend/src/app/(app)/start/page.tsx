import type { Metadata } from "next";
import { Suspense } from "react";

import { PageContainer } from "@/components/app/page-container";
import { StartScreen } from "@/features/start/start-screen";

export const metadata: Metadata = { title: "Get started" };

export default function StartPage() {
  return (
    <PageContainer width="medium">
      {/* The step is in the URL (useSearchParams), so refresh and Back keep your place. */}
      <Suspense>
        <StartScreen />
      </Suspense>
    </PageContainer>
  );
}
