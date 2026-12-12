import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";
import { assembleLevelMock, LEVEL_DIAGNOSTIC_ORDER } from "@/lib/levelCheck";
import { loadAllBanks } from "@/lib/questions";
import type { SubjectSlug } from "@/lib/jamb";

const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  getExamPin: vi.fn(),
  isBlocked: vi.fn(),
  recordHit: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {},
}));

vi.mock("@/lib/auth", () => ({
  getCurrentUser: mocks.getCurrentUser,
}));

vi.mock("@/lib/examSession", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/examSession")>();
  return {
    ...actual,
    getExamPin: mocks.getExamPin,
  };
});

vi.mock("@/lib/rateLimit", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/rateLimit")>();
  return {
    ...actual,
    isBlocked: mocks.isBlocked,
    recordHit: mocks.recordHit,
  };
});

const CHOSEN: SubjectSlug[] = ["biology", "chemistry", "physics"];
const SESSION_KEY = "level:mock:biology,chemistry,physics:batch=1:group=1";

async function levelPin() {
  const banks = await loadAllBanks(1);
  const { exam } = assembleLevelMock(CHOSEN, banks, () => 0.5, 1);
  return {
    exam,
    pin: {
      userId: "user-1",
      sessionKey: SESSION_KEY,
      mode: "mock" as const,
      title: exam.title,
      durationMin: exam.durationMin,
      subjects: ["english", ...CHOSEN] as SubjectSlug[],
      sections: exam.sections.map((s) => ({
        subject: s.subject,
        questionIds: s.questions.map((q) => q.id),
      })),
      batch: 1,
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    },
  };
}

function post(body: unknown): Request {
  return new Request("http://localhost/api/level-check", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  mocks.getCurrentUser.mockClear();
  mocks.getExamPin.mockClear();
  mocks.isBlocked.mockClear();
  mocks.recordHit.mockClear();
  mocks.getCurrentUser.mockResolvedValue({ id: "user-1" });
  mocks.getExamPin.mockResolvedValue(null);
  mocks.isBlocked.mockResolvedValue({ blocked: false, retryAfterSeconds: 0 });
  mocks.recordHit.mockResolvedValue({ blocked: false, retryAfterSeconds: 0 });
});

describe("POST /api/level-check", () => {
  it("returns the diagnosis aggregates only — no answers, no explanations", async () => {
    const { exam, pin } = await levelPin();
    mocks.getExamPin.mockResolvedValue(pin);
    // Answer every diagnostic question right except the first.
    const answers = LEVEL_DIAGNOSTIC_ORDER.map((index, i) => ({
      index,
      chosen:
        i === 0
          ? (exam.questions[index].answer + 1) % 4
          : exam.questions[index].answer,
    }));
    const res = await POST(post({ sessionKey: SESSION_KEY, answers }));
    expect(res.status).toBe(200);
    const text = await res.text();
    const data = JSON.parse(text) as {
      diagnosis: {
        correct: number;
        projectedLow: number;
        projectedHigh: number;
        weakestTopic: { topic: string } | null;
      };
    };
    expect(data.diagnosis.correct).toBe(9);
    expect(data.diagnosis.projectedLow).toBeLessThan(
      data.diagnosis.projectedHigh,
    );
    expect(data.diagnosis.weakestTopic?.topic).toBe(exam.questions[0].topic);
    expect(text).not.toContain("explanation");
    expect(text).not.toContain("correctAnswer");
    expect(text).not.toContain(exam.questions[0].question);
  });

  it("refuses a submission naming an 11th question, unscored", async () => {
    const { exam, pin } = await levelPin();
    mocks.getExamPin.mockResolvedValue(pin);
    const answers = LEVEL_DIAGNOSTIC_ORDER.map((index) => ({
      index,
      chosen: exam.questions[index].answer,
    }));
    answers[0] = { index: 4, chosen: 0 };
    const res = await POST(post({ sessionKey: SESSION_KEY, answers }));
    expect(res.status).toBe(400);
    const data = (await res.json()) as { diagnosis?: unknown };
    expect(data.diagnosis).toBeUndefined();
  });

  it("refuses a pin that is not this student's level mock", async () => {
    mocks.getExamPin.mockResolvedValue(null);
    const answers = LEVEL_DIAGNOSTIC_ORDER.map((index) => ({
      index,
      chosen: 0,
    }));
    const res = await POST(post({ sessionKey: SESSION_KEY, answers }));
    expect(res.status).toBe(404);
  });

  it("refuses a non-level session key and a signed-out caller", async () => {
    const answers = LEVEL_DIAGNOSTIC_ORDER.map((index) => ({
      index,
      chosen: 0,
    }));
    const wrongKey = await POST(
      post({ sessionKey: "mock:biology,chemistry,physics", answers }),
    );
    expect(wrongKey.status).toBe(400);
    mocks.getCurrentUser.mockResolvedValue(null);
    const signedOut = await POST(post({ sessionKey: SESSION_KEY, answers }));
    expect(signedOut.status).toBe(401);
  });
});
