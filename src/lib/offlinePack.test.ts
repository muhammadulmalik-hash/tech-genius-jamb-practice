import { describe, expect, it } from "vitest";
import {
  formatPackSize,
  freeRotationSubject,
  freeRotationTopic,
  isPackUsable,
  parsePackRequest,
  parsePackSync,
  selectFullMockQuestions,
  selectPackQuestions,
  subscriberPackExpiry,
  watWeekKey,
  type OfflinePack,
  type PackManifest,
} from "./offlinePack";
import type { PracticeQuestion } from "./jamb";

const bank: PracticeQuestion[] = Array.from({ length: 60 }, (_, i) => ({
  id: `bio-${i}`,
  topic: i % 2 === 0 ? "Ecology" : "Cells",
  question: `Question ${i}?`,
  options: ["a", "b", "c", "d"],
  answer: i % 4,
  explanation: `Why ${i}.`,
  group: (i % 7) + 1,
  ...(i === 0 ? { image: "https://example.test/diagram.png" } : {}),
}));

describe("offline pack selection", () => {
  it("topic pack is capped at 20, on-topic, diagram questions excluded", () => {
    const picked = selectPackQuestions(bank, "topic", { topic: "Ecology" }, "user-1");
    expect(picked.length).toBe(20);
    expect(picked.every((q) => q.topic === "Ecology")).toBe(true);
    expect(picked.some((q) => q.id === "bio-0")).toBe(false);
  });

  it("free pack is capped at 10", () => {
    expect(selectPackQuestions(bank, "free-rotating", { topic: "Cells" }, "u").length).toBe(10);
  });

  it("mock-section pack takes one group only, capped at 40", () => {
    const picked = selectPackQuestions(bank, "mock-section", { group: 3 }, "u");
    expect(picked.length).toBeLessThanOrEqual(40);
    expect(picked.every((q) => bank.find((b) => b.id === q.id)?.group === 3)).toBe(true);
  });

  it("order is per-account: same scope, different students, different order", () => {
    const small = bank.slice(0, 20); // 10 Cells questions, under the cap
    const a = selectPackQuestions(small, "topic", { topic: "Cells" }, "user-a").map((q) => q.id);
    const b = selectPackQuestions(small, "topic", { topic: "Cells" }, "user-b").map((q) => q.id);
    expect(a).not.toEqual(b);
    expect([...a].sort()).toEqual([...b].sort());
  });

  it("unknown scope yields nothing, never an off-scope pack", () => {
    expect(selectPackQuestions(bank, "topic", { topic: "Nope" }, "u")).toEqual([]);
  });
});

describe("pack expiry and rotation", () => {
  it("subscriber expiry is subscription end + 7 days grace", () => {
    const end = new Date("2027-01-10T00:00:00Z");
    expect(subscriberPackExpiry(end).toISOString()).toBe("2027-01-17T00:00:00.000Z");
  });

  it("week key is the WAT Monday and expires next Monday WAT", () => {
    // Saturday 2026-12-12 12:00 WAT = 11:00 UTC.
    const { weekKey, expiresAt } = watWeekKey(new Date("2026-12-12T11:00:00Z"));
    expect(weekKey).toBe("2026-12-07");
    expect(expiresAt.toISOString()).toBe("2026-12-13T23:00:00.000Z"); // Mon 14th 00:00 WAT
  });

  it("rotation is deterministic and cycles subjects/topics", () => {
    expect(freeRotationSubject(0)).toBe("english");
    expect(freeRotationSubject(8)).toBe("english");
    expect(freeRotationTopic(["Cells", "Ecology"], 1)).toBe("Ecology");
    expect(freeRotationTopic([], 1)).toBeNull();
  });

  it("usability checks account and expiry", () => {
    const pack = {
      manifest: { userId: "u1", expiresAt: "2027-01-01T00:00:00Z" },
    } as OfflinePack;
    expect(isPackUsable(pack, "u1", new Date("2026-12-12T00:00:00Z"))).toBe(true);
    expect(isPackUsable(pack, "u2", new Date("2026-12-12T00:00:00Z"))).toBe(false);
    expect(isPackUsable(pack, "u1", new Date("2027-02-01T00:00:00Z"))).toBe(false);
  });

  it("formats sizes for the download screen", () => {
    expect(formatPackSize(512)).toBe("512 B");
    expect(formatPackSize(48 * 1024)).toBe("48 KB");
    expect(formatPackSize(2 * 1024 * 1024)).toBe("2.0 MB");
  });
});

describe("pack request parsing", () => {
  const valid = new Set(["biology", "english"]);
  it("free users cannot name their own scope", () => {
    const parsed = parsePackRequest(
      { kind: "free-rotating", subject: "biology", topic: "Ecology" },
      valid,
    );
    expect(parsed).toEqual({ ok: true, kind: "free-rotating", subject: null, topic: null, group: null });
  });
  it("rejects bad kinds, subjects and groups", () => {
    expect(parsePackRequest({ kind: "everything" }, valid).ok).toBe(false);
    expect(parsePackRequest({ kind: "topic", subject: "nope", topic: "Ecology" }, valid).ok).toBe(false);
    expect(parsePackRequest({ kind: "mock-section", subject: "biology", group: 9 }, valid).ok).toBe(false);
    expect(parsePackRequest({ kind: "topic", subject: "biology", topic: "" }, valid).ok).toBe(false);
  });
});

describe("pack sync parsing", () => {
  const manifest: PackManifest = {
    v: 1,
    packId: "pack-1",
    userId: "u1",
    kind: "topic",
    subject: "biology",
    batch: 1,
    topic: "Ecology",
    group: null,
    questionIds: ["bio-2", "bio-4"],
    issuedAt: "2026-12-12T00:00:00Z",
    expiresAt: "2026-12-20T00:00:00Z",
  };
  const body = {
    clientAttemptId: "attempt-1234",
    answeredAt: "2026-12-19T00:00:00Z",
    answers: [
      { questionId: "bio-2", chosen: 1 },
      { questionId: "bio-4", chosen: null },
    ],
  };
  it("accepts in-pack answers synced after expiry within grace", () => {
    expect(parsePackSync(body, manifest, new Date("2026-12-25T00:00:00Z")).ok).toBe(true);
  });
  it("rejects answers outside the pack, duplicates and bad options", () => {
    const now = new Date("2026-12-19T00:00:00Z");
    expect(parsePackSync({ ...body, answers: [{ questionId: "bio-99", chosen: 0 }] }, manifest, now).ok).toBe(false);
    expect(
      parsePackSync(
        { ...body, answers: [{ questionId: "bio-2", chosen: 0 }, { questionId: "bio-2", chosen: 1 }] },
        manifest,
        now,
      ).ok,
    ).toBe(false);
    expect(parsePackSync({ ...body, answers: [{ questionId: "bio-2", chosen: 7 }] }, manifest, now).ok).toBe(false);
  });
  it("rejects answering after expiry and syncing beyond grace", () => {
    expect(
      parsePackSync({ ...body, answeredAt: "2026-12-21T00:00:00Z" }, manifest, new Date("2026-12-21T00:00:00Z")).ok,
    ).toBe(false);
    expect(parsePackSync(body, manifest, new Date("2027-01-10T00:00:00Z")).ok).toBe(false);
  });
});

describe("full mock pack", () => {
  it("selects English 60 + 3 subjects x40 = 180 from one group", () => {
    const mk = (prefix: string, n: number) => Array.from({length:n},(_,i)=>({
      id:`${prefix}-${i}`, topic:"T", question:"Q?", options:["a","b","c","d"] as [string,string,string,string],
      answer:0, group:2,
    }));
    const banks = [
      {subject:"english" as const, subjectName:"Use of English", bank:mk("eng",70)},
      {subject:"biology" as const, subjectName:"Biology", bank:mk("bio",50)},
      {subject:"chemistry" as const, subjectName:"Chemistry", bank:mk("che",50)},
      {subject:"physics" as const, subjectName:"Physics", bank:mk("phy",50)},
    ];
    const picked = selectFullMockQuestions(banks, 2, "u1");
    expect(picked.length).toBe(180);
    expect(picked.filter(q=>q.subject==="english").length).toBe(60);
    expect(picked.filter(q=>q.subject==="biology").length).toBe(40);
    expect(parsePackRequest({kind:"full-mock",group:2}, new Set(["english"])).ok).toBe(true);
  });
});
