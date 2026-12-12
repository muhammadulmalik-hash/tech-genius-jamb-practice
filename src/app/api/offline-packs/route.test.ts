import { beforeEach, describe, expect, it, vi } from "vitest";
import { DELETE, POST } from "./route";

const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  getActiveSubscription: vi.fn(),
  getQuestionBatch: vi.fn(),
  loadQuestionBank: vi.fn(),
  loadSubjectTopics: vi.fn(),
  count: vi.fn(),
  create: vi.fn(),
  deleteMany: vi.fn(),
  claimOfflineMockGroup: vi.fn(),
  releaseOfflineMockDownload: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: { offlinePackDownload: { count: mocks.count, create: mocks.create, deleteMany: mocks.deleteMany } },
}));
vi.mock("@/lib/auth", () => ({ getCurrentUser: mocks.getCurrentUser }));
vi.mock("@/lib/subscription", () => ({
  getActiveSubscription: mocks.getActiveSubscription,
  claimOfflineMockGroup: mocks.claimOfflineMockGroup,
  releaseOfflineMockDownload: mocks.releaseOfflineMockDownload,
  getQuestionBatch: mocks.getQuestionBatch,
}));
vi.mock("@/lib/questions", () => ({ loadQuestionBank: mocks.loadQuestionBank }));
vi.mock("@/lib/questionLookup.server", () => ({ loadSubjectTopics: mocks.loadSubjectTopics }));
vi.mock("@/lib/offlinePack.server", () => ({
  offlinePacksConfigured: () => true,
  signManifest: () => "test-signature",
  manifestHash: () => "hash",
}));

const bank = Array.from({ length: 30 }, (_, i) => ({
  id: `bio-${i}`,
  topic: "Ecology",
  question: `Ecology question ${i}?`,
  options: ["a", "b", "c", "d"],
  answer: 0,
  explanation: "Because.",
  group: 1,
}));

function req(body: unknown) {
  return new Request("http://localhost/api/offline-packs", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getCurrentUser.mockResolvedValue({ id: "user-1" });
  mocks.getQuestionBatch.mockResolvedValue(1);
  mocks.loadQuestionBank.mockResolvedValue(bank);
  mocks.loadSubjectTopics.mockResolvedValue(["Ecology"]);
  mocks.count.mockResolvedValue(0);
  mocks.create.mockResolvedValue({});
  mocks.deleteMany.mockResolvedValue({ count: 0 });
  mocks.claimOfflineMockGroup.mockResolvedValue(1);
  mocks.releaseOfflineMockDownload.mockResolvedValue(undefined);
});

describe("POST /api/offline-packs", () => {
  it("requires sign-in", async () => {
    mocks.getCurrentUser.mockResolvedValue(null);
    expect((await POST(req({ kind: "free-rotating" }))).status).toBe(401);
  });

  it("free user: one rotating pack, capped at 10, server-chosen scope", async () => {
    mocks.getActiveSubscription.mockResolvedValue(null);
    const res = await POST(req({ kind: "free-rotating", subject: "biology", topic: "Ecology" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.pack.questions.length).toBeLessThanOrEqual(10);
    expect(body.pack.manifest.kind).toBe("free-rotating");
    expect(body.pack.manifest.userId).toBe("user-1");
    expect(body.pack.signature).toBe("test-signature");
    expect(body.sizeLabel).toBeTruthy();
  });

  it("free user cannot take a topic pack", async () => {
    mocks.getActiveSubscription.mockResolvedValue(null);
    const res = await POST(req({ kind: "topic", subject: "biology", topic: "Ecology" }));
    expect(res.status).toBe(403);
  });

  it("subscriber topic pack expires subscription end + 7 days, capped at 20", async () => {
    mocks.getActiveSubscription.mockResolvedValue({
      id: "sub-1",
      startsAt: new Date("2026-12-01T00:00:00Z"),
      endsAt: new Date("2026-12-31T00:00:00Z"),
    });
    const res = await POST(req({ kind: "topic", subject: "biology", topic: "Ecology" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.pack.questions).toHaveLength(20);
    expect(body.pack.manifest.expiresAt).toBe("2027-01-07T00:00:00.000Z");
    expect(mocks.create).toHaveBeenCalledOnce();
  });

  it("live-pack cap blocks bulk walking of the bank", async () => {
    mocks.getActiveSubscription.mockResolvedValue({
      id: "sub-1",
      startsAt: new Date(),
      endsAt: new Date(Date.now() + 86400_000),
    });
    mocks.count.mockResolvedValue(5);
    const res = await POST(req({ kind: "topic", subject: "biology", topic: "Ecology" }));
    expect(res.status).toBe(409);
    expect(mocks.create).not.toHaveBeenCalled();
  });
  it("deleted packs free their slot: device recount before the cap", async () => {
    mocks.getActiveSubscription.mockResolvedValue({
      id: "sub-1", startsAt: new Date(), endsAt: new Date(Date.now() + 86400_000),
    });
    mocks.count.mockResolvedValue(4);
    const res = await POST(req({ kind: "topic", subject: "biology", topic: "Ecology", devicePackIds: [] }));
    expect(res.status).toBe(200);
    expect(mocks.deleteMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ id: { notIn: [] } }) }),
    );
  });

  it("expired packs are pruned before counting", async () => {
    mocks.getActiveSubscription.mockResolvedValue(null);
    await POST(req({ kind: "free-rotating" }));
    expect(mocks.deleteMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ expiresAt: expect.anything() }) }),
    );
  });

  it("each full-mock download claims the next group in rotation", async () => {
    mocks.getCurrentUser.mockResolvedValue({
      id: "user-1",
      jambSubjects: ["english", "biology", "chemistry", "physics"],
    });
    mocks.getActiveSubscription.mockResolvedValue({
      id: "sub-1", startsAt: new Date(), endsAt: new Date(Date.now() + 86400_000),
    });
    mocks.loadQuestionBank.mockImplementation(async (slug: string) =>
      [1, 2].flatMap((group) =>
        Array.from({ length: 70 }, (_, i) => ({
          id: `${slug}-g${group}-${i}`, topic: "T", question: `Q ${i}?`,
          options: ["a", "b", "c", "d"], answer: 0, group,
        }))));
    mocks.claimOfflineMockGroup.mockResolvedValueOnce(1).mockResolvedValueOnce(2);

    const first = await (await POST(req({ kind: "full-mock" }))).json();
    const second = await (await POST(req({ kind: "full-mock" }))).json();
    expect(first.pack.manifest.group).toBe(1);
    expect(first.pack.questions).toHaveLength(180);
    expect(second.pack.manifest.group).toBe(2);
    expect(second.pack.questions).toHaveLength(180);
    expect(mocks.claimOfflineMockGroup).toHaveBeenCalledTimes(2);
    expect(mocks.releaseOfflineMockDownload).not.toHaveBeenCalled();
  });

  it("DELETE frees the deleted pack's slot", async () => {
    mocks.count.mockResolvedValue(4);
    const res = await DELETE(new Request("http://localhost/api/offline-packs", {
      method: "DELETE", headers: { "content-type": "application/json" },
      body: JSON.stringify({ packId: "pack-1" }),
    }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ livePacks: 4 });
    expect(mocks.deleteMany).toHaveBeenCalledWith({ where: { id: "pack-1", userId: "user-1" } });
  });
});
