import { NextResponse } from "next/server";
import { fixtureDashboardRows } from "@/lib/fixture";
import { buildMetricsSnapshot } from "@/lib/metrics";
import { fetchDashboardRows, supabaseApiKey } from "@/lib/supabase";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const NO_STORE = { "Cache-Control": "no-store" };

export async function GET() {
  if (!supabaseApiKey()) {
    if (process.env.NODE_ENV !== "production") {
      const now = new Date();
      const { jobs, attention } = fixtureDashboardRows(now);
      const snapshot = buildMetricsSnapshot(jobs, attention, now);
      return NextResponse.json({ ...snapshot, source: "fixture" }, { headers: NO_STORE });
    }
    return NextResponse.json(
      {
        error: "SUPABASE_API_KEY is missing. Set it in the server environment (Vercel project settings or dashboard/.env.local).",
        code: "missing_key",
      },
      { status: 503, headers: NO_STORE },
    );
  }

  try {
    const now = new Date();
    const { jobs, attention } = await fetchDashboardRows(now);
    const snapshot = buildMetricsSnapshot(jobs, attention, now);
    return NextResponse.json(snapshot, { headers: NO_STORE });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load metrics";
    return NextResponse.json(
      { error: message, code: "upstream" },
      { status: 502, headers: NO_STORE },
    );
  }
}
