import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";

const mocks = vi.hoisted(() => ({
  buildFunnelReport: vi.fn(),
}));

vi.mock("@/lib/funnel", () => ({
  buildFunnelReport: mocks.buildFunnelReport,
}));

const REPORT = {
  from: null,
  to: null,
  generatedAt: "2026-12-09T18:00:00.000Z",
  totals: {
    attribution: { source: "(all)", medium: "(all)", campaign: "(all)" },
    signups: 2,
    firstTest: 1,
    tenReached: 1,
    paywallShown: 1,
    paid: 1,
    renewed: 0,
    rates: { firstTest: 0.5, tenReached: 0.5, paywallShown: 0.5, paid: 0.5, renewedOfPaid: 0 },
  },
  rows: [],
};

function getRequest(path = "/api/admin/funnel", token?: string): Request {
  return new Request(`http://localhost${path}`, {
    headers: token ? { "x-funnel-token": token } : {},
  });
}

beforeEach(() => {
  process.env.FUNNEL_REPORT_TOKEN = "report-token";
  mocks.buildFunnelReport.mockResolvedValue(REPORT);
});

afterEach(() => {
  delete process.env.FUNNEL_REPORT_TOKEN;
  mocks.buildFunnelReport.mockClear();
});

describe("GET /api/admin/funnel", () => {
  it("serves the report to a request with the right token", async () => {
    const response = await GET(getRequest("/api/admin/funnel", "report-token"));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(REPORT);
    expect(mocks.buildFunnelReport).toHaveBeenCalledWith({
      from: undefined,
      to: undefined,
    });
  });

  it("passes a date range through to the report", async () => {
    const response = await GET(
      getRequest("/api/admin/funnel?from=2026-12-01&to=2026-12-09", "report-token"),
    );
    expect(response.status).toBe(200);
    expect(mocks.buildFunnelReport).toHaveBeenCalledWith({
      from: new Date("2026-12-01"),
      to: new Date("2026-12-09"),
    });
  });

  it("refuses a request with no token, and with the wrong token", async () => {
    expect((await GET(getRequest())).status).toBe(401);
    expect((await GET(getRequest("/api/admin/funnel", "wrong"))).status).toBe(401);
    expect(mocks.buildFunnelReport).not.toHaveBeenCalled();
  });

  it("fails closed when no token is configured", async () => {
    delete process.env.FUNNEL_REPORT_TOKEN;
    const response = await GET(getRequest("/api/admin/funnel", "report-token"));
    expect(response.status).toBe(503);
    expect(mocks.buildFunnelReport).not.toHaveBeenCalled();
  });

  it("rejects a value that is not a date", async () => {
    const response = await GET(
      getRequest("/api/admin/funnel?from=not-a-date", "report-token"),
    );
    expect(response.status).toBe(400);
    expect(mocks.buildFunnelReport).not.toHaveBeenCalled();
  });

  it("reports 503 when the account storage is not set up", async () => {
    mocks.buildFunnelReport.mockResolvedValue(null);
    const response = await GET(getRequest("/api/admin/funnel", "report-token"));
    expect(response.status).toBe(503);
  });
});
