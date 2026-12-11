"use client";

import { useQuery } from "@tanstack/react-query";

import { StatStrip, type Stat } from "@/components/app/stat-strip";
import { useUsage } from "@/features/platform/api";

const DAYS = 30;

type Ready = { status: "ok" | "unavailable"; checks: Record<string, "ok" | "fail"> };

/** The API's readiness check (database, data folder, Redis). It answers 503 with the same body when something is down. */
function useReady() {
  return useQuery({
    queryKey: ["health", "ready"],
    queryFn: async (): Promise<Ready> => {
      const res = await fetch("/api/health/ready", { cache: "no-store" });
      if (res.status !== 200 && res.status !== 503) throw new Error(`Health check answered ${res.status}`);
      return res.json();
    },
    refetchInterval: 60_000,
  });
}

const bytes = (n: number) => {
  const units = ["B", "KB", "MB", "GB", "TB"];
  let i = 0;
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024;
    i++;
  }
  return `${n.toFixed(n >= 10 || i === 0 ? 0 : 1)} ${units[i]}`;
};
const count = new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 });

/**
 * Platform health and the last 30 days of measured work, for people who may see usage (Perm.USAGE_VIEW).
 * Every figure comes from /health/ready and /usage/summary: nothing is estimated here except cost, and only when the
 * workspace has set its rates.
 */
export function PlatformStrip() {
  const ready = useReady();
  const usage = useUsage(DAYS);
  const m = usage.data?.measured;
  const failures = usage.data?.trend.reduce((sum, d) => sum + d.errors, 0) ?? 0;
  const est = usage.data?.estimated;

  const down = ready.data ? Object.entries(ready.data.checks).filter(([, v]) => v === "fail").map(([k]) => k.replace("_", " ")) : [];
  const health: Stat = ready.isError
    ? { label: "Platform", value: "Unreachable", hint: "The API didn't answer", tone: "bad" }
    : {
        label: "Platform",
        value: ready.data?.status === "ok" ? "Healthy" : down.length ? "Degraded" : "Checking",
        hint: down.length ? `Down: ${down.join(", ")}` : ready.data ? Object.keys(ready.data.checks).join(", ") : undefined,
        tone: down.length ? "bad" : "default",
      };

  if (usage.isError) {
    return <StatStrip stats={[health, { label: `Last ${DAYS} days`, value: "Unavailable", hint: usage.error.message, tone: "warn" }]} />;
  }

  return (
    <section aria-label="Platform health and usage">
      <StatStrip
        loading={usage.isPending}
        stats={[
          health,
          {
            label: "Pipeline runs",
            value: m ? count.format(m.pipeline_runs) : "",
            hint: `${failures} failed job${failures === 1 ? "" : "s"} · ${DAYS} days`,
            tone: failures ? "warn" : "default",
            href: "/pipelines",
          },
          { label: "Storage", value: m ? bytes(m.storage_bytes) : "", hint: m ? `${m.datasets} datasets` : undefined, href: "/data" },
          {
            label: "AI requests",
            value: m ? count.format(m.ai_requests) : "",
            hint: m ? `${count.format(m.ai_input_tokens + m.ai_output_tokens)} tokens · ${DAYS} days` : undefined,
            href: "/usage",
          },
          {
            label: "Estimated cost",
            value: est?.rates_set ? `${est.currency} ${est.total.toFixed(2)}` : "Not set",
            hint: est?.rates_set ? `${DAYS} days, from your rates` : "Add your rates in Workload & cost",
            href: "/usage",
          },
        ]}
      />
    </section>
  );
}
