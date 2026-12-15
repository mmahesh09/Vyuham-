"use client";

import { Suspense } from "react";

import { InlineAlert } from "@/components/app/inline-alert";
import { PageHeader } from "@/components/app/page-header";
import { AskBox } from "@/features/command/ask-box";
import { useAiStatus } from "@/features/platform/api";

/** Ask on its own page: the same question box as Home, with room for the answer. */
export function AskScreen() {
  const ai = useAiStatus();
  return (
    <>
      <PageHeader
        title="Ask"
        description="Ask a question about your data in plain English. Every column, filter and date is checked against your tables before the chart is drawn."
      />
      {ai.data && !ai.data.enabled && (
        <InlineAlert tone="info">AI isn&apos;t set up on this server, so questions are matched by keywords. An administrator can turn AI on.</InlineAlert>
      )}
      {/* useSearchParams (?q= from the command menu) needs a Suspense boundary. */}
      <Suspense fallback={<div className="h-10 rounded-lg border border-line-strong bg-surface" />}>
        <AskBox figure />
      </Suspense>
    </>
  );
}
