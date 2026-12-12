import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";

const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  hasActiveSubscription: vi.fn(),
  getQuestionBatch: vi.fn(),
  findQuestion: vi.fn(),
  cacheFindUnique: vi.fn(),
  cacheUpsert: vi.fn(),
  usageFindUnique: vi.fn(),
  usageUpsert: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    explanationCache: { findUnique: mocks.cacheFindUnique, upsert: mocks.cacheUpsert },
    explanationUsage: { findUnique: mocks.usageFindUnique, upsert: mocks.usageUpsert },
  },
}));
vi.mock("@/lib/auth", () => ({ getCurrentUser: mocks.getCurrentUser }));
vi.mock("@/lib/subscription", () => ({
  hasActiveSubscription: mocks.hasActiveSubscription,
  getQuestionBatch: mocks.getQuestionBatch,
}));
vi.mock("@/lib/questionLookup.server", () => ({ findQuestion: mocks.findQuestion }));

function req(body: unknown) {
  return new Request("http://localhost/api/explain", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getCurrentUser.mockResolvedValue({ id: "user-1" });
  mocks.hasActiveSubscription.mockResolvedValue(true);
  mocks.getQuestionBatch.mockResolvedValue(1);
  mocks.findQuestion.mockResolvedValue({
    subject: "biology",
    batch: 1,
    question: {
      id: "bio-1",
      topic: "Photosynthesis",
      question: "Where does photosynthesis happen?",
      options: ["Roots", "Leaves", "Stem", "Flower"],
      answer: 1,
      explanation: "It happens in the leaves. Chlorophyll traps sunlight.",
    },
  });
  mocks.cacheFindUnique.mockResolvedValue(null);
  mocks.cacheUpsert.mockResolvedValue({});
  mocks.usageFindUnique.mockResolvedValue(null);
  mocks.usageUpsert.mockResolvedValue({ count: 1 });
});

describe("POST /api/explain", () => {
  it("builds a grounded explanation, caches it, counts fair use", async () => {
    const res = await POST(req({ subject: "biology", questionId: "bio-1" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.explanation.correctOption).toBe("B — Leaves");
    expect(body.fromCache).toBe(false);
    expect(body.fairUse).toEqual({ used: 1, limit: 200, remaining: 199 });
    expect(mocks.cacheUpsert).toHaveBeenCalledOnce();
  });

  it("serves the cache when the source fingerprint matches", async () => {
    const { explanationSourceFingerprint, buildGroundedExplanation } = await import(
      "@/lib/groundedExplanation"
    );
    const entry = await mocks.findQuestion();
    mocks.cacheFindUnique.mockResolvedValue({
      sourceHash: explanationSourceFingerprint(entry.question),
      body: buildGroundedExplanation(entry.question),
    });
    const res = await POST(req({ subject: "biology", questionId: "bio-1" }));
    const body = await res.json();
    expect(body.fromCache).toBe(true);
    expect(mocks.cacheUpsert).not.toHaveBeenCalled();
  });

  it("non-subscriber gets no answer key, but sees the counter", async () => {
    mocks.hasActiveSubscription.mockResolvedValue(false);
    const res = await POST(req({ subject: "biology", questionId: "bio-1" }));
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(JSON.stringify(body)).not.toContain("Leaves");
    expect(body.fairUse.limit).toBe(200);
  });

  it("question outside the current set is refused", async () => {
    mocks.findQuestion.mockResolvedValue(null);
    expect((await POST(req({ subject: "biology", questionId: "bio-99" }))).status).toBe(404);
  });

  it("fair-use limit stops at 200 with the counter shown", async () => {
    mocks.usageFindUnique.mockResolvedValue({ count: 200 });
    const res = await POST(req({ subject: "biology", questionId: "bio-1" }));
    expect(res.status).toBe(429);
    expect((await res.json()).fairUse.remaining).toBe(0);
  });
});
