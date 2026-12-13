import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";
import { loadWaecPaper } from "@/lib/waec";

const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  getWaecSession: vi.fn(),
  saveWaecAnswers: vi.fn(),
  hasActiveSubscription: vi.fn(),
}));

const rateLimitMocks = vi.hoisted(() => ({
  isBlocked: vi.fn(),
  recordHit: vi.fn(),
  clientIp: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  getCurrentUser: mocks.getCurrentUser,
}));

vi.mock("@/lib/waecSession", () => ({
  getWaecSession: mocks.getWaecSession,
  saveWaecAnswers: mocks.saveWaecAnswers,
  WAEC_FREE_VIEW_LIMIT: 10,
}));

vi.mock("@/lib/subscription", () => ({
  hasActiveSubscription: mocks.hasActiveSubscription,
}));

/** The limiter itself is tested in rateLimit.test.ts; here it is
 * mocked so the save tests run without the database, and two
 * tests prove the route actually consults it. */
vi.mock("@/lib/rateLimit", () => ({
  WAEC_ANSWERS_USER_RULE: { max: 600, windowMs: 60 * 60 * 1000, blockMs: 60 * 60 * 1000 },
  WAEC_ANSWERS_IP_RULE: { max: 1200, windowMs: 60 * 60 * 1000, blockMs: 60 * 60 * 1000 },
  waecAnswersUserKey: (userId: string) => `waec-answers:user:${userId}`,
  waecAnswersIpKey: (ip: string) => `waec-answers:ip:${ip}`,
  clientIp: rateLimitMocks.clientIp,
  isBlocked: rateLimitMocks.isBlocked,
  recordHit: rateLimitMocks.recordHit,
  retryAfterMessage: (seconds: number) =>
    `Try again in ${Math.max(1, Math.ceil(seconds / 60))} minute(s).`,
}));

// The pinned test for each paper, in paper order by default.
let mathsPin: { questionIds: string[]; subjectSlug: string; year: number };
let mathsIds: string[];

beforeEach(async () => {
  mocks.getCurrentUser.mockReset();
  mocks.getWaecSession.mockReset();
  mocks.saveWaecAnswers.mockReset();
  rateLimitMocks.isBlocked.mockClear();
  rateLimitMocks.recordHit.mockClear();
  rateLimitMocks.clientIp.mockClear();
  mocks.getCurrentUser.mockResolvedValue({ id: "user-1" });
  rateLimitMocks.isBlocked.mockResolvedValue({ blocked: false, retryAfterSeconds: 0 });
  rateLimitMocks.recordHit.mockResolvedValue({ blocked: false, retryAfterSeconds: 0 });
  rateLimitMocks.clientIp.mockReturnValue("1.2.3.4");
  mocks.saveWaecAnswers.mockResolvedValue(true);
  mocks.hasActiveSubscription.mockReset();
  mocks.hasActiveSubscription.mockResolvedValue(false);
  const maths = (await loadWaecPaper("mathematics", 2024))!;
  mathsIds = maths.questions.map((q) => q.id);
  mathsPin = { questionIds: mathsIds, subjectSlug: "mathematics", year: 2024 };
  mocks.getWaecSession.mockImplementation(async (_userId: string, key: string) => {
    if (key === "waec:mathematics:2024") return mathsPin;
    return null;
  });
});

function fullAnswers(chosen: (string | null)[]) {
  return mathsIds.map((id, i) => ({ id, chosen: chosen[i] ?? null }));
}

function postRequest(body: unknown): Request {
  return new Request("http://localhost/api/waec/answers", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("POST /api/waec/answers", () => {
  it("saves the full answers list and returns ok, at position 0 when no position is sent", async () => {
    const answers = fullAnswers(["B", null, "A"]);
    const res = await POST(postRequest({ sessionKey: "waec:mathematics:2024", answers }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(mocks.saveWaecAnswers).toHaveBeenCalledWith(
      "user-1",
      "waec:mathematics:2024",
      answers,
      0,
    );
  });

  it("saves the current position with the answers", async () => {
    const answers = fullAnswers(["B", null, "A"]);
    const res = await POST(
      postRequest({ sessionKey: "waec:mathematics:2024", answers, current: 2 }),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(mocks.saveWaecAnswers).toHaveBeenCalledWith(
      "user-1",
      "waec:mathematics:2024",
      answers,
      2,
    );
  });

  it("refuses an out-of-range or non-integer position", async () => {
    const answers = fullAnswers([]);
    // Mathematics 2024 has mathsIds.length questions: the last
    // valid position is one less than that.
    for (const current of [mathsIds.length, -1, 1.5, "2"]) {
      const res = await POST(
        postRequest({ sessionKey: "waec:mathematics:2024", answers, current }),
      );
      expect(res.status).toBe(400);
    }
    expect(mocks.saveWaecAnswers).not.toHaveBeenCalled();
  });

  it("refuses a signed-out request", async () => {
    mocks.getCurrentUser.mockResolvedValue(null);
    const res = await POST(
      postRequest({ sessionKey: "waec:mathematics:2024", answers: fullAnswers([]) }),
    );
    expect(res.status).toBe(401);
    expect(mocks.saveWaecAnswers).not.toHaveBeenCalled();
  });

  it("refuses a save with no pin (404)", async () => {
    const res = await POST(
      postRequest({ sessionKey: "waec:physics:2024", answers: fullAnswers([]) }),
    );
    expect(res.status).toBe(404);
    expect(mocks.saveWaecAnswers).not.toHaveBeenCalled();
  });

  it("refuses a partial list, an unknown id, and a duplicate id", async () => {
    const partial = fullAnswers(["B"]);
    partial.pop();
    expect(
      (await POST(postRequest({ sessionKey: "waec:mathematics:2024", answers: partial })))
        .status,
    ).toBe(400);

    const unknown = fullAnswers([]);
    unknown[0] = { id: "waec-mat-2024-999", chosen: "A" };
    expect(
      (await POST(postRequest({ sessionKey: "waec:mathematics:2024", answers: unknown })))
        .status,
    ).toBe(400);

    const duplicate = fullAnswers([]);
    duplicate[1] = { id: duplicate[0].id, chosen: "B" };
    expect(
      (await POST(postRequest({ sessionKey: "waec:mathematics:2024", answers: duplicate })))
        .status,
    ).toBe(400);
    expect(mocks.saveWaecAnswers).not.toHaveBeenCalled();
  });

  it("refuses a letter that is not one of the question's options", async () => {
    // Mathematics 2024 is 4-option: E is never a valid letter.
    const answers = fullAnswers([]);
    answers[0] = { id: answers[0].id, chosen: "E" };
    const res = await POST(
      postRequest({ sessionKey: "waec:mathematics:2024", answers }),
    );
    expect(res.status).toBe(400);
    expect(mocks.saveWaecAnswers).not.toHaveBeenCalled();
  });

  it("refuses a malformed body", async () => {
    expect(
      (await POST(postRequest({ sessionKey: "waec:mathematics:2024" }))).status,
    ).toBe(400);
    expect(
      (await POST(postRequest({ sessionKey: "waec:mathematics:2024", answers: "nope" })))
        .status,
    ).toBe(400);
    expect(
      (
        await POST(
          postRequest({
            sessionKey: "waec:mathematics:2024",
            answers: [{ id: mathsIds[0], chosen: 3 }],
          }),
        )
      ).status,
    ).toBe(400);
    expect(mocks.saveWaecAnswers).not.toHaveBeenCalled();
  });

  it("returns 404 when the pin vanished before the write", async () => {
    mocks.saveWaecAnswers.mockResolvedValue(false);
    const res = await POST(
      postRequest({ sessionKey: "waec:mathematics:2024", answers: fullAnswers([]) }),
    );
    expect(res.status).toBe(404);
  });

  it("consults the rate limiter on WAEC-only keys, and refuses when blocked", async () => {
    const res = await POST(
      postRequest({ sessionKey: "waec:mathematics:2024", answers: fullAnswers([]) }),
    );
    expect(res.status).toBe(200);
    expect(rateLimitMocks.isBlocked).toHaveBeenCalledWith("waec-answers:user:user-1");
    expect(rateLimitMocks.isBlocked).toHaveBeenCalledWith("waec-answers:ip:1.2.3.4");
    expect(rateLimitMocks.recordHit).toHaveBeenCalledTimes(2);

    rateLimitMocks.isBlocked.mockResolvedValue({ blocked: true, retryAfterSeconds: 180 });
    const blocked = await POST(
      postRequest({ sessionKey: "waec:mathematics:2024", answers: fullAnswers([]) }),
    );
    expect(blocked.status).toBe(429);
    expect(mocks.saveWaecAnswers).toHaveBeenCalledTimes(1);
  });
});

describe("POST /api/waec/answers — free answer cap", () => {
  it("refuses an 11th answered question for a non-subscriber, storing nothing", async () => {
    const answers = fullAnswers(Array(11).fill("A"));
    const res = await POST(postRequest({ sessionKey: "waec:mathematics:2024", answers, current: 10 }));
    expect(res.status).toBe(402);
    expect((await res.json()).needsSubscription).toBe(true);
    expect(mocks.saveWaecAnswers).not.toHaveBeenCalled();
  });
  it("allows 10 answered for a non-subscriber and 11+ for a subscriber", async () => {
    let res = await POST(postRequest({ sessionKey: "waec:mathematics:2024", answers: fullAnswers(Array(10).fill("A")) }));
    expect(res.status).toBe(200);
    mocks.hasActiveSubscription.mockResolvedValue(true);
    res = await POST(postRequest({ sessionKey: "waec:mathematics:2024", answers: fullAnswers(Array(15).fill("A")) }));
    expect(res.status).toBe(200);
  });
});
