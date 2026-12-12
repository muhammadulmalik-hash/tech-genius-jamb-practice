import { beforeEach, describe, expect, it, vi } from "vitest";
import { DELETE, GET, POST } from "./route";

const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  hasActiveSubscription: vi.fn(),
  findQuestion: vi.fn(),
  findMany: vi.fn(),
  findUnique: vi.fn(),
  count: vi.fn(),
  upsert: vi.fn(),
  deleteMany: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    bookmark: {
      findMany: mocks.findMany,
      findUnique: mocks.findUnique,
      count: mocks.count,
      upsert: mocks.upsert,
      deleteMany: mocks.deleteMany,
    },
  },
}));
vi.mock("@/lib/auth", () => ({ getCurrentUser: mocks.getCurrentUser }));
vi.mock("@/lib/subscription", () => ({
  hasActiveSubscription: mocks.hasActiveSubscription,
}));
vi.mock("@/lib/questionLookup.server", () => ({ findQuestion: mocks.findQuestion }));

const entry = {
  subject: "biology",
  batch: 1,
  question: {
    id: "bio-1",
    topic: "Cells",
    question: "A long stem about cells ".repeat(8),
    options: ["alpha", "beta", "gamma", "delta"],
    answer: 0,
    explanation: "secret",
  },
};

function req(method: string, body?: unknown) {
  return new Request("http://localhost/api/bookmarks", {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getCurrentUser.mockResolvedValue({ id: "user-1" });
  mocks.hasActiveSubscription.mockResolvedValue(false);
  mocks.findQuestion.mockResolvedValue(entry);
  mocks.findUnique.mockResolvedValue(null);
  mocks.count.mockResolvedValue(0);
  mocks.upsert.mockResolvedValue({ id: "bm-1" });
  mocks.deleteMany.mockResolvedValue({ count: 1 });
  mocks.findMany.mockResolvedValue([
    { id: "bm-1", subject: "biology", batch: 1, questionId: "bio-1", createdAt: new Date() },
  ]);
});

describe("/api/bookmarks", () => {
  it("requires sign-in for every verb", async () => {
    mocks.getCurrentUser.mockResolvedValue(null);
    expect((await GET()).status).toBe(401);
    expect((await POST(req("POST", { subject: "biology", batch: 1, questionId: "bio-1" }))).status).toBe(401);
    expect((await DELETE(req("DELETE", { subject: "biology", batch: 1, questionId: "bio-1" }))).status).toBe(401);
  });

  it("saves a bookmark for a real question, scoped to the user", async () => {
    const res = await POST(req("POST", { subject: "biology", batch: 1, questionId: "bio-1" }));
    expect(res.status).toBe(200);
    expect(mocks.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: { userId: "user-1", subject: "biology", batch: 1, questionId: "bio-1" },
      }),
    );
  });

  it("refuses a question that does not exist in the named set", async () => {
    mocks.findQuestion.mockResolvedValue(null);
    const res = await POST(req("POST", { subject: "biology", batch: 2, questionId: "bio-1" }));
    expect(res.status).toBe(404);
    expect(mocks.upsert).not.toHaveBeenCalled();
  });

  it("non-subscriber notebook list is previews only", async () => {
    const res = await GET();
    const body = await res.json();
    expect(body.bookmarks).toHaveLength(1);
    expect(body.bookmarks[0].kind).toBe("preview");
    expect(JSON.stringify(body)).not.toContain("alpha");
    expect(JSON.stringify(body)).not.toContain("secret");
  });

  it("subscriber notebook list is full, still no answer key", async () => {
    mocks.hasActiveSubscription.mockResolvedValue(true);
    const body = await (await GET()).json();
    expect(body.bookmarks[0].kind).toBe("full");
    expect(body.bookmarks[0].options).toHaveLength(4);
    expect(JSON.stringify(body)).not.toContain("secret");
  });

  it("removes only the caller's bookmark", async () => {
    const res = await DELETE(req("DELETE", { subject: "biology", batch: 1, questionId: "bio-1" }));
    expect(res.status).toBe(200);
    expect(mocks.deleteMany).toHaveBeenCalledWith({
      where: { userId: "user-1", subject: "biology", batch: 1, questionId: "bio-1" },
    });
  });
});
