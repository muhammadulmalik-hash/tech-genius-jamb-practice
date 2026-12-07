import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";
import type { ExamQuestion } from "@/lib/jamb";

const mocks = vi.hoisted(() => ({
  findUnique: vi.fn(),
  getCurrentUser: vi.fn(),
  hasActiveSubscription: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: { attempt: { findUnique: mocks.findUnique } },
}));

vi.mock("@/lib/auth", () => ({
  getCurrentUser: mocks.getCurrentUser,
}));

vi.mock("@/lib/subscription", () => ({
  hasActiveSubscription: mocks.hasActiveSubscription,
}));

beforeEach(() => {
  mocks.findUnique.mockClear();
  mocks.getCurrentUser.mockClear();
  mocks.hasActiveSubscription.mockClear();
});

/** 12 English questions, all with correct option 0. */
function fakeQuestions(): ExamQuestion[] {
  return Array.from({ length: 12 }, (_, i) => ({
    id: `eng-${i + 1}`,
    topic: "T",
    question: `Question eng-${i + 1}?`,
    options: ["A", "B", "C", "D"] as [string, string, string, string],
    answer: 0,
    explanation: `Why eng-${i + 1}.`,
    subject: "english" as const,
  }));
}

function fakeAttempt(answers: (number | null)[]) {
  return {
    id: "attempt-1",
    userId: "user-1",
    mode: "mock",
    title: "JAMB Mock Exam",
    questions: fakeQuestions(),
    answers,
  };
}

function getRequest(id = "attempt-1") {
  return new Request(`http://localhost/api/attempts/${id}`);
}

describe("GET /api/attempts/[id]", () => {
  it("returns the whole saved exam to a subscriber", async () => {
    mocks.getCurrentUser.mockResolvedValue({ id: "user-1" });
    mocks.hasActiveSubscription.mockResolvedValue(true);
    const answers = [1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1];
    mocks.findUnique.mockResolvedValue(fakeAttempt(answers));
    const res = await GET(getRequest(), {
      params: Promise.resolve({ id: "attempt-1" }),
    });
    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      questions: ExamQuestion[];
      answers: (number | null)[];
      subscribed: boolean;
    };
    expect(data.subscribed).toBe(true);
    expect(data.questions).toHaveLength(12);
    expect(data.answers).toEqual(answers);
  });

  it("returns only the free-retry set to a non-subscriber, answers aligned", async () => {
    mocks.getCurrentUser.mockResolvedValue({ id: "user-1" });
    mocks.hasActiveSubscription.mockResolvedValue(false);
    // First 10 answered: q1 and q2 wrong, the rest right. The
    // last two were answered too, but only while subscribed —
    // they are outside the free set either way.
    const answers = [1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1];
    mocks.findUnique.mockResolvedValue(fakeAttempt(answers));
    const res = await GET(getRequest(), {
      params: Promise.resolve({ id: "attempt-1" }),
    });
    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      questions: ExamQuestion[];
      answers: (number | null)[];
      subscribed: boolean;
    };
    expect(data.subscribed).toBe(false);
    // Only the two wrong ones from the first 10 answers — the
    // retry room pairs questions and answers by index, so the
    // answers must be subset the same way.
    expect(data.questions.map((q) => q.id)).toEqual(["eng-1", "eng-2"]);
    expect(data.answers).toEqual([1, 1]);
    // No stem, option or explanation from any other question.
    const body = JSON.stringify(data);
    expect(body).not.toContain("Question eng-3?");
    expect(body).not.toContain("Why eng-3.");
    expect(body).not.toContain("Question eng-12?");
  });

  it("returns the first 10 questions to a non-subscriber who answered nothing", async () => {
    mocks.getCurrentUser.mockResolvedValue({ id: "user-1" });
    mocks.hasActiveSubscription.mockResolvedValue(false);
    const answers = Array<number | null>(12).fill(null);
    mocks.findUnique.mockResolvedValue(fakeAttempt(answers));
    const res = await GET(getRequest(), {
      params: Promise.resolve({ id: "attempt-1" }),
    });
    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      questions: ExamQuestion[];
      answers: (number | null)[];
    };
    expect(data.questions.map((q) => q.id)).toEqual(
      Array.from({ length: 10 }, (_, i) => `eng-${i + 1}`),
    );
    expect(data.answers).toEqual(Array(10).fill(null));
  });

  it("refuses another student's attempt", async () => {
    mocks.getCurrentUser.mockResolvedValue({ id: "user-2" });
    mocks.hasActiveSubscription.mockResolvedValue(false);
    mocks.findUnique.mockResolvedValue(fakeAttempt([0]));
    const res = await GET(getRequest(), {
      params: Promise.resolve({ id: "attempt-1" }),
    });
    expect(res.status).toBe(404);
  });

  it("404s a missing attempt", async () => {
    mocks.getCurrentUser.mockResolvedValue({ id: "user-1" });
    mocks.hasActiveSubscription.mockResolvedValue(false);
    mocks.findUnique.mockResolvedValue(null);
    const res = await GET(getRequest(), {
      params: Promise.resolve({ id: "attempt-1" }),
    });
    expect(res.status).toBe(404);
  });

  it("refuses without sign-in", async () => {
    mocks.getCurrentUser.mockResolvedValue(null);
    const res = await GET(getRequest(), {
      params: Promise.resolve({ id: "attempt-1" }),
    });
    expect(res.status).toBe(401);
    expect(mocks.findUnique).not.toHaveBeenCalled();
  });
});
