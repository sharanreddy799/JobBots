import { describe, expect, it } from "vitest";
import { metricsCacheHeaders } from "./cache";

describe("metrics cache headers", () => {
  it("caches successful GET /api/metrics responses on the Vercel CDN for 30s", () => {
    expect(metricsCacheHeaders({ refresh: false, ok: true })).toEqual({
      "Cache-Control": "public, s-maxage=30, stale-while-revalidate=60",
      "CDN-Cache-Control": "public, s-maxage=30, stale-while-revalidate=60",
    });
  });

  it("bypasses cache when the client passes refresh=1", () => {
    expect(metricsCacheHeaders({ refresh: true, ok: true })).toEqual({
      "Cache-Control": "no-store",
    });
  });

  it("never caches 503 or other error responses", () => {
    expect(metricsCacheHeaders({ refresh: false, ok: false })).toEqual({
      "Cache-Control": "no-store",
    });
    expect(metricsCacheHeaders({ refresh: true, ok: false })).toEqual({
      "Cache-Control": "no-store",
    });
  });
});
