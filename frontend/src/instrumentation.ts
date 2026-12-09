import type { Instrumentation } from "next";
import { BatchLogRecordProcessor, LoggerProvider } from "@opentelemetry/sdk-logs";
import { OTLPLogExporter } from "@opentelemetry/exporter-logs-otlp-http";
import { resourceFromAttributes } from "@opentelemetry/resources";

const posthogToken = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN?.trim();
const posthogHost = process.env.NEXT_PUBLIC_POSTHOG_HOST?.trim();

// This provider is intentionally separate from the global provider: only logs explicitly emitted
// through it leave this application for PostHog.
export const posthogLogProvider = posthogToken && posthogHost
  ? new LoggerProvider({
      resource: resourceFromAttributes({ "service.name": "vyuham-web" }),
      processors: [
        new BatchLogRecordProcessor({
          exporter: new OTLPLogExporter({
            url: new URL("/i/v1/logs", posthogHost).toString(),
            headers: {
              Authorization: `Bearer ${posthogToken}`,
              "Content-Type": "application/json",
            },
          }),
        }),
      ],
    })
  : null;

/**
 * Server start-up hooks, each off unless configured.
 *
 * Tracing: OpenTelemetry for the Next.js server (auth routes, the /api proxy, server rendering) when
 * OTEL_EXPORTER_OTLP_ENDPOINT is set. Uses the standard OTEL_* variables, the same ones as the backend
 * (backend/app/telemetry.py), so both send to one OTLP backend such as Traceway. Calls to the backend
 * carry the trace context, so a request shows up as one trace across both.
 *
 * Errors: the Sentry SDK, sending server errors to a self-hosted GlitchTip, when SENTRY_DSN is set.
 * With tracing also on, Sentry leaves OpenTelemetry to @vercel/otel and only reports errors.
 */
const otel = !!(process.env.OTEL_EXPORTER_OTLP_ENDPOINT || process.env.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT);
const sentryDsn = process.env.SENTRY_DSN;

export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs" && !posthogLogProvider && process.env.NODE_ENV !== "production") {
    const missingVariable = posthogToken ? "NEXT_PUBLIC_POSTHOG_HOST" : "NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN";
    console.warn(
      `${missingVariable} variable required by PostHog is missing or un-configured, this causes events to be silently missed. This error stops appearing once ${missingVariable} is configured`,
    );
  }
  if (otel) {
    const { registerOTel } = await import("@vercel/otel");
    const backend = process.env.BACKEND_URL;
    registerOTel({
      serviceName: process.env.OTEL_SERVICE_NAME || "vyuham-web",
      // Same labels as the backend, so Grafana can split by environment and deploy.
      attributes: {
        "deployment.environment": process.env.VERCEL_ENV || process.env.NODE_ENV || "development",
        ...(process.env.VERCEL_GIT_COMMIT_SHA ? { "service.version": process.env.VERCEL_GIT_COMMIT_SHA.slice(0, 12) } : {}),
      },
      instrumentationConfig: { fetch: { propagateContextUrls: backend ? [backend] : [] } },
    });
  }
  if (sentryDsn && process.env.NEXT_RUNTIME === "nodejs") {
    const Sentry = await import("@sentry/nextjs");
    Sentry.init({
      dsn: sentryDsn,
      environment: process.env.SENTRY_ENVIRONMENT || process.env.NODE_ENV,
      release: process.env.RELEASE || undefined,
      // No cookies, headers, bodies or query strings leave the server or browser; users only by opaque id.
      dataCollection: { userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false },
      tracesSampleRate: 0,
      // With @vercel/otel running, let it own the tracer provider; Sentry only reports errors.
      enableOpenTelemetrySetup: !otel,
    });
  }
}

/** The visitor's PostHog id from the browser SDK's cookie, so a server error joins their session. */
function posthogDistinctId(headers: Record<string, string | string[] | undefined>): string | undefined {
  const cookie = [headers.cookie].flat().join("; ");
  const raw = cookie.match(new RegExp(`(?:^|;\\s*)ph_${posthogToken}_posthog=([^;]+)`))?.[1];
  if (!raw) return undefined;
  try {
    return (JSON.parse(decodeURIComponent(raw)) as { distinct_id?: string }).distinct_id;
  } catch {
    return undefined;
  }
}

/**
 * Server-side errors to PostHog Error Tracking (the browser SDK covers the client: capture_exceptions in
 * instrumentation-client.ts). Sent immediately, because a serverless function can stop as soon as it answers.
 * Only the path (no query string), method and route go with the error; no cookies or headers.
 */
async function capturePosthogRequestError(...[error, request, context]: Parameters<Instrumentation.onRequestError>) {
  if (!posthogToken) return;
  const { PostHog } = await import("posthog-node");
  const client = new PostHog(posthogToken, { host: posthogHost, flushAt: 1, flushInterval: 0 });
  try {
    await client.captureExceptionImmediate(error, {
      distinctId: posthogDistinctId(request.headers),
      properties: {
        $current_url: request.path.split("?")[0],
        method: request.method,
        route_path: context.routePath,
        route_type: context.routeType,
        router_kind: context.routerKind,
        runtime: process.env.NEXT_RUNTIME,
      },
    });
  } finally {
    await client.shutdown();
  }
}

/** Errors thrown while rendering server components and route handlers. */
export const onRequestError: Instrumentation.onRequestError = async (...args) => {
  await Promise.allSettled([
    capturePosthogRequestError(...args),
    sentryDsn ? import("@sentry/nextjs").then((Sentry) => Sentry.captureRequestError(...args)) : null,
  ]);
};
