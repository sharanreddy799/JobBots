import { NextResponse } from "next/server";
import { metricsCacheHeaders, wantsMetricsRefresh } from "@/lib/cache";
import { fixtureDashboardRows } from "@/lib/fixture";
import { buildMetricsSnapshot, parseRange } from "@/lib/metrics";
import type { MetricsQuery } from "@/lib/types";
import { fetchDashboardRows, supabaseApiKey } from "@/lib/supabase";

export const dynamic = "force-dynamic";

function queryFromUrl(url: string): MetricsQuery {
  const params = new URL(url).searchParams;
  const page = Number(params.get("page") || "1");
  const pageSize = Number(params.get("pageSize") || params.get("page_size") || "40");
  return {
    range: parseRange(params.get("range")),
    page: Number.isFinite(page) ? page : 1,
    pageSize: Number.isFinite(pageSize) ? pageSize : 40,
    status: params.get("status") || "all",
    lane: params.get("lane") || "all",
    ats: params.get("ats") || "all",
    q: params.get("q") || "",
  };
}

export async function GET(request: Request) {
  const query = queryFromUrl(request.url);
  const refresh = wantsMetricsRefresh(request.url);

  if (!supabaseApiKey()) {
    if (process.env.NODE_ENV !== "production") {
      const now = new Date();
      const { jobs, attention } = fixtureDashboardRows(now);
      const snapshot = buildMetricsSnapshot(jobs, attention, now, query);
      return NextResponse.json(
        { ...snapshot, source: "fixture" },
        { headers: metricsCacheHeaders({ refresh, ok: true }) },
      );
    }
    return NextResponse.json(
      {
        error: "SUPABASE_API_KEY is missing. Set it in the server environment (Vercel project settings or dashboard/.env.local).",
        code: "missing_key",
      },
      { status: 503, headers: metricsCacheHeaders({ refresh, ok: false }) },
    );
  }

  try {
    const now = new Date();
    const { jobs, attention } = await fetchDashboardRows(now, query.range);
    const snapshot = buildMetricsSnapshot(jobs, attention, now, query);
    return NextResponse.json(snapshot, { headers: metricsCacheHeaders({ refresh, ok: true }) });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load metrics";
    return NextResponse.json(
      { error: message, code: "upstream" },
      { status: 502, headers: metricsCacheHeaders({ refresh, ok: false }) },
    );
  }
}
