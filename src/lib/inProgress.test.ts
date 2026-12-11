import { describe, expect, it } from "vitest";
import {
  clearInProgress,
  clearLeaveSubmitted,
  loadInProgress,
  loadLeaveSubmitted,
  markLeaveSubmitted,
  previousGroupSessionKey,
  saveInProgress,
  type InProgressSession,
} from "./inProgress";
import type { ClientExam, ClientQuestion } from "./jamb";
import type { ExamShell } from "./examDelivery";

/** A small in-memory stand-in for sessionStorage. */
function memoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (key: string) => store.get(key) ?? null,
    key: (index: number) => [...store.keys()][index] ?? null,
    removeItem: (key: string) => {
      store.delete(key);
    },
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
  };
}

function makeQuestion(id: string): ClientQuestion {
  return {
    id,
    topic: "Test Topic",
    question: `Question ${id}?`,
    options: ["A", "B", "C", "D"],
    subject: "physics",
  };
}

function makeExam(): ClientExam {
  const questions = [makeQuestion("q-1"), makeQuestion("q-2"), makeQuestion("q-3")];
  return {
    mode: "practice",
    title: "Physics Practice",
    durationMin: null,
    sections: [{ subject: "physics", questions }],
    questions,
  };
}

function makeSession(): InProgressSession {
  return {
    exam: makeExam(),
    answers: [0, null, 2],
    order: [2, 0, 1],
    current: 1,
    startedAt: 1700000000000,
    finishedSections: [],
    activeSection: 0,
  };
}

describe("in-progress session storage", () => {
  it("round-trips a saved session, exam and all", () => {
    const storage = memoryStorage();
    const session = makeSession();
    saveInProgress(storage, "practice:physics:timed=0:shuffle=0", session);
    expect(loadInProgress(storage, "practice:physics:timed=0:shuffle=0")).toEqual(session);
  });

  it("round-trips a shell save — ids only, never a stem", () => {
    // A save written after the delivery fix holds the shell,
    // so resuming refetches the stems from the pinned exam
    // instead of reading them out of storage.
    const storage = memoryStorage();
    const shell: ExamShell = {
      mode: "practice",
      title: "Physics Practice",
      durationMin: null,
      sections: [{ subject: "physics", questionIds: ["q-1", "q-2", "q-3"] }],
      questionIds: ["q-1", "q-2", "q-3"],
    };
    const session: InProgressSession = {
      shell,
      answers: [0, null, 2],
      order: [2, 0, 1],
      current: 1,
      startedAt: 1700000000000,
      finishedSections: [],
      activeSection: 0,
    };
    saveInProgress(storage, "practice:physics:timed=0:shuffle=0", session);
    const raw = storage.getItem("tg-jamb-in-progress:practice:physics:timed=0:shuffle=0")!;
    expect(raw).not.toContain("Question q-1?");
    const loaded = loadInProgress(storage, "practice:physics:timed=0:shuffle=0");
    expect(loaded).toEqual(session);
    expect(loaded?.shell).toEqual(shell);
    expect(loaded?.exam).toBeUndefined();
  });

  it("rejects a shell save whose ids do not fit its sections", () => {
    const storage = memoryStorage();
    const session = {
      shell: {
        mode: "practice",
        title: "Physics Practice",
        durationMin: null,
        sections: [{ subject: "physics", questionIds: ["q-1", "q-1"] }],
        questionIds: ["q-1", "q-1"],
      },
      answers: [0, null],
      order: [1, 0],
      current: 0,
      startedAt: 1700000000000,
    };
    storage.setItem("tg-jamb-in-progress:bad-shell", JSON.stringify(session));
    expect(loadInProgress(storage, "bad-shell")).toBeNull();
  });

  it("prefers the shell when a save carries both a shell and an exam", () => {
    const storage = memoryStorage();
    const session = makeSession();
    const both = {
      ...session,
      shell: {
        mode: "practice",
        title: "Physics Practice",
        durationMin: null,
        sections: [{ subject: "physics", questionIds: ["q-1", "q-2", "q-3"] }],
        questionIds: ["q-1", "q-2", "q-3"],
      },
    };
    storage.setItem("tg-jamb-in-progress:both", JSON.stringify(both));
    const loaded = loadInProgress(storage, "both");
    expect(loaded?.shell?.questionIds).toEqual(["q-1", "q-2", "q-3"]);
    expect(loaded?.exam).toBeUndefined();
    expect(loaded?.answers).toEqual(session.answers);
  });

  it("returns null when nothing was saved", () => {
    expect(loadInProgress(memoryStorage(), "mock:english:shuffle=1")).toBeNull();
  });

  it("keeps different tests apart", () => {
    const storage = memoryStorage();
    saveInProgress(storage, "practice:physics:timed=0:shuffle=0", makeSession());
    expect(loadInProgress(storage, "practice:chemistry:timed=0:shuffle=0")).toBeNull();
    expect(loadInProgress(storage, "mock:english:shuffle=1")).toBeNull();
  });

  it("returns null for corrupt or mismatched saves, never throws", () => {
    const storage = memoryStorage();
    storage.setItem("tg-jamb-in-progress:bad-json", "{not json");
    expect(loadInProgress(storage, "bad-json")).toBeNull();

    storage.setItem(
      "tg-jamb-in-progress:short-answers",
      JSON.stringify({ ...makeSession(), answers: [0] }),
    );
    expect(loadInProgress(storage, "short-answers")).toBeNull();

    storage.setItem(
      "tg-jamb-in-progress:no-exam",
      JSON.stringify({ ...makeSession(), exam: null }),
    );
    expect(loadInProgress(storage, "no-exam")).toBeNull();
  });

  it("loads a save from before section progress, with nothing finished", () => {
    const storage = memoryStorage();
    const session = makeSession();
    const oldSession = {
      exam: session.exam,
      answers: session.answers,
      order: session.order,
      current: session.current,
      startedAt: session.startedAt,
    };
    storage.setItem("tg-jamb-in-progress:old-save", JSON.stringify(oldSession));
    const loaded = loadInProgress(storage, "old-save");
    expect(loaded).not.toBeNull();
    expect(loaded?.finishedSections).toEqual([]);
    expect(loaded?.activeSection).toBeUndefined();
  });

  it("strips the answer key from a save written before the fix", () => {
    // A session saved before the answers were kept server-side
    // still carries the answer key. Loading it must not hand the
    // student the answers to the questions they have not
    // answered yet.
    const storage = memoryStorage();
    const session = makeSession();
    const exam = session.exam!;
    const oldStyle = {
      ...session,
      exam: {
        ...exam,
        questions: exam.questions.map((q) => ({
          ...q,
          answer: 0,
          explanation: "Because.",
        })),
        sections: exam.sections.map((s) => ({
          ...s,
          questions: s.questions.map((q) => ({ ...q, answer: 0, explanation: "Because." })),
        })),
      },
    };
    storage.setItem("tg-jamb-in-progress:old-save", JSON.stringify(oldStyle));
    const loaded = loadInProgress(storage, "old-save");
    expect(loaded).not.toBeNull();
    const loadedExam = loaded!.exam!;
    for (const q of loadedExam.questions) {
      expect(q).not.toHaveProperty("answer");
      expect(q).not.toHaveProperty("explanation");
    }
    expect(JSON.stringify(loadedExam)).not.toContain("answer");
    // The rest of the session still loads: same answers, order
    // and position, so the student resumes where they stopped.
    expect(loaded!.answers).toEqual(session.answers);
    expect(loaded!.order).toEqual(session.order);
    expect(loaded!.current).toBe(session.current);
  });

  it("clearing drops the saved session so a later visit starts fresh", () => {
    const storage = memoryStorage();
    const key = "practice:physics:timed=0:shuffle=0";
    saveInProgress(storage, key, makeSession());
    clearInProgress(storage, key);
    expect(loadInProgress(storage, key)).toBeNull();
  });
});

describe("leave auto-submit marker", () => {
  it("round-trips the sitting it submitted", () => {
    const storage = memoryStorage();
    const key = "mock:mathematics,physics,chemistry:shuffle=1:batch=1:group=1";
    expect(loadLeaveSubmitted(storage, key)).toBeNull();
    markLeaveSubmitted(storage, key, 1700000000000);
    expect(loadLeaveSubmitted(storage, key)).toBe(1700000000000);
  });

  it("keeps different tests apart, and a later sitting replaces the marker", () => {
    const storage = memoryStorage();
    markLeaveSubmitted(storage, "mock:a", 1700000000000);
    markLeaveSubmitted(storage, "mock:b", 1700003600000);
    expect(loadLeaveSubmitted(storage, "mock:a")).toBe(1700000000000);
    expect(loadLeaveSubmitted(storage, "mock:b")).toBe(1700003600000);
    // The same test taken again later is a new sitting: its
    // leave submit replaces the marker, so the old sitting's
    // marker never blocks the new one's resume.
    markLeaveSubmitted(storage, "mock:a", 1700007200000);
    expect(loadLeaveSubmitted(storage, "mock:a")).toBe(1700007200000);
  });

  it("clearing drops the marker, and corrupt markers read as none", () => {
    const storage = memoryStorage();
    const key = "mock:a";
    markLeaveSubmitted(storage, key, 1700000000000);
    clearLeaveSubmitted(storage, key);
    expect(loadLeaveSubmitted(storage, key)).toBeNull();
    storage.setItem(`tg-jamb-leave-submitted:${key}`, "not json");
    expect(loadLeaveSubmitted(storage, key)).toBeNull();
    storage.setItem(`tg-jamb-leave-submitted:${key}`, JSON.stringify({ startedAt: "soon" }));
    expect(loadLeaveSubmitted(storage, key)).toBeNull();
  });
});

describe("previousGroupSessionKey", () => {
  it("names the same mock one group earlier in the 1..7 cycle", () => {
    expect(
      previousGroupSessionKey("mock:physics,chemistry,biology:shuffle=1:batch=2:group=3"),
    ).toBe("mock:physics,chemistry,biology:shuffle=1:batch=2:group=2");
    expect(previousGroupSessionKey("mock:physics:shuffle=1:batch=1:group=1")).toBe(
      "mock:physics:shuffle=1:batch=1:group=7",
    );
  });

  it("returns null for practice keys and out-of-range groups", () => {
    expect(
      previousGroupSessionKey("practice:physics:count=40:timed=1:shuffle=1:batch=1"),
    ).toBeNull();
    expect(previousGroupSessionKey("mock:physics:shuffle=1:batch=1:group=8")).toBeNull();
    expect(previousGroupSessionKey("mock:physics:shuffle=1:batch=1")).toBeNull();
  });
});
