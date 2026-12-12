import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";

const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  findQuestion: vi.fn(),
  resolveQuestionAnyBatch: vi.fn(),
  findFirst: vi.fn(),
  count: vi.fn(),
  create: vi.fn(),
  sendFlagAlertEmail: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    questionReport: {
      findFirst: mocks.findFirst,
      count: mocks.count,
      create: mocks.create,
    },
  },
}));
vi.mock("@/lib/auth", () => ({ getCurrentUser: mocks.getCurrentUser }));
vi.mock("@/lib/adminAlert", () => ({ sendFlagAlertEmail: mocks.sendFlagAlertEmail }));
vi.mock("@/lib/questionLookup.server", () => ({
  findQuestion: mocks.findQuestion,
  resolveQuestionAnyBatch: mocks.resolveQuestionAnyBatch,
}));

const entry = {
  subject: "physics",
  batch: 1,
  question: {
    id: "phy-125",
    topic: "Optics",
    question: "The diagram shows a lens. The image formed is",
    options: ["alpha", "beta", "gamma", "delta"],
    answer: 0,
  },
};

function req(body: unknown) {
  return new Request("http://localhost/api/question-reports", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getCurrentUser.mockResolvedValue({ id: "user-1", name: "Ada", email: "ada@example.com" });
  mocks.sendFlagAlertEmail.mockResolvedValue(true);
  mocks.findQuestion.mockResolvedValue(entry);
  mocks.resolveQuestionAnyBatch.mockResolvedValue(entry);
  mocks.findFirst.mockResolvedValue(null);
  mocks.count.mockResolvedValue(0);
  mocks.create.mockResolvedValue({ id: "rep-1" });
});

describe("POST /api/question-reports", () => {
  it("requires sign-in", async () => {
    mocks.getCurrentUser.mockResolvedValue(null);
    const res = await POST(req({ subject: "physics", questionId: "phy-125", reason: "typo" }));
    expect(res.status).toBe(401);
  });

  it("stores an open report — nothing is hidden or changed", async () => {
    const res = await POST(
      req({ subject: "physics", batch: 1, questionId: "phy-125", reason: "missing-diagram" }),
    );
    expect(res.status).toBe(200);
    expect(mocks.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          userId: "user-1",
          subject: "physics",
          batch: 1,
          questionId: "phy-125",
          reason: "missing-diagram",
        }),
      }),
    );
    // No status is set by the student: the model default is "open".
    const data = mocks.create.mock.calls[0][0].data;
    expect(data).not.toHaveProperty("status");
  });

  it("exam-room report (no batch) resolves the set server-side", async () => {
    const res = await POST(req({ subject: "physics", questionId: "phy-125", reason: "wrong-answer" }));
    expect(res.status).toBe(200);
    expect(mocks.create.mock.calls[0][0].data.batch).toBe(1);
  });

  it("ambiguous id across sets is stored batch-less, still accepted", async () => {
    mocks.resolveQuestionAnyBatch.mockResolvedValue("ambiguous");
    const res = await POST(req({ subject: "physics", questionId: "phy-125", reason: "typo" }));
    expect(res.status).toBe(200);
    expect(mocks.create.mock.calls[0][0].data.batch).toBeNull();
  });

  it("refuses a question that does not exist", async () => {
    mocks.resolveQuestionAnyBatch.mockResolvedValue(null);
    const res = await POST(req({ subject: "physics", questionId: "phy-999", reason: "typo" }));
    expect(res.status).toBe(404);
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("re-reporting the same open question returns the existing report", async () => {
    mocks.findFirst.mockResolvedValue({ id: "rep-old" });
    const res = await POST(
      req({ subject: "physics", batch: 1, questionId: "phy-125", reason: "typo" }),
    );
    const body = await res.json();
    expect(body).toMatchObject({ ok: true, id: "rep-old", alreadyReported: true });
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("daily cap brakes spam", async () => {
    mocks.count.mockResolvedValue(20);
    const res = await POST(
      req({ subject: "physics", batch: 1, questionId: "phy-125", reason: "typo" }),
    );
    expect(res.status).toBe(429);
  });
});
