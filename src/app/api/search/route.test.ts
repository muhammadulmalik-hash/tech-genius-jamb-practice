import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";

const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  hasActiveSubscription: vi.fn(),
  getQuestionBatch: vi.fn(),
  loadSearchEntries: vi.fn(),
  isBlocked: vi.fn(),
  recordHit: vi.fn(),
  bookmarkFindMany: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: { bookmark: { findMany: mocks.bookmarkFindMany } },
}));
vi.mock("@/lib/auth", () => ({ getCurrentUser: mocks.getCurrentUser }));
vi.mock("@/lib/subscription", () => ({
  hasActiveSubscription: mocks.hasActiveSubscription,
  getQuestionBatch: mocks.getQuestionBatch,
}));
vi.mock("@/lib/questionLookup.server", () => ({
  loadSearchEntries: mocks.loadSearchEntries,
}));
vi.mock("@/lib/rateLimit", () => ({
  isBlocked: mocks.isBlocked,
  recordHit: mocks.recordHit,
  retryAfterMessage: () => "Try again in a minute.",
}));

const entry = (i: number) => ({
  subject: "biology",
  batch: 1,
  question: {
    id: `bio-${i}`,
    topic: "Photosynthesis",
    question: `Photosynthesis question ${i} ` + "with a long stem ".repeat(10),
    options: ["alpha", "beta", "gamma", "delta"],
    answer: 0,
    explanation: "secret",
  },
});

function req(qs: string) {
  return new Request(`http://localhost/api/search?${qs}`);
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getCurrentUser.mockResolvedValue({ id: "user-1" });
  mocks.getQuestionBatch.mockResolvedValue(1);
  mocks.loadSearchEntries.mockResolvedValue(Array.from({ length: 30 }, (_, i) => entry(i)));
  mocks.isBlocked.mockResolvedValue({ blocked: false, retryAfterSeconds: 0 });
  mocks.recordHit.mockResolvedValue({ blocked: false, retryAfterSeconds: 0 });
  mocks.bookmarkFindMany.mockResolvedValue([]);
});

describe("GET /api/search", () => {
  it("requires sign-in", async () => {
    mocks.getCurrentUser.mockResolvedValue(null);
    const res = await GET(req("q=photosynthesis"));
    expect(res.status).toBe(401);
  });

  it("non-subscriber: at most 10 truncated previews, no options or answers", async () => {
    mocks.hasActiveSubscription.mockResolvedValue(false);
    const res = await GET(req("q=photosynthesis&page=2"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.subscribed).toBe(false);
    expect(body.totalMatches).toBe(30);
    expect(body.results).toHaveLength(10);
    expect(body.page).toBe(1);
    for (const r of body.results) {
      expect(r.kind).toBe("preview");
      expect(r.stemPreview.length).toBeLessThanOrEqual(71);
      expect(r).not.toHaveProperty("options");
      expect(r).not.toHaveProperty("stem");
    }
    expect(JSON.stringify(body)).not.toContain("alpha");
    expect(JSON.stringify(body)).not.toContain("secret");
  });

  it("subscriber: full questions, paged, still no answer key", async () => {
    mocks.hasActiveSubscription.mockResolvedValue(true);
    const res = await GET(req("q=photosynthesis&page=2"));
    const body = await res.json();
    expect(body.results).toHaveLength(10);
    expect(body.results[0].kind).toBe("full");
    expect(body.results[0].options).toHaveLength(4);
    expect(JSON.stringify(body)).not.toContain("secret");
    expect(body.results[0]).not.toHaveProperty("answer");
  });

  it("searches only the student's current set", async () => {
    mocks.hasActiveSubscription.mockResolvedValue(true);
    mocks.getQuestionBatch.mockResolvedValue(2);
    await GET(req("q=photosynthesis&subject=biology"));
    expect(mocks.loadSearchEntries).toHaveBeenCalledWith(2, "biology");
  });

  it("rejects an empty search and rate-limits walks", async () => {
    mocks.hasActiveSubscription.mockResolvedValue(false);
    expect((await GET(req(""))).status).toBe(400);
    mocks.isBlocked.mockResolvedValue({ blocked: true, retryAfterSeconds: 60 });
    expect((await GET(req("q=photosynthesis"))).status).toBe(429);
  });
});
