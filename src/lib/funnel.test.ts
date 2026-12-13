import { describe, expect, it, vi } from "vitest";
import { buildFunnelReport } from "./funnel";

const mocks = vi.hoisted(() => ({
  findMany: vi.fn(),
}));

vi.mock("./prisma", () => ({
  prisma: { user: { findMany: mocks.findMany } },
}));

function user(overrides: Record<string, unknown> = {}) {
  return {
    utmSource: null,
    utmMedium: null,
    utmCampaign: null,
    examSessions: [],
    attempts: [],
    subscriptions: [],
    ...overrides,
  };
}

function session(viewedCount: number) {
  return { viewedIndices: Array.from({ length: viewedCount }, (_, i) => i) };
}

function attempt(answeredCount: number, total = 40) {
  return {
    answers: Array.from({ length: total }, (_, i) => (i < answeredCount ? 0 : null)),
  };
}

describe("buildFunnelReport", () => {
  it("reports zeros and no rows for an empty database", async () => {
    mocks.findMany.mockResolvedValue([]);
    const report = await buildFunnelReport();
    expect(report).not.toBeNull();
    expect(report?.totals.signups).toBe(0);
    expect(report?.totals.rates.firstTest).toBeNull();
    expect(report?.rows).toEqual([]);
  });

  it("counts each stage and groups by first-touch attribution", async () => {
    mocks.findMany.mockResolvedValue([
      // Facebook group, jamb-practice: signed up, never started.
      user({ utmSource: "facebook", utmMedium: "group", utmCampaign: "jamb-practice" }),
      // Facebook group, jamb-practice: started and viewed 10
      // stems, but finished no attempt — viewing alone no longer
      // reaches the 10-question point.
      user({
        utmSource: "facebook",
        utmMedium: "group",
        utmCampaign: "jamb-practice",
        examSessions: [session(10)],
      }),
      // Nairaland thread: started, finished a test with exactly
      // 10 answered, paid once.
      user({
        utmSource: "nairaland",
        utmMedium: "thread",
        utmCampaign: "jamb-practice",
        examSessions: [session(3)],
        attempts: [attempt(10)],
        subscriptions: [{ id: "sub-1" }],
      }),
      // Direct (no tagged link): viewed 10 stems and finished a
      // test with 15 answered; paid twice — a renewal.
      user({
        examSessions: [session(10)],
        attempts: [attempt(15)],
        subscriptions: [{ id: "sub-2" }, { id: "sub-3" }],
      }),
      // Facebook profile: started, viewed 9 stems and finished
      // with 9 answered — short of the 10-question point.
      user({
        utmSource: "facebook",
        utmMedium: "profile",
        utmCampaign: "jamb-practice",
        examSessions: [session(9)],
        attempts: [attempt(9)],
      }),
    ]);
    const report = await buildFunnelReport();
    expect(report?.totals).toMatchObject({
      signups: 5,
      firstTest: 4,
      tenReached: 2,
      paywallShown: 2,
      paid: 2,
      renewed: 1,
    });
    expect(report?.totals.rates).toMatchObject({
      firstTest: 0.8,
      tenReached: 0.4,
      paid: 0.4,
      renewedOfPaid: 0.5,
    });

    const byKey = new Map(
      (report?.rows ?? []).map((row) => [
        `${row.attribution.source} / ${row.attribution.medium} / ${row.attribution.campaign}`,
        row,
      ]),
    );
    // Most signups first.
    expect(report?.rows[0]?.attribution.source).toBe("facebook");
    expect(byKey.get("facebook / group / jamb-practice")).toMatchObject({
      signups: 2,
      firstTest: 1,
      tenReached: 0,
      paywallShown: 0,
      paid: 0,
      renewed: 0,
    });
    expect(byKey.get("nairaland / thread / jamb-practice")).toMatchObject({
      signups: 1,
      firstTest: 1,
      tenReached: 1,
      paywallShown: 1,
      paid: 1,
      renewed: 0,
    });
    expect(byKey.get("(direct) / (direct) / (direct)")).toMatchObject({
      signups: 1,
      firstTest: 1,
      tenReached: 1,
      paywallShown: 1,
      paid: 1,
      renewed: 1,
    });
    expect(byKey.get("facebook / profile / jamb-practice")).toMatchObject({
      signups: 1,
      firstTest: 1,
      tenReached: 0,
      paywallShown: 0,
      paid: 0,
    });
  });

  it("treats malformed JSON counters as zero", async () => {
    mocks.findMany.mockResolvedValue([
      user({
        examSessions: [{ viewedIndices: "not-an-array" }],
        attempts: [{ answers: null }],
      }),
    ]);
    const report = await buildFunnelReport();
    expect(report?.totals).toMatchObject({ signups: 1, firstTest: 1, tenReached: 0 });
  });

  it("filters signups by the date range", async () => {
    mocks.findMany.mockResolvedValue([]);
    const from = new Date("2026-12-01T00:00:00.000Z");
    const to = new Date("2026-12-09T23:59:59.000Z");
    const report = await buildFunnelReport({ from, to });
    expect(mocks.findMany).toHaveBeenCalledWith({
      where: { createdAt: { gte: from, lte: to } },
      select: expect.anything(),
    });
    expect(report?.from).toBe(from.toISOString());
    expect(report?.to).toBe(to.toISOString());
  });
});
