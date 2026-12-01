import { Code2, Upload } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { PageContainer } from "@/components/app/page-container";
import { PageHeader } from "@/components/app/page-header";
import { Button } from "@/components/ui/button";
import { AskBox } from "@/features/command/ask-box";
import { GettingStarted, Overview, TodayLabel, UnreadLink } from "@/features/home/home-panels";

export const metadata: Metadata = { title: "Overview" };

export default function HomePage() {
  return (
    <PageContainer>
      <PageHeader
        title="Overview"
        meta={
          <>
            <TodayLabel />
            <UnreadLink />
          </>
        }
        actions={
          <>
            <Button variant="outline" nativeButton={false} render={<Link href="/sql" />}>
              <Code2 aria-hidden /> New query
            </Button>
            <Button nativeButton={false} render={<Link href="/data" />}>
              <Upload aria-hidden /> Add data
            </Button>
          </>
        }
      />
      {/* useSearchParams (?q= from the command menu) needs a Suspense boundary. */}
      <div>
        <Suspense fallback={<div className="h-10 rounded-lg border border-line-strong bg-surface" />}>
          <AskBox />
        </Suspense>
      </div>
      <GettingStarted />
      <Overview />
    </PageContainer>
  );
}
