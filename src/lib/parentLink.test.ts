import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createParentLink,
  hashParentToken,
  isParentLinkUsable,
  listParentLinks,
  resolveParentView,
  revokeParentLink,
  MAX_LIVE_PARENT_LINKS,
  PARENT_LINK_DAYS,
} from "./parentLink";

const mocks = vi.hoisted(() => ({
  count: vi.fn(),
  create: vi.fn(),
  findMany: vi.fn(),
  findUnique: vi.fn(),
  updateMany: vi.fn(),
  attemptFindMany: vi.fn(),
  activityFindMany: vi.fn(),
  waecFindMany: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    parentLink: {
      count: mocks.count,
      create: mocks.create,
      findMany: mocks.findMany,
      findUnique: mocks.findUnique,
      updateMany: mocks.updateMany,
    },
    attempt: { findMany: mocks.attemptFindMany },
    studyActivity: { findMany: mocks.activityFindMany },
    waecSession: { findMany: mocks.waecFindMany },
  },
}));

const NOW = new Date("2026-12-12T12:00:00Z");

beforeEach(() => {
  vi.clearAllMocks();
  mocks.count.mockResolvedValue(0);
  mocks.create.mockResolvedValue({ id: "link-1" });
  mocks.attemptFindMany.mockResolvedValue([]);
  mocks.activityFindMany.mockResolvedValue([]);
  mocks.waecFindMany.mockResolvedValue([]);
});

describe("createParentLink", () => {
  it("stores only the hash; the plain token comes back once", async () => {
    const result = await createParentLink("user-1", "Mummy", NOW);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.token).toMatch(/^[0-9a-f]{64}$/);
    const stored = mocks.create.mock.calls[0][0].data;
    expect(stored.tokenHash).toBe(hashParentToken(result.token));
    expect(stored.tokenHash).not.toBe(result.token);
    expect(JSON.stringify(stored)).not.toContain(result.token);
    expect(stored.label).toBe("Mummy");
    expect(result.expiresAt.getTime() - NOW.getTime()).toBe(PARENT_LINK_DAYS * 86_400_000);
  });

  it("refuses a 4th live link", async () => {
    mocks.count.mockResolvedValue(MAX_LIVE_PARENT_LINKS);
    const result = await createParentLink("user-1", undefined, NOW);
    expect(result).toEqual({ ok: false, error: "too-many-links" });
    expect(mocks.create).not.toHaveBeenCalled();
  });
});

describe("revokeParentLink", () => {
  it("is scoped to the student's own links", async () => {
    mocks.updateMany.mockResolvedValue({ count: 1 });
    await expect(revokeParentLink("user-1", "link-1", NOW)).resolves.toBe(true);
    expect(mocks.updateMany).toHaveBeenCalledWith({
      where: { id: "link-1", userId: "user-1", revokedAt: null },
      data: { revokedAt: NOW },
    });
  });

  it("someone else's link id revokes nothing", async () => {
    mocks.updateMany.mockResolvedValue({ count: 0 });
    await expect(revokeParentLink("user-2", "link-1", NOW)).resolves.toBe(false);
  });
});

describe("isParentLinkUsable", () => {
  it("live, revoked and expired", () => {
    const future = new Date(NOW.getTime() + 1000);
    const past = new Date(NOW.getTime() - 1000);
    expect(isParentLinkUsable({ expiresAt: future, revokedAt: null }, NOW)).toBe(true);
    expect(isParentLinkUsable({ expiresAt: future, revokedAt: NOW }, NOW)).toBe(false);
    expect(isParentLinkUsable({ expiresAt: past, revokedAt: null }, NOW)).toBe(false);
  });
});

describe("resolveParentView", () => {
  const token = "a".repeat(64);
  const liveRow = {
    userId: "user-1",
    expiresAt: new Date(NOW.getTime() + 86_400_000),
    revokedAt: null,
    user: { name: "Adaeze Okafor" },
  };

  it("unknown, revoked, expired and malformed tokens all resolve to null", async () => {
    mocks.findUnique.mockResolvedValue(null);
    await expect(resolveParentView(token, NOW)).resolves.toBeNull();

    mocks.findUnique.mockResolvedValue({ ...liveRow, revokedAt: NOW });
    await expect(resolveParentView(token, NOW)).resolves.toBeNull();

    mocks.findUnique.mockResolvedValue({
      ...liveRow,
      expiresAt: new Date(NOW.getTime() - 1000),
    });
    await expect(resolveParentView(token, NOW)).resolves.toBeNull();

    await expect(resolveParentView("not-a-token", NOW)).resolves.toBeNull();
    await expect(resolveParentView("", NOW)).resolves.toBeNull();
  });

  it("looks up by hash, never by plain token", async () => {
    mocks.findUnique.mockResolvedValue(liveRow);
    await resolveParentView(token, NOW);
    expect(mocks.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { tokenHash: hashParentToken(token) } }),
    );
  });

  it("parent view: first name, aggregates, countdown, gift link — no answers/email", async () => {
    mocks.findUnique.mockResolvedValue(liveRow);
    mocks.attemptFindMany.mockResolvedValue([
      {
        userId: "user-1",
        mode: "mock",
        title: "Mock",
        totalScore: 248,
        totalPossible: 400,
        correct: 100,
        total: 180,
        breakdown: [],
        answers: Array.from({ length: 180 }, () => 1),
        questions: Array.from({ length: 180 }, () => ({
          topic: "Ecology",
          subject: "biology",
          answer: 0,
          question: "SECRET STEM",
          explanation: "SECRET",
        })),
        createdAt: new Date("2026-12-11T12:00:00Z"),
      },
    ]);
    const view = await resolveParentView(token, NOW);
    expect(view).not.toBeNull();
    expect(view?.studentFirstName).toBe("Adaeze");
    expect(view?.giftHref).toBe(`/parent/${token}/gift`);
    expect(view?.countdown.daysToUtme).toBe(93);
    expect(view?.summary.projected?.latest).toBe(248);
    expect(view?.summary.weakTopics[0]?.topic).toBe("Ecology");
    const serialised = JSON.stringify(view);
    expect(serialised).not.toContain("SECRET");
    expect(serialised).not.toContain("Okafor");
    expect(serialised).not.toContain("@");
  });
});

describe("listParentLinks", () => {
  it("never selects the token hash", async () => {
    mocks.findMany.mockResolvedValue([]);
    await listParentLinks("user-1");
    const select = mocks.findMany.mock.calls[0][0].select;
    expect(select).not.toHaveProperty("tokenHash");
  });
});
