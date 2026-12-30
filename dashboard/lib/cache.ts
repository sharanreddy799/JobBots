export const METRICS_CDN_CACHE = "public, s-maxage=30, stale-while-revalidate=60";

export function wantsMetricsRefresh(url: string): boolean {
  return new URL(url).searchParams.get("refresh") === "1";
}

export function metricsCacheHeaders({
  refresh,
  ok,
}: {
  refresh: boolean;
  ok: boolean;
}): Record<string, string> {
  if (!ok || refresh) {
    return { "Cache-Control": "no-store" };
  }
  return {
    "Cache-Control": METRICS_CDN_CACHE,
    "CDN-Cache-Control": METRICS_CDN_CACHE,
  };
}
