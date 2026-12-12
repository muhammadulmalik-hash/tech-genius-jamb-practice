import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";

const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  hasActiveSubscription: vi.fn(),
  entryFindUnique: vi.fn(),
  entryCount: vi.fn(),
  entryCreate: vi.fn(),
  buildLeaguePaper: vi.fn(),
  phase: { value: "open" as string },
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    leagueEntry: {
      findUnique: mocks.entryFindUnique,
      count: mocks.entryCount,
      create: mocks.entryCreate,
    },
  },
}));
vi.mock("@/lib/auth", () => ({ getCurrentUser: mocks.getCurrentUser }));
vi.mock("@/lib/subscription", () => ({ hasActiveSubscription: mocks.hasActiveSubscription }));
vi.mock("@/lib/league", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/league")>();
  return {
    ...actual,
    currentOrNextLeague: () => ({
      leagueId: "2026-12-12",
      opensAt: new Date("2026-12-12T06:00:00Z"),
      lastEntryAt: new Date("2026-12-12T18:00:00Z"),
      closesAt: new Date("2026-12-12T20:00:00Z"),
      phase: mocks.phase.value,
    }),
  };
});
vi.mock("@/lib/league.server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/league.server")>();
  return { ...actual, buildLeaguePaper: mocks.buildLeaguePaper };
});

function req(body: unknown) {
  return new Request("http://localhost/api/league/enter", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

const entryBody = { subjects: ["biology", "chemistry", "physics"], state: "Lagos", centre: null };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.phase.value = "open";
  mocks.getCurrentUser.mockResolvedValue({ id: "user-1" });
  mocks.hasActiveSubscription.mockResolvedValue(true);
  mocks.entryFindUnique.mockResolvedValue(null);
  mocks.entryCount.mockResolvedValue(10);
  mocks.entryCreate.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
    ...data,
    submittedAt: null,
  }));
  mocks.buildLeaguePaper.mockResolvedValue([
    {
      id: "eng-1", subject: "english", topic: "Grammar", question: "Pick one.",
      options: ["a", "b", "c", "d"], answer: 2, explanation: "secret",
    },
  ]);
});

describe("POST /api/league/enter", () => {
  it("enters once, returns shuffled client questions with no answer key", async () => {
    const res = await POST(req(entryBody));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.leagueId).toBe("2026-12-12");
    expect(body.questions).toHaveLength(1);
    expect(body.questions[0]).not.toHaveProperty("answer");
    expect(JSON.stringify(body)).not.toContain("secret");
    expect(mocks.entryCreate).toHaveBeenCalledOnce();
  });

  it("outside the Saturday window entry is refused", async () => {
    mocks.phase.value = "upcoming";
    expect((await POST(req(entryBody))).status).toBe(409);
    expect(mocks.entryCreate).not.toHaveBeenCalled();
  });

  it("non-subscribers cannot enter", async () => {
    mocks.hasActiveSubscription.mockResolvedValue(false);
    expect((await POST(req(entryBody))).status).toBe(403);
  });

  it("capacity cap refuses entry when the league is full", async () => {
    mocks.entryCount.mockResolvedValue(300);
    expect((await POST(req(entryBody))).status).toBe(409);
    expect(mocks.entryCreate).not.toHaveBeenCalled();
  });

  it("already submitted: one attempt only", async () => {
    mocks.entryFindUnique.mockResolvedValue({
      subjects: entryBody.subjects,
      submittedAt: new Date(),
      score: 250,
      deadline: new Date(),
    });
    const res = await POST(req(entryBody));
    expect(res.status).toBe(409);
    expect((await res.json()).score).toBe(250);
  });

  it("re-entering an unsubmitted attempt resumes the same deadline", async () => {
    const deadline = new Date("2026-12-12T15:00:00Z");
    mocks.entryFindUnique.mockResolvedValue({
      subjects: entryBody.subjects,
      submittedAt: null,
      score: null,
      deadline,
    });
    const res = await POST(req(entryBody));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.resumed).toBe(true);
    expect(body.deadline).toBe(deadline.toISOString());
    expect(mocks.entryCreate).not.toHaveBeenCalled();
  });
});
