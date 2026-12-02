import { describe, expect, it } from "vitest";
import {
  clearInProgress,
  loadInProgress,
  saveInProgress,
  type InProgressSession,
} from "./inProgress";
import type { AssembledExam, PracticeQuestion } from "./jamb";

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

function makeQuestion(id: string): PracticeQuestion {
  return {
    id,
    topic: "Test Topic",
    question: `Question ${id}?`,
    options: ["A", "B", "C", "D"],
    answer: 0,
    explanation: "Because.",
  };
}

function makeExam(): AssembledExam {
  const questions = [makeQuestion("q-1"), makeQuestion("q-2"), makeQuestion("q-3")].map(
    (q) => ({ ...q, subject: "physics" as const }),
  );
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

  it("clearing drops the saved session so a later visit starts fresh", () => {
    const storage = memoryStorage();
    const key = "practice:physics:timed=0:shuffle=0";
    saveInProgress(storage, key, makeSession());
    clearInProgress(storage, key);
    expect(loadInProgress(storage, key)).toBeNull();
  });
});
