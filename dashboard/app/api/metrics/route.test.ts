import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase", () => ({
  supabaseApiKey: vi.fn(),
  fetchDashboardRows: vi.fn(),
}));

import { GET } from "./route";
import { fetchDashboardRows, supabaseApiKey } from "@/lib/supabase";

const mockedKey = vi.mocked(supabaseApiKey);
const mockedFetch = vi.mocked(fetchDashboardRows);

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
});

describe("GET /api/metrics cache headers", () => {
  it("returns CDN cache headers on a successful live snapshot", async () => {
    mockedKey.mockReturnValue("test-key");
    mockedFetch.mockResolvedValue({ jobs: [], attention: [] });

    const response = await GET(new Request("http://localhost/api/metrics?range=14d"));
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe(
      "public, s-maxage=30, stale-while-revalidate=60",
    );
    expect(response.headers.get("CDN-Cache-Control")).toBe(
      "public, s-maxage=30, stale-while-revalidate=60",
    );
  });

  it("returns no-store when refresh=1", async () => {
    mockedKey.mockReturnValue("test-key");
    mockedFetch.mockResolvedValue({ jobs: [], attention: [] });

    const response = await GET(new Request("http://localhost/api/metrics?range=14d&refresh=1"));
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(response.headers.get("CDN-Cache-Control")).toBeNull();
  });

  it("returns no-store on missing-key 503 responses", async () => {
    mockedKey.mockReturnValue(null);
    vi.stubEnv("NODE_ENV", "production");

    const response = await GET(new Request("http://localhost/api/metrics"));
    expect(response.status).toBe(503);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(mockedFetch).not.toHaveBeenCalled();
  });

  it("returns no-store on upstream 502 responses", async () => {
    mockedKey.mockReturnValue("test-key");
    mockedFetch.mockRejectedValue(new Error("Supabase HTTP 500"));

    const response = await GET(new Request("http://localhost/api/metrics"));
    expect(response.status).toBe(502);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });
});
