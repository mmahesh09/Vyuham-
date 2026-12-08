/**
 * POST /internal/pdf  {"token": "<signed print token>", "page_size": "A4" | "Letter", "landscape": false}
 *
 * Renders a dashboard report to PDF with Forme, no browser needed. Called by the report worker
 * (backend/app/reports/pdf.py) instead of opening the print page in Chromium. The signed print token
 * is the only credential: the backend checks it when this route loads the dashboard, exactly as the
 * print page does. Errors come back as JSON {error}: 404 for an expired or unknown token (the worker
 * fails the report), 502 when the backend can't be reached (the worker falls back to Chromium).
 */
import { SeverityNumber } from "@opentelemetry/api-logs";
import { after } from "next/server";

import type { Dashboard, DashboardView } from "@/features/dashboards/api";
import { renderDashboardPdf } from "@/features/reports/pdf-document";
import { posthogLogProvider } from "@/instrumentation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BACKEND_URL = (process.env.BACKEND_URL ?? "http://127.0.0.1:8000").replace(/\/$/, "");
const posthogPdfLogger = posthogLogProvider?.getLogger("posthog.pdf-render");

async function load<T>(path: string): Promise<{ ok: true; data: T } | { ok: false; status: number; error: string }> {
  let res: Response;
  try {
    res = await fetch(`${BACKEND_URL}${path}`, { cache: "no-store", signal: AbortSignal.timeout(30_000) });
  } catch (e) {
    console.error(`[pdf] couldn't load ${path} from the API:`, e instanceof Error ? e.name : e);
    return { ok: false, status: 502, error: "The PDF renderer couldn't reach the API." };
  }
  if (res.ok) return { ok: true, data: (await res.json()) as T };
  const body = (await res.json().catch(() => null)) as { detail?: unknown } | null;
  return { ok: false, status: res.status === 404 ? 404 : 502, error: typeof body?.detail === "string" ? body.detail : `The API answered ${res.status}.` };
}

export async function POST(request: Request) {
  // Route handlers can be frozen after a response; flush after it without delaying PDF delivery.
  after(async () => {
    await posthogLogProvider?.forceFlush().catch(() => {});
  });

  const body = (await request.json().catch(() => null)) as { token?: unknown; page_size?: unknown; landscape?: unknown } | null;
  if (!body || typeof body.token !== "string" || !body.token) {
    posthogPdfLogger?.emit({
      body: "PDF render rejected",
      severityNumber: SeverityNumber.WARN,
      attributes: { event: "pdf_render_rejected", reason: "missing_print_token" },
    });
    return Response.json({ error: "Missing print token." }, { status: 400 });
  }
  const t = encodeURIComponent(body.token);
  const [meta, view] = await Promise.all([load<Dashboard>(`/print/dashboards/${t}`), load<DashboardView>(`/print/dashboards/${t}/view`)]);
  const respondToFailure = (failure: { ok: false; status: number; error: string }) => {
    posthogPdfLogger?.emit({
      body: "PDF render failed",
      severityNumber: SeverityNumber.ERROR,
      attributes: { event: "pdf_render_failed", status_code: failure.status },
    });
    return Response.json({ error: failure.error }, { status: failure.status });
  };
  if (!meta.ok) return respondToFailure(meta);
  if (!view.ok) return respondToFailure(view);

  const pageSize = body.page_size === "Letter" ? "Letter" : "A4";
  const bytes = await renderDashboardPdf(meta.data, view.data, { pageSize, landscape: body.landscape === true });
  posthogPdfLogger?.emit({
    body: "PDF rendered",
    severityNumber: SeverityNumber.INFO,
    attributes: {
      event: "pdf_rendered",
      page_size: pageSize,
      landscape: body.landscape === true,
      response_bytes: bytes.byteLength,
    },
  });
  return new Response(Buffer.from(bytes), {
    headers: { "Content-Type": "application/pdf", "Cache-Control": "no-store", "X-PDF-Renderer": "forme" },
  });
}
