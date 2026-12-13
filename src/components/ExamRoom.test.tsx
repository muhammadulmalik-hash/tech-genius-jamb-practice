// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import ExamRoom from "./ExamRoom";
import type { ExamShell } from "@/lib/examDelivery";
import type { ClientQuestion } from "@/lib/jamb";
import { EXAM_ACTIVE_ATTRIBUTE, setExamActive } from "@/lib/examLock";

// React 19's act() needs this flag in a test environment.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// jsdom does not implement scrollIntoView; the room calls it when
// jumping between questions.
if (typeof Element !== "undefined" && !Element.prototype.scrollIntoView) {
  Element.prototype.scrollIntoView = () => {};
}

const push = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
}));

const captureMessage = vi.fn();
vi.mock("@sentry/nextjs", () => ({
  captureMessage: (...args: unknown[]) => captureMessage(...args),
}));

/** Three physics questions, client-safe, as the fetch endpoint serves them. */
const QUESTIONS: ClientQuestion[] = ["phy-1", "phy-2", "phy-3"].map((id, i) => ({
  id,
  topic: "Topic",
  question: `Physics question ${i + 1} — ${id}?`,
  options: [`${id} option A`, `${id} option B`, `${id} option C`, `${id} option D`] as [
    string,
    string,
    string,
    string,
  ],
  subject: "physics" as const,
}));

function makeShell(): ExamShell {
  return {
    mode: "practice",
    title: "Physics Practice",
    durationMin: null,
    sections: [{ subject: "physics", questionIds: ["phy-1", "phy-2", "phy-3"] }],
    questionIds: ["phy-1", "phy-2", "phy-3"],
  };
}

/** A longer physics section, so run boundaries fall inside it. */
function makeLongShell(count: number): { shell: ExamShell; questions: ClientQuestion[] } {
  const questions: ClientQuestion[] = Array.from({ length: count }, (_, i) => ({
    id: `phy-${i + 1}`,
    topic: "Topic",
    question: `Physics question ${i + 1} — phy-${i + 1}?`,
    options: [
      `phy-${i + 1} option A`,
      `phy-${i + 1} option B`,
      `phy-${i + 1} option C`,
      `phy-${i + 1} option D`,
    ] as [string, string, string, string],
    subject: "physics" as const,
  }));
  const ids = questions.map((q) => q.id);
  return {
    shell: {
      mode: "practice",
      title: "Physics Practice",
      durationMin: null,
      sections: [{ subject: "physics", questionIds: ids }],
      questionIds: ids,
    },
    questions,
  };
}

/** One stem fetch the room made: a run of indices, or the single view-recording fetch. */
type StemFetchCall =
  | { kind: "run"; indices: number[] }
  | { kind: "single"; index: number };

/** The endpoint's run response: a stem per allowed index, a refused entry per withheld one. */
function runResponse(
  questions: ClientQuestion[],
  indices: number[],
  refused: Set<number> = new Set(),
): Response {
  return {
    ok: true,
    json: async () => ({
      questions: indices.map((index) =>
        refused.has(index)
          ? { index, refused: true }
          : { index, question: questions[index] },
      ),
    }),
  } as Response;
}

describe("ExamRoom question delivery", () => {
  let container: HTMLDivElement;
  let root: Root;
  let fetchMock: ReturnType<typeof vi.fn>;
  let fetchedCalls: StemFetchCall[];

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    sessionStorage.clear();
    setExamActive(null);
    push.mockClear();
    captureMessage.mockClear();
    fetchedCalls = [];
    fetchMock = vi.fn(async (url: string) => {
      const u = new URL(url, "http://localhost");
      const run = u.searchParams.get("indices");
      if (run !== null) {
        const indices = run.split(",").map(Number);
        fetchedCalls.push({ kind: "run", indices });
        return runResponse(QUESTIONS, indices);
      }
      const index = Number(u.searchParams.get("index"));
      fetchedCalls.push({ kind: "single", index });
      return {
        ok: true,
        json: async () => ({ question: QUESTIONS[index] }),
      } as Response;
    });
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    setExamActive(null);
    vi.unstubAllGlobals();
  });

  async function renderRoom(
    shell: ExamShell = makeShell(),
    subscribed = true,
  ) {
    await act(async () => {
      root.render(
        <ExamRoom
          shell={shell}
          shuffle={false}
          autoSubmitOnLeave={false}
          persist
          subscribed={subscribed}
          sessionKey="practice:physics:count=3:timed=0:shuffle=0:batch=1"
          priceNgn={3000}
        />,
      );
    });
  }

  function buttonWith(text: string): HTMLButtonElement {
    const found = [...container.querySelectorAll("button")].find((b) =>
      b.textContent?.includes(text),
    );
    if (!found) throw new Error(`No button with text "${text}"`);
    return found as HTMLButtonElement;
  }

  /** The numbered navigator button for one question (1-based, inside its subject). */
  function navButton(displayNumber: number): HTMLButtonElement {
    const found = container.querySelector(
      `button[aria-label^="Go to question ${displayNumber}"]`,
    );
    if (!found) throw new Error(`No navigator button for question ${displayNumber}`);
    return found as HTMLButtonElement;
  }

  async function click(element: HTMLElement) {
    await act(async () => {
      element.click();
    });
    // Let the question fetch resolve and the room re-render.
    await act(async () => {});
  }

  /** Replace the fetch mock, keeping the call recording above. */
  function mockQuestionFetch(
    respond: (call: StemFetchCall) => Response | Promise<Response>,
  ) {
    fetchMock.mockImplementation(async (url: string) => {
      const u = new URL(url, "http://localhost");
      const run = u.searchParams.get("indices");
      const call: StemFetchCall =
        run !== null
          ? { kind: "run", indices: run.split(",").map(Number) }
          : { kind: "single", index: Number(u.searchParams.get("index")) };
      fetchedCalls.push(call);
      return respond(call);
    });
  }

  function okQuestion(index: number): Response {
    return {
      ok: true,
      json: async () => ({ question: QUESTIONS[index] }),
    } as Response;
  }

  /** Run fetches made, as their index lists. */
  function runFetches(): number[][] {
    return fetchedCalls
      .filter((c): c is Extract<StemFetchCall, { kind: "run" }> => c.kind === "run")
      .map((c) => c.indices);
  }

  /** View-recording (single) fetches made for one question. */
  function recordingFetches(index: number): number {
    return fetchedCalls.filter((c) => c.kind === "single" && c.index === index).length;
  }

  it("loads with no stems: nothing is fetched until the student starts", async () => {
    await renderRoom();
    expect(container.textContent).toContain("Physics Practice");
    expect(container.textContent).toContain("3");
    expect(fetchMock).not.toHaveBeenCalled();
    for (const q of QUESTIONS) {
      expect(container.textContent).not.toContain(q.question);
    }
  });

  it("fetches a run of questions at once — navigating inside it fetches no stems", async () => {
    await renderRoom();
    await click(buttonWith("Start practice"));
    // Starting fetches one run — this section is shorter than
    // a run, so the run is the whole section — and then the
    // view-recording fetch for the question on screen. No
    // other stem fetch is made, and only the first question
    // is shown.
    expect(runFetches()).toEqual([[0, 1, 2]]);
    expect(recordingFetches(0)).toBe(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(container.textContent).toContain(QUESTIONS[0].question);
    expect(container.textContent).not.toContain(QUESTIONS[1].question);
    expect(container.textContent).not.toContain(QUESTIONS[2].question);
    // Moving on shows the cached stem at once — no loading
    // card, no run fetch — and records its view in the
    // background.
    await click(buttonWith("Next"));
    expect(container.textContent).toContain(QUESTIONS[1].question);
    expect(runFetches()).toEqual([[0, 1, 2]]);
    expect(recordingFetches(1)).toBe(1);
    // Going back does not refetch either: the stem is kept
    // for the attempt, and its view is already recorded.
    await click(buttonWith("Previous"));
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(container.textContent).toContain(QUESTIONS[0].question);
  });

  it("fetches the next run in the background before the boundary", async () => {
    const { shell, questions } = makeLongShell(25);
    mockQuestionFetch((call) =>
      call.kind === "run"
        ? runResponse(questions, call.indices)
        : {
            ok: true,
            json: async () => ({ question: questions[call.index] }),
          } as Response,
    );
    await renderRoom(shell);
    await click(buttonWith("Start practice"));
    // One run of 5 up front; the rest of the section is not
    // fetched yet. (Five, not ten: a ten-stem Use of English
    // run is a much bigger payload than a practice run, and
    // it failed outright on slow connections.)
    expect(runFetches()).toEqual([[0, 1, 2, 3, 4]]);
    // Walk to question 3: two cached questions ahead is
    // below the trigger, so the next run is fetched in the
    // background while the student reads — before the
    // boundary at question 6 is reached.
    for (let i = 0; i < 2; i += 1) await click(buttonWith("Next"));
    expect(container.textContent).toContain("Question 3 of 25");
    expect(runFetches()).toEqual([
      [0, 1, 2, 3, 4],
      [5, 6, 7, 8, 9],
    ]);
    // Crossing the boundary is instant: question 6 comes
    // from the cache, with only its view-recording fetch.
    for (let i = 0; i < 3; i += 1) await click(buttonWith("Next"));
    expect(container.textContent).toContain("Question 6 of 25");
    expect(container.textContent).toContain(questions[5].question);
    expect(runFetches()).toHaveLength(2);
    expect(recordingFetches(5)).toBe(1);
  });

  it("a run never crosses into the next subject section", async () => {
    // Two sections: the run from the first covers only its
    // own questions, and no background fetch reaches into the
    // locked subject while the first is open.
    const english: ClientQuestion[] = [1, 2, 3].map((n) => ({
      id: `eng-${n}`,
      topic: "Topic",
      question: `English question ${n} — eng-${n}?`,
      options: [`eng-${n} A`, `eng-${n} B`, `eng-${n} C`, `eng-${n} D`] as [
        string,
        string,
        string,
        string,
      ],
      subject: "english" as const,
    }));
    const all = [...english, ...QUESTIONS];
    const shell: ExamShell = {
      mode: "mock",
      title: "JAMB Mock Exam",
      durationMin: 120,
      sections: [
        { subject: "english", questionIds: english.map((q) => q.id) },
        { subject: "physics", questionIds: QUESTIONS.map((q) => q.id) },
      ],
      questionIds: all.map((q) => q.id),
    };
    mockQuestionFetch((call) =>
      call.kind === "run"
        ? runResponse(all, call.indices)
        : ({
            ok: true,
            json: async () => ({ question: all[call.index] }),
          } as Response),
    );
    await renderRoom(shell);
    await click(buttonWith("Start mock exam"));
    expect(runFetches()).toEqual([[0, 1, 2]]);
    // Walk to the end of English: still no fetch for physics.
    await click(buttonWith("Next"));
    await click(buttonWith("Next"));
    expect(container.textContent).toContain(english[2].question);
    expect(runFetches()).toEqual([[0, 1, 2]]);
    for (const indices of runFetches()) {
      expect(Math.max(...indices)).toBeLessThan(3);
    }
  });

  it("a failed background run is silent — the boundary still loads on display", async () => {
    // The background run fetch drops (the network went while
    // reading) and its automatic retries drop too: no error
    // is shown, and crossing the boundary fetches the run on
    // display, exactly as if no background fetch had run.
    vi.useFakeTimers();
    try {
      const { shell, questions } = makeLongShell(25);
      let backgroundFailing = true;
      mockQuestionFetch((call) => {
        if (call.kind === "run" && call.indices[0] === 5 && backgroundFailing) {
          throw new TypeError("Failed to fetch");
        }
        return call.kind === "run"
          ? runResponse(questions, call.indices)
          : ({
              ok: true,
              json: async () => ({ question: questions[call.index] }),
            } as Response);
      });
      await renderRoom(shell);
      await click(buttonWith("Start practice"));
      // Walk to question 3: the background run for questions
      // 6–10 starts — and keeps failing, silently.
      for (let i = 0; i < 2; i += 1) await click(buttonWith("Next"));
      expect(container.textContent).toContain("Question 3 of 25");
      expect(container.textContent).not.toContain("Could not load this question");
      await act(async () => {
        await vi.advanceTimersByTimeAsync(10000);
      });
      expect(container.textContent).not.toContain("Could not load this question");
      // The connection is back by the boundary: question 6
      // loads on display, with no error card.
      backgroundFailing = false;
      for (let i = 0; i < 3; i += 1) await click(buttonWith("Next"));
      expect(container.textContent).toContain("Question 6 of 25");
      expect(container.textContent).toContain(questions[5].question);
      expect(container.textContent).not.toContain("Could not load this question");
    } finally {
      vi.useRealTimers();
    }
  });

  it("retries a failed run fetch automatically — no error card, view recorded once", async () => {
    // The first run fetch drops (a slow connection), the
    // automatic retry lands: the student sees the loading card
    // and then the question, never the error card.
    vi.useFakeTimers();
    try {
      let attempts = 0;
      mockQuestionFetch((call) => {
        if (call.kind === "run") {
          attempts += 1;
          if (attempts === 1) throw new TypeError("Failed to fetch");
          return runResponse(QUESTIONS, call.indices);
        }
        return okQuestion(call.index);
      });
      await renderRoom();
      await click(buttonWith("Start practice"));
      expect(attempts).toBe(1);
      expect(container.textContent).toContain("Loading question");
      expect(container.textContent).not.toContain("Could not load this question");
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1000);
      });
      expect(attempts).toBe(2);
      expect(container.textContent).toContain(QUESTIONS[0].question);
      expect(container.textContent).not.toContain("Could not load this question");
      // The view was recorded once, when the question opened:
      // leaving and coming back fetches nothing for it again.
      expect(recordingFetches(0)).toBe(1);
      await click(buttonWith("Next"));
      await click(buttonWith("Previous"));
      expect(attempts).toBe(2);
      expect(recordingFetches(0)).toBe(1);
      expect(container.textContent).toContain(QUESTIONS[0].question);
    } finally {
      vi.useRealTimers();
    }
  });

  it("retries a 5xx run fetch automatically", async () => {
    vi.useFakeTimers();
    try {
      let attempts = 0;
      mockQuestionFetch((call) => {
        if (call.kind === "run") {
          attempts += 1;
          if (attempts === 1) {
            return {
              ok: false,
              status: 503,
              json: async () => ({}),
            } as Response;
          }
          return runResponse(QUESTIONS, call.indices);
        }
        return okQuestion(call.index);
      });
      await renderRoom();
      await click(buttonWith("Start practice"));
      expect(container.textContent).not.toContain("Could not load this question");
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1000);
      });
      expect(attempts).toBe(2);
      expect(container.textContent).toContain(QUESTIONS[0].question);
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows the error card only after every automatic attempt has failed", async () => {
    // The connection stays down through the first attempt and
    // all three automatic retries (1s, 2s, 4s apart): only
    // then does the error card show, and its manual retry
    // still works once the connection is back.
    vi.useFakeTimers();
    try {
      let failing = true;
      let attempts = 0;
      mockQuestionFetch((call) => {
        if (call.kind === "run") {
          attempts += 1;
          if (failing) throw new TypeError("Failed to fetch");
          return runResponse(QUESTIONS, call.indices);
        }
        // The single-question fallback fails too: the
        // connection is simply down.
        if (failing) throw new TypeError("Failed to fetch");
        return okQuestion(call.index);
      });
      await renderRoom();
      await click(buttonWith("Start practice"));
      expect(attempts).toBe(1);
      expect(container.textContent).toContain("Loading question");
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1000);
      });
      expect(attempts).toBe(2);
      expect(container.textContent).not.toContain("Could not load this question");
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2000);
      });
      expect(attempts).toBe(3);
      expect(container.textContent).not.toContain("Could not load this question");
      await act(async () => {
        await vi.advanceTimersByTimeAsync(4000);
      });
      // The run's four attempts are done; the room now falls
      // back to fetching just this question, with its own
      // automatic retries — still no error card.
      expect(attempts).toBe(4);
      expect(container.textContent).not.toContain("Could not load this question");
      await act(async () => {
        await vi.advanceTimersByTimeAsync(7000);
      });
      expect(container.textContent).toContain("Could not load this question");
      // The manual retry runs the fetch again — and succeeds
      // now that the connection is back.
      failing = false;
      await click(buttonWith("Try loading the question again"));
      expect(attempts).toBe(5);
      expect(container.textContent).toContain(QUESTIONS[0].question);
      expect(container.textContent).not.toContain("Could not load this question");
    } finally {
      vi.useRealTimers();
    }
  });

  it("falls back to fetching just this question when the run keeps failing", async () => {
    // The run — the biggest payload the room asks for —
    // fails outright through every automatic retry, as a
    // ten-stem Use of English run did on a near-dead
    // connection while Practice loaded fine. Before any
    // error card, the room fetches just this question: one
    // stem succeeds where the run could not, its view is
    // recorded by that fetch exactly once, and the student
    // never sees the error card.
    vi.useFakeTimers();
    try {
      let runAttempts = 0;
      mockQuestionFetch((call) => {
        if (call.kind === "run") {
          runAttempts += 1;
          throw new TypeError("Failed to fetch");
        }
        return okQuestion(call.index);
      });
      await renderRoom();
      await click(buttonWith("Start practice"));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(7000);
      });
      // Four display-run attempts, then the fallback stem
      // lands and the rest of the run is chased in the
      // background (the fifth run attempt).
      expect(runAttempts).toBe(5);
      expect(container.textContent).toContain(QUESTIONS[0].question);
      expect(container.textContent).not.toContain("Could not load this question");
      expect(recordingFetches(0)).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("abandons a hung run fetch and retries instead of loading forever", async () => {
    // A request that hangs on a near-dead connection never
    // fails on its own, so without a cap the automatic retry
    // would never fire. The first attempt hangs until the
    // room abandons it; the retry lands and the question
    // shows.
    vi.useFakeTimers();
    try {
      let runAttempts = 0;
      fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
        const u = new URL(url, "http://localhost");
        const run = u.searchParams.get("indices");
        if (run !== null) {
          const indices = run.split(",").map(Number);
          fetchedCalls.push({ kind: "run", indices });
          runAttempts += 1;
          if (runAttempts === 1) {
            // Hang until the room's timeout aborts the attempt.
            await new Promise((_, reject) => {
              init?.signal?.addEventListener("abort", () =>
                reject(new DOMException("Aborted", "AbortError")),
              );
            });
          }
          return runResponse(QUESTIONS, indices);
        }
        const index = Number(u.searchParams.get("index"));
        fetchedCalls.push({ kind: "single", index });
        return okQuestion(index);
      });
      await renderRoom();
      await click(buttonWith("Start practice"));
      expect(runAttempts).toBe(1);
      expect(container.textContent).toContain("Loading question");
      // The cap abandons the hung attempt; the retry (1s
      // later) lands.
      await act(async () => {
        await vi.advanceTimersByTimeAsync(13000);
      });
      expect(runAttempts).toBe(2);
      expect(container.textContent).toContain(QUESTIONS[0].question);
      expect(container.textContent).not.toContain("Could not load this question");
    } finally {
      vi.useRealTimers();
    }
  });

  it("never retries a budget refusal — the subscribe prompt shows at once", async () => {
    // The run comes back with every stem withheld (the free
    // view budget is spent): the subscribe prompt shows
    // straight away, and no retry is made behind it.
    vi.useFakeTimers();
    try {
      mockQuestionFetch((call) => {
        if (call.kind === "run") {
          return runResponse(QUESTIONS, call.indices, new Set(call.indices));
        }
        return okQuestion(call.index);
      });
      await renderRoom();
      await click(buttonWith("Start practice"));
      expect(container.textContent).toContain(
        "You have viewed your 10 free questions",
      );
      expect(container.textContent).not.toContain("Could not load this question");
      expect(container.textContent).not.toContain(QUESTIONS[0].question);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(10000);
      });
      // No retry was made for the refused run.
      expect(runFetches()).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("reloads once on a 404 instead of showing the error card", async () => {
    // A 404 means the pin the room holds is not one the
    // server can serve (expired, stale, or pre-deployment):
    // one guarded reload re-pins on page load and refresh
    // resumes the sitting. No retry, no error card.
    const reload = vi.fn();
    Object.defineProperty(window, "location", {
      value: { ...window.location, reload },
      configurable: true,
    });
    vi.useFakeTimers();
    try {
      mockQuestionFetch((call) => {
        if (call.kind === "run") {
          return {
            ok: false,
            status: 404,
            json: async () => ({}),
          } as Response;
        }
        return okQuestion(call.index);
      });
      await renderRoom();
      await click(buttonWith("Start practice"));
      expect(reload).toHaveBeenCalledTimes(1);
      expect(container.textContent).not.toContain("Could not load this question");
      await act(async () => {
        await vi.advanceTimersByTimeAsync(10000);
      });
      expect(runFetches()).toHaveLength(1);
      expect(reload).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows the error card and reports the status when a 404 repeats after the reload", async () => {
    const reload = vi.fn();
    Object.defineProperty(window, "location", {
      value: { ...window.location, reload },
      configurable: true,
    });
    // The guarded reload already happened for this test.
    sessionStorage.setItem(
      "tg-question-404-reload:practice:physics:count=3:timed=0:shuffle=0:batch=1",
      "1",
    );
    vi.useFakeTimers();
    try {
      mockQuestionFetch((call) => {
        if (call.kind === "run") {
          return {
            ok: false,
            status: 404,
            json: async () => ({}),
          } as Response;
        }
        return okQuestion(call.index);
      });
      await renderRoom();
      await click(buttonWith("Start practice"));
      // No second reload — the card shows, and Sentry gets
      // the status so the failure is diagnosable.
      expect(reload).not.toHaveBeenCalled();
      expect(container.textContent).toContain("Could not load this question");
      expect(captureMessage).toHaveBeenCalledTimes(1);
      expect(captureMessage.mock.calls[0][1].extra.status).toBe(404);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(10000);
      });
      expect(runFetches()).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("leaving the room cancels a pending retry", async () => {
    vi.useFakeTimers();
    try {
      let attempts = 0;
      mockQuestionFetch((call) => {
        if (call.kind === "run") {
          attempts += 1;
          throw new TypeError("Failed to fetch");
        }
        return okQuestion(call.index);
      });
      await renderRoom();
      await click(buttonWith("Start practice"));
      expect(attempts).toBe(1);
      // The first attempt failed and a retry is waiting out
      // its delay. Leaving the room (unmounting it) abandons
      // that retry: no further fetch is made for the run.
      await act(async () => {
        root.unmount();
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(10000);
      });
      expect(attempts).toBe(1);
      expect(runFetches()).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("answers the fetched question and records it", async () => {
    await renderRoom();
    await click(buttonWith("Start practice"));
    const radio = container.querySelector('input[type="radio"]') as HTMLInputElement;
    await click(radio);
    expect(radio.checked).toBe(true);
    // The answer is recorded against the fetched question: the
    // navigator shows 1 of 3 answered.
    expect(container.textContent).toContain("1 of 3 answered");
    expect(container.textContent).toContain(QUESTIONS[0].question);
  });

  it("resumes a shell save by refetching the stems — the save holds no stems", async () => {
    // A save from a session in progress: the shell, the answers,
    // the order and the position — no question text anywhere.
    const save = {
      shell: makeShell(),
      answers: [0, null, null],
      order: [2, 0, 1],
      current: 1,
      startedAt: Date.now(),
      finishedSections: [],
      activeSection: 0,
    };
    sessionStorage.setItem(
      "tg-jamb-in-progress:practice:physics:count=3:timed=0:shuffle=0:batch=1",
      JSON.stringify(save),
    );
    await renderRoom();
    // Resumed straight into the test, at the saved position —
    // display position 1 shows assembled index order[1] = 0.
    expect(container.textContent).not.toContain("Start practice");
    // The run from the resumed position is fetched — display
    // positions 1 and 2, assembled indices order[1] and
    // order[2] — and the resumed question's view is recorded.
    expect(runFetches()).toEqual([[0, 1]]);
    expect(recordingFetches(0)).toBe(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(container.textContent).toContain(QUESTIONS[0].question);
    expect(container.textContent).toContain("Question 2 of 3");
  });

  it("resumes a legacy save with its own questions and fetches nothing", async () => {
    // A save from before the delivery fix still holds the full
    // client-safe exam: it resumes exactly as before, with no
    // fetch at all.
    const save = {
      exam: {
        mode: "practice",
        title: "Physics Practice",
        durationMin: null,
        sections: [{ subject: "physics", questions: QUESTIONS }],
        questions: QUESTIONS,
      },
      answers: [null, null, null],
      order: [0, 1, 2],
      current: 0,
      startedAt: Date.now(),
      finishedSections: [],
      activeSection: 0,
    };
    sessionStorage.setItem(
      "tg-jamb-in-progress:practice:physics:count=3:timed=0:shuffle=0:batch=1",
      JSON.stringify(save),
    );
    await renderRoom();
    expect(container.textContent).not.toContain("Start practice");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(container.textContent).toContain(QUESTIONS[0].question);
  });

  /**
   * The endpoint's view budget, simulated: a run is
   * check-only and withholds stems past the remaining budget
   * in request order; the single fetch records the view, or
   * refuses an 11th distinct question with a 402.
   */
  function mockBudgetServer(questions: ClientQuestion[]) {
    const recordedViews = new Set<number>();
    const refused402 = {
      ok: false,
      status: 402,
      json: async () => ({ needsSubscription: true, freeViewLimit: 10 }),
    } as Response;
    mockQuestionFetch((call) => {
      if (call.kind === "run") {
        const refused = new Set<number>();
        let newIncluded = 0;
        for (const index of call.indices) {
          if (recordedViews.has(index)) continue;
          if (recordedViews.size + newIncluded < 10) {
            newIncluded += 1;
            continue;
          }
          refused.add(index);
        }
        return runResponse(questions, call.indices, refused);
      }
      if (!recordedViews.has(call.index) && recordedViews.size >= 10) {
        return refused402;
      }
      recordedViews.add(call.index);
      return {
        ok: true,
        json: async () => ({ question: questions[call.index] }),
      } as Response;
    });
    return recordedViews;
  }

  it("a free user's run withholds stems past the budget — opening one meets the paywall, no fetch", async () => {
    const { shell, questions } = makeLongShell(25);
    mockBudgetServer(questions);
    await renderRoom(shell, false);
    await click(buttonWith("Start practice"));
    // Runs of five: questions 1–5, then 6–10 in the
    // background. Walking to question 8 triggers the run for
    // 11–15, but the budget left covers only the first few
    // of those — the tail is withheld.
    expect(runFetches()).toEqual([[0, 1, 2, 3, 4]]);
    for (let i = 0; i < 7; i += 1) await click(buttonWith("Next"));
    expect(container.textContent).toContain("Question 8 of 25");
    expect(runFetches()[runFetches().length - 1]).toEqual([10, 11, 12, 13, 14]);
    // Question 13's stem was withheld: opening it shows the
    // subscribe prompt at once, with no fetch made for it and
    // its stem nowhere on the page.
    const callsBefore = fetchMock.mock.calls.length;
    await click(navButton(13));
    expect(container.textContent).toContain("You have viewed your 10 free questions");
    expect(container.textContent).not.toContain(questions[12].question);
    expect(container.textContent).not.toContain("Could not load this question");
    expect(fetchMock.mock.calls.length).toBe(callsBefore);
    expect(recordingFetches(12)).toBe(0);
  });

  it("cached-but-undisplayed stems never count as views — the 11th opened question meets the paywall", async () => {
    const { shell, questions } = makeLongShell(25);
    const recordedViews = mockBudgetServer(questions);
    await renderRoom(shell, false);
    await click(buttonWith("Start practice"));
    // Open questions 1–10 one by one. Runs have cached stems
    // past question 10 by now, but none of them counts as a
    // view until opened.
    for (let i = 0; i < 9; i += 1) await click(buttonWith("Next"));
    expect(container.textContent).toContain("Question 10 of 25");
    expect(recordedViews.size).toBe(10);
    expect(recordedViews.has(10)).toBe(false);
    expect(recordingFetches(10)).toBe(0);
    // Each opened question's view was recorded exactly once.
    for (let index = 0; index < 10; index += 1) {
      expect(recordingFetches(index)).toBe(1);
    }
    // The 11th distinct question: its stem is in the cache,
    // but the budget is spent — the subscribe prompt shows
    // instead of the stem, exactly as before runs existed.
    await click(buttonWith("Next"));
    expect(container.textContent).toContain("You have viewed your 10 free questions");
    expect(container.textContent).not.toContain(questions[10].question);
    expect(container.textContent).not.toContain("Could not load this question");
    expect(recordingFetches(10)).toBe(1);
    expect(recordedViews.size).toBe(10);
  });
});

describe("ExamRoom leave auto-submit", () => {
  let container: HTMLDivElement;
  let root: Root;
  let fetchMock: ReturnType<typeof vi.fn>;
  // The server's view budget, simulated: a run is check-only
  // and withholds stems past the remaining budget in request
  // order; the single fetch records the view, or refuses an
  // 11th distinct question with a 402 — exactly like the
  // endpoint.
  let recordedViews: Set<number>;

  // Twelve physics questions, so the subscribe prompt (10 free
  // answers) can be reached in a test.
  const LEAVE_QUESTIONS: ClientQuestion[] = Array.from(
    { length: 12 },
    (_, i) => ({
      id: `leave-${i + 1}`,
      topic: "Topic",
      question: `Leave question ${i + 1} — leave-${i + 1}?`,
      options: [
        `leave-${i + 1} option A`,
        `leave-${i + 1} option B`,
        `leave-${i + 1} option C`,
        `leave-${i + 1} option D`,
      ] as [string, string, string, string],
      subject: "physics" as const,
    }),
  );

  function makeLeaveShell(): ExamShell {
    const ids = LEAVE_QUESTIONS.map((q) => q.id);
    return {
      mode: "practice",
      title: "Physics Practice",
      durationMin: null,
      sections: [{ subject: "physics", questionIds: ids }],
      questionIds: ids,
    };
  }

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    sessionStorage.clear();
    setExamActive(null);
    push.mockClear();
    recordedViews = new Set();
    fetchMock = vi.fn(async (url: string) => {
      const u = new URL(url, "http://localhost");
      const run = u.searchParams.get("indices");
      if (run !== null) {
        const indices = run.split(",").map(Number);
        const refused = new Set<number>();
        let newIncluded = 0;
        for (const index of indices) {
          if (recordedViews.has(index)) continue;
          if (recordedViews.size + newIncluded < 10) {
            newIncluded += 1;
            continue;
          }
          refused.add(index);
        }
        return runResponse(LEAVE_QUESTIONS, indices, refused);
      }
      const index = Number(u.searchParams.get("index"));
      if (!recordedViews.has(index) && recordedViews.size >= 10) {
        return {
          ok: false,
          status: 402,
          json: async () => ({ needsSubscription: true, freeViewLimit: 10 }),
        } as Response;
      }
      recordedViews.add(index);
      return {
        ok: true,
        json: async () => ({ question: LEAVE_QUESTIONS[index] }),
      } as Response;
    });
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    setExamActive(null);
    vi.unstubAllGlobals();
  });

  async function renderLeaveRoom() {
    await act(async () => {
      root.render(
        <ExamRoom
          shell={makeLeaveShell()}
          shuffle={false}
          autoSubmitOnLeave
          persist
          subscribed={false}
          sessionKey="practice:physics:count=12:timed=0:shuffle=0:batch=1"
          priceNgn={3000}
        />,
      );
    });
  }

  function buttonWith(text: string): HTMLButtonElement {
    const found = [...container.querySelectorAll("button")].find((b) =>
      b.textContent?.includes(text),
    );
    if (!found) throw new Error(`No button with text "${text}"`);
    return found as HTMLButtonElement;
  }

  /** The numbered navigator button for one question (1-based, inside its subject). */
  function navButton(displayNumber: number): HTMLButtonElement {
    const found = container.querySelector(
      `button[aria-label^="Go to question ${displayNumber}"]`,
    );
    if (!found) throw new Error(`No navigator button for question ${displayNumber}`);
    return found as HTMLButtonElement;
  }

  async function click(element: HTMLElement) {
    await act(async () => {
      element.click();
    });
    await act(async () => {});
  }

  function submittedAttempts(): unknown[][] {
    return fetchMock.mock.calls.filter(([url]) =>
      String(url).includes("/api/attempts"),
    );
  }

  /** The new delivery: viewing/jumping to any question is
   * free, so every stem is served; only answering an 11th
   * distinct question prompts (in the room, not here). */
  function serveAllLeaveQuestions() {
    fetchMock.mockImplementation(async (url: string) => {
      const u = new URL(url, "http://localhost");
      if (u.pathname === "/api/attempts") {
        return { ok: true, json: async () => ({ ok: true }) } as Response;
      }
      const run = u.searchParams.get("indices");
      if (run !== null) {
        return runResponse(LEAVE_QUESTIONS, run.split(",").map(Number));
      }
      const index = Number(u.searchParams.get("index"));
      return {
        ok: true,
        json: async () => ({ question: LEAVE_QUESTIONS[index] }),
      } as Response;
    });
  }

  /** Answer questions 1–10 (option A each), ending on Q10. */
  async function answerFirst10() {
    for (let i = 0; i < 10; i += 1) {
      const radio = container.querySelector(
        'input[type="radio"]',
      ) as HTMLInputElement;
      await click(radio);
      if (i < 9) await click(buttonWith("Next"));
    }
  }

  async function leavePage() {
    await act(async () => {
      window.dispatchEvent(new Event("pagehide"));
    });
    // Let the submit fetch resolve and the room navigate.
    await act(async () => {});
    await act(async () => {});
    await act(async () => {});
  }

  it("does not auto-submit when nothing was answered", async () => {
    await renderLeaveRoom();
    await click(buttonWith("Start practice"));
    await leavePage();
    expect(submittedAttempts()).toHaveLength(0);
    expect(push).not.toHaveBeenCalled();
  });

  it("auto-submits when at least one question was answered", async () => {
    await renderLeaveRoom();
    await click(buttonWith("Start practice"));
    const radio = container.querySelector(
      'input[type="radio"]',
    ) as HTMLInputElement;
    await click(radio);
    expect(container.textContent).toContain("1 of 12 answered");
    await leavePage();
    expect(submittedAttempts()).toHaveLength(1);
    expect(push).toHaveBeenCalledWith("/results");
  });

  it("drops the previous sitting's stored result when it auto-submits, so the results page recovers this sitting", async () => {
    // The previous auto-submitted sitting's result is still in
    // storage when this sitting starts and is auto-submitted.
    // The results page shows a stored result before it looks at
    // the pending submission, so leaving it there re-showed the
    // previous score after consecutive auto-submits.
    await renderLeaveRoom();
    await click(buttonWith("Start practice"));
    // Seed it after Start (starting a sitting drops it too), so
    // this proves the auto-submit itself clears it.
    sessionStorage.setItem(
      "tg-jamb-result",
      JSON.stringify({
        result: { totalScore: 28 },
        sessionKey: "mock:previous",
        startedAt: 1_000,
      }),
    );
    const radio = container.querySelector(
      'input[type="radio"]',
    ) as HTMLInputElement;
    await click(radio);
    await leavePage();
    expect(submittedAttempts()).toHaveLength(1);
    expect(sessionStorage.getItem("tg-jamb-result")).toBeNull();
    const pending = JSON.parse(
      sessionStorage.getItem("tg-jamb-pending-submit") ?? "{}",
    ) as { submission?: { sessionKey?: string } };
    expect(pending.submission?.sessionKey).toBe(
      "practice:physics:count=12:timed=0:shuffle=0:batch=1",
    );
    expect(push).toHaveBeenCalledWith("/results");
  });

  it("does not auto-submit when the subscribe prompt is showing", async () => {
    serveAllLeaveQuestions();
    await renderLeaveRoom();
    await click(buttonWith("Start practice"));
    // Answer 10 questions: the 10th answer brings up no prompt.
    await answerFirst10();
    expect(container.textContent).toContain("10 of 12 answered");
    expect(container.textContent).not.toContain(
      "You have answered your 10 free questions",
    );
    // Viewing the 11th question is free too; only trying to
    // answer it brings up the subscribe prompt.
    await click(buttonWith("Next"));
    expect(container.textContent).toContain(LEAVE_QUESTIONS[10].question);
    expect(container.textContent).not.toContain(
      "You have answered your 10 free questions",
    );
    const radio = container.querySelector(
      'input[type="radio"]',
    ) as HTMLInputElement;
    await click(radio);
    expect(container.textContent).toContain(
      "You have answered your 10 free questions",
    );
    await leavePage();
    expect(submittedAttempts()).toHaveLength(0);
    expect(push).not.toHaveBeenCalled();
  });

  it("a free user can view and jump to any question; the prompt comes only on answering an 11th distinct question, and changing an existing answer stays allowed", async () => {
    serveAllLeaveQuestions();
    await renderLeaveRoom();
    await click(buttonWith("Start practice"));
    // Jump straight past the free answers, both ways: stems
    // show, no prompt — viewing/jumping is free.
    await click(navButton(12));
    expect(container.textContent).toContain("Question 12 of 12");
    expect(container.textContent).toContain(LEAVE_QUESTIONS[11].question);
    await click(navButton(11));
    expect(container.textContent).toContain(LEAVE_QUESTIONS[10].question);
    expect(container.textContent).not.toContain(
      "You have answered your 10 free questions",
    );
    // Answer 10 distinct questions: still no prompt.
    await click(navButton(1));
    await answerFirst10();
    expect(container.textContent).toContain("10 of 12 answered");
    expect(container.textContent).not.toContain(
      "You have answered your 10 free questions",
    );
    // Changing one of the 10 answers stays allowed.
    await click(navButton(1));
    const radios = container.querySelectorAll('input[type="radio"]');
    await click(radios[1] as HTMLInputElement);
    expect(container.textContent).not.toContain(
      "You have answered your 10 free questions",
    );
    expect(container.textContent).toContain("10 of 12 answered");
    expect(
      (container.querySelectorAll('input[type="radio"]')[1] as HTMLInputElement)
        .checked,
    ).toBe(true);
    // Trying to answer an 11th distinct question prompts, and
    // that pick is not recorded.
    await click(navButton(12));
    expect(container.textContent).toContain(LEAVE_QUESTIONS[11].question);
    const radio = container.querySelector(
      'input[type="radio"]',
    ) as HTMLInputElement;
    await click(radio);
    expect(container.textContent).toContain(
      "You have answered your 10 free questions",
    );
    expect(container.textContent).toContain("Submit with my 10 answers");
    // Keep viewing returns to the question, still unanswered.
    await click(buttonWith("Keep viewing questions"));
    expect(container.textContent).toContain(LEAVE_QUESTIONS[11].question);
    expect(container.textContent).toContain("10 of 12 answered");
    expect(container.textContent).not.toContain(
      "You have answered your 10 free questions",
    );
  });

  it("resumes with 10 answers saved straight into taking, not the prompt", async () => {
    serveAllLeaveQuestions();
    sessionStorage.setItem(
      "tg-jamb-in-progress:practice:physics:count=12:timed=0:shuffle=0:batch=1",
      JSON.stringify({
        shell: makeLeaveShell(),
        answers: [...Array(10).fill(0), null, null],
        order: Array.from({ length: 12 }, (_, i) => i),
        current: 10,
        startedAt: Date.now(),
        finishedSections: [],
        activeSection: 0,
      }),
    );
    await renderLeaveRoom();
    // Taking, on question 11, answers kept, no prompt yet.
    expect(container.textContent).not.toContain("Start practice");
    expect(container.textContent).toContain("Question 11 of 12");
    expect(container.textContent).toContain(LEAVE_QUESTIONS[10].question);
    expect(container.textContent).toContain("10 of 12 answered");
    expect(container.textContent).not.toContain(
      "You have answered your 10 free questions",
    );
    // The prompt returns only on answering that 11th question.
    const radio = container.querySelector(
      'input[type="radio"]',
    ) as HTMLInputElement;
    await click(radio);
    expect(container.textContent).toContain(
      "You have answered your 10 free questions",
    );
    expect(container.textContent).toContain("Submit with my 10 answers");
  });

  it("an 11th question shows the subscribe prompt, not a load error", async () => {
    await renderLeaveRoom();
    await click(buttonWith("Start practice"));
    // Open the first 10 questions, one by one: the first run
    // carries them, each opening records its view, and the
    // background run for the questions after them is checked
    // against the budget without recording anything.
    for (let i = 0; i < 10; i += 1) {
      await click(buttonWith("Next"));
    }
    // The 11th question is behind the subscription: the
    // subscribe prompt, not a load error, and its stem —
    // fetched in a run while budget remained — never shows.
    expect(container.textContent).toContain("You have viewed your 10 free questions");
    expect(container.textContent).not.toContain("Could not load this question");
    expect(container.textContent).not.toContain(LEAVE_QUESTIONS[10].question);
    expect(recordedViews.size).toBe(10);
  });

  it("a run-fetched stem never shows once the view budget is spent", async () => {
    await renderLeaveRoom();
    await click(buttonWith("Start practice"));
    // Question 1 is on screen; the first run has cached
    // questions 1–10. Spend the budget on other questions —
    // jumping straight to each one, never opening question 2
    // — until 10 distinct questions are viewed.
    for (const n of [3, 4, 5, 6, 7, 8, 9, 10, 11]) {
      await click(navButton(n));
    }
    expect(recordedViews.size).toBe(10);
    expect(recordedViews.has(1)).toBe(false);
    // Now open question 2: its stem arrived in the first run,
    // but the budget is spent — the subscribe prompt must show
    // instead of the fetched stem.
    await click(navButton(2));
    expect(container.textContent).toContain("You have viewed your 10 free questions");
    expect(container.textContent).not.toContain(LEAVE_QUESTIONS[1].question);
  });

  it("marks the exam active while taking, so the header and footer hide", async () => {
    await renderLeaveRoom();
    // Before starting, no test is on: the flag is clear.
    expect(document.documentElement.hasAttribute(EXAM_ACTIVE_ATTRIBUTE)).toBe(false);
    await click(buttonWith("Start practice"));
    expect(document.documentElement.getAttribute(EXAM_ACTIVE_ATTRIBUTE)).toBe("practice");
  });

  it("keeps the exam active at the paywall, so the links stay gone until submission", async () => {
    serveAllLeaveQuestions();
    await renderLeaveRoom();
    await click(buttonWith("Start practice"));
    // Answer 10 questions (no prompt on the 10th), view the
    // 11th, then try to answer it: the prompt shows.
    await answerFirst10();
    expect(container.textContent).not.toContain(
      "You have answered your 10 free questions",
    );
    await click(buttonWith("Next"));
    const radio = container.querySelector(
      'input[type="radio"]',
    ) as HTMLInputElement;
    await click(radio);
    expect(container.textContent).toContain(
      "You have answered your 10 free questions",
    );
    expect(document.documentElement.getAttribute(EXAM_ACTIVE_ATTRIBUTE)).toBe("practice");
  });

  it("clears the exam flag when the room unmounts, so navigation comes back", async () => {
    await renderLeaveRoom();
    await click(buttonWith("Start practice"));
    expect(document.documentElement.getAttribute(EXAM_ACTIVE_ATTRIBUTE)).toBe("practice");
    await act(async () => {
      root.unmount();
    });
    expect(document.documentElement.hasAttribute(EXAM_ACTIVE_ATTRIBUTE)).toBe(false);
  });
});

describe("ExamRoom refresh resume", () => {
  let container: HTMLDivElement;
  let root: Root;
  let fetchMock: ReturnType<typeof vi.fn>;

  const MOCK_QUESTIONS: ClientQuestion[] = ["eng-1", "eng-2", "eng-3"].map(
    (id, i) => ({
      id,
      topic: "Topic",
      question: `English question ${i + 1} — ${id}?`,
      options: [
        `${id} option A`,
        `${id} option B`,
        `${id} option C`,
        `${id} option D`,
      ] as [string, string, string, string],
      subject: "english" as const,
    }),
  );

  const MOCK_KEY = "mock:english:shuffle=0:batch=1:group=1";
  const PRACTICE_KEY = "practice:physics:count=3:timed=0:shuffle=0:batch=1";

  function makeMockShell(): ExamShell {
    const ids = MOCK_QUESTIONS.map((q) => q.id);
    return {
      mode: "mock",
      title: "JAMB Mock Exam",
      durationMin: 120,
      sections: [{ subject: "english", questionIds: ids }],
      questionIds: ids,
    };
  }

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    sessionStorage.clear();
    setExamActive(null);
    push.mockClear();
    fetchMock = vi.fn(async (url: string) => {
      const u = new URL(url, "http://localhost");
      if (u.pathname === "/api/attempts") {
        return {
          ok: true,
          json: async () => ({
            ok: true,
            id: "attempt-1",
            savedToAccount: true,
            result: {
              mode: "mock",
              title: "JAMB Mock Exam",
              durationMin: 120,
              subjects: [],
              totalScore: 0,
              totalPossible: 400,
              autoSubmitted: true,
            },
            review: [],
          }),
        } as Response;
      }
      const questions = u.searchParams.get("sessionKey")?.startsWith("mock:")
        ? MOCK_QUESTIONS
        : QUESTIONS;
      const run = u.searchParams.get("indices");
      if (run !== null) {
        return runResponse(questions, run.split(",").map(Number));
      }
      const index = Number(u.searchParams.get("index"));
      return {
        ok: true,
        json: async () => ({ question: questions[index] }),
      } as Response;
    });
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    setExamActive(null);
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function stubNavigationType(type: string) {
    vi.spyOn(performance, "getEntriesByType").mockReturnValue([
      { type } as PerformanceNavigationTiming,
    ] as PerformanceEntryList);
  }

  async function renderMockRoom(sessionKey: string = MOCK_KEY) {
    await act(async () => {
      root.render(
        <ExamRoom
          shell={makeMockShell()}
          shuffle={false}
          autoSubmitOnLeave
          persist
          subscribed
          sessionKey={sessionKey}
          priceNgn={3000}
        />,
      );
    });
  }

  async function renderPracticeRoom() {
    await act(async () => {
      root.render(
        <ExamRoom
          shell={makeShell()}
          shuffle={false}
          autoSubmitOnLeave={false}
          persist
          subscribed
          sessionKey={PRACTICE_KEY}
          priceNgn={3000}
        />,
      );
    });
  }

  function buttonWith(text: string): HTMLButtonElement {
    const found = [...container.querySelectorAll("button")].find((b) =>
      b.textContent?.includes(text),
    );
    if (!found) throw new Error(`No button with text "${text}"`);
    return found as HTMLButtonElement;
  }

  async function click(element: HTMLElement) {
    await act(async () => {
      element.click();
    });
    await act(async () => {});
  }

  function submittedAttempts(): { body: Record<string, unknown> }[] {
    return fetchMock.mock.calls
      .filter(([url]) => String(url).includes("/api/attempts"))
      .map(([, init]) => ({
        body: JSON.parse(String((init as RequestInit).body)) as Record<
          string,
          unknown
        >,
      }));
  }

  /** The saved session for a test, read back from sessionStorage. */
  function savedSession(sessionKey: string): {
    answers: (number | null)[];
    current: number;
    startedAt: number;
  } | null {
    const raw = sessionStorage.getItem(`tg-jamb-in-progress:${sessionKey}`);
    return raw ? JSON.parse(raw) : null;
  }

  /** Tear the page down and load it again, as a refresh does. */
  async function refresh(render: () => Promise<void>) {
    await act(async () => {
      root.unmount();
    });
    stubNavigationType("reload");
    root = createRoot(container);
    await render();
    await act(async () => {});
  }

  it("a refresh mid-mock resumes where the student left it — same question, answers kept", async () => {
    await renderMockRoom();
    await click(buttonWith("Start mock exam"));
    const radio = container.querySelector(
      'input[type="radio"]',
    ) as HTMLInputElement;
    await click(radio);
    await click(buttonWith("Next"));
    expect(container.textContent).toContain("Question 2 of 3");

    // The refresh unloads the page: the leave handlers fire,
    // exactly as on a close, and the sitting is auto-submitted
    // with the answers given so far.
    await act(async () => {
      window.dispatchEvent(new Event("pagehide"));
    });
    await act(async () => {});
    const submits = submittedAttempts();
    expect(submits).toHaveLength(1);
    expect(submits[0].body.autoSubmitted).toBe(true);
    expect(submits[0].body.sessionKey).toBe(MOCK_KEY);
    expect(typeof submits[0].body.startedAt).toBe("number");
    // But the saved session is kept, and no result is written:
    // either would tell the refreshed page the test is finished
    // and restart it at question 1.
    const saved = savedSession(MOCK_KEY);
    expect(saved).not.toBeNull();
    expect(saved!.current).toBe(1);
    expect(saved!.answers[0]).not.toBeNull();
    expect(saved!.startedAt).toBe(submits[0].body.startedAt);
    expect(sessionStorage.getItem("tg-jamb-result")).toBeNull();

    // The refreshed page resumes the same sitting: question 2,
    // the answer still there — no Start screen, no restart.
    await refresh(renderMockRoom);
    expect(container.textContent).not.toContain("Start mock exam");
    expect(container.textContent).toContain("Question 2 of 3");
    expect(container.textContent).toContain(MOCK_QUESTIONS[1].question);
    expect(container.textContent).toContain("1 of 3 answered");
  });

  it("a refresh mid-practice resumes where the student left it, with no submit", async () => {
    await renderPracticeRoom();
    await click(buttonWith("Start practice"));
    const radio = container.querySelector(
      'input[type="radio"]',
    ) as HTMLInputElement;
    await click(radio);
    await click(buttonWith("Next"));
    expect(container.textContent).toContain("Question 2 of 3");

    // Practice is never auto-submitted: the refresh unloads the
    // page and nothing is submitted.
    await act(async () => {
      window.dispatchEvent(new Event("pagehide"));
    });
    await act(async () => {});
    expect(submittedAttempts()).toHaveLength(0);
    expect(push).not.toHaveBeenCalled();

    await refresh(renderPracticeRoom);
    expect(container.textContent).not.toContain("Start practice");
    expect(container.textContent).toContain("Question 2 of 3");
    expect(container.textContent).toContain("1 of 3 answered");
  });

  it("minimising still submits and lands the student on the results — coming back cannot continue it", async () => {
    await renderMockRoom();
    await click(buttonWith("Start mock exam"));
    const radio = container.querySelector(
      'input[type="radio"]',
    ) as HTMLInputElement;
    await click(radio);

    // Minimise: the page hides, the sitting is auto-submitted,
    // and the student lands on the results.
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => "hidden",
    });
    try {
      await act(async () => {
        document.dispatchEvent(new Event("visibilitychange"));
      });
      await act(async () => {});
    } finally {
      Object.defineProperty(document, "visibilityState", {
        configurable: true,
        get: () => "visible",
      });
    }
    const submits = submittedAttempts();
    expect(submits).toHaveLength(1);
    expect(submits[0].body.autoSubmitted).toBe(true);
    expect(push).toHaveBeenCalledWith("/results");
    // The save is kept (a refresh would resume it) and no
    // result is written by the leave submit itself.
    expect(savedSession(MOCK_KEY)).not.toBeNull();
    expect(sessionStorage.getItem("tg-jamb-result")).toBeNull();
    // Minimising only hid the page — it never unmounted, and
    // the navigation asked for while hidden may have been
    // dropped. Coming back to this same page must NOT
    // continue the test: the room shows the submitted state,
    // no question and no answer controls, and asks for the
    // results again on return.
    expect(container.textContent).toContain("Your mock exam has been submitted");
    expect(container.textContent).not.toContain(MOCK_QUESTIONS[0].question);
    expect(container.querySelector('input[type="radio"]')).toBeNull();
    push.mockClear();
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(push).toHaveBeenCalledWith("/results");
    expect(container.textContent).toContain("Your mock exam has been submitted");

    // Coming back to the test in the same tab (the back button
    // from the results) is a fresh visit, not a refresh: the
    // sitting was already submitted, so it never resumes — the
    // student starts again.
    await act(async () => {
      root.unmount();
    });
    stubNavigationType("navigate");
    root = createRoot(container);
    await renderMockRoom();
    expect(container.textContent).toContain("Start mock exam");
    expect(savedSession(MOCK_KEY)).toBeNull();
  });

  it("a second refresh still resumes — even when the leave-submit advanced the group between reloads", async () => {
    // The double-refresh bug: the refresh's leave auto-submit
    // saves an attempt, the mock group counts saved attempts,
    // so the reloaded page is served under the NEXT group's
    // key — and this sitting's save, under the old key, was
    // invisible, so the mock restarted. (The first refresh
    // resumed only when the save had not landed in time.)
    const NEXT_GROUP_KEY = "mock:english:shuffle=0:batch=1:group=2";
    await renderMockRoom();
    await click(buttonWith("Start mock exam"));
    const radio = container.querySelector(
      'input[type="radio"]',
    ) as HTMLInputElement;
    await click(radio);
    await click(buttonWith("Next"));
    expect(container.textContent).toContain("Question 2 of 3");
    const startedAt = savedSession(MOCK_KEY)!.startedAt;

    // Refresh: leave handlers fire and the sitting is
    // auto-submitted (that save is what advances the group).
    await act(async () => {
      window.dispatchEvent(new Event("pagehide"));
    });
    await act(async () => {});
    expect(submittedAttempts()).toHaveLength(1);

    // The reloaded page is served group 2's key, but it is a
    // reload, so the room adopts the group-1 sitting: same
    // question, answers kept, no restart.
    await refresh(() => renderMockRoom(NEXT_GROUP_KEY));
    expect(container.textContent).not.toContain("Start mock exam");
    expect(container.textContent).toContain("Question 2 of 3");
    expect(container.textContent).toContain("1 of 3 answered");

    // Refresh again: the leave submit still names the adopted
    // sitting (same key, same start — one saved attempt, so
    // the group does not advance again), and the reload
    // resumes it again.
    await act(async () => {
      window.dispatchEvent(new Event("pagehide"));
    });
    await act(async () => {});
    const submits = submittedAttempts();
    expect(submits).toHaveLength(2);
    expect(submits[1].body.sessionKey).toBe(MOCK_KEY);
    expect(submits[1].body.startedAt).toBe(startedAt);
    await refresh(() => renderMockRoom(NEXT_GROUP_KEY));
    expect(container.textContent).not.toContain("Start mock exam");
    expect(container.textContent).toContain("Question 2 of 3");
    expect(container.textContent).toContain("1 of 3 answered");
  });

  it("a fresh visit served the next group starts that group — adoption is reload-only", async () => {
    // After minimising (submitted, marker left), coming back
    // for another mock is a fresh visit served the next
    // group: it must start that group, never adopt and resume
    // the submitted sitting.
    const NEXT_GROUP_KEY = "mock:english:shuffle=0:batch=1:group=2";
    const startedAt = Date.now();
    sessionStorage.setItem(
      `tg-jamb-in-progress:${MOCK_KEY}`,
      JSON.stringify({
        shell: makeMockShell(),
        answers: [0, null, null],
        order: [0, 1, 2],
        current: 1,
        startedAt,
        finishedSections: [],
        activeSection: 0,
      }),
    );
    sessionStorage.setItem(
      `tg-jamb-leave-submitted:${MOCK_KEY}`,
      JSON.stringify({ startedAt }),
    );
    stubNavigationType("navigate");
    await renderMockRoom(NEXT_GROUP_KEY);
    expect(container.textContent).toContain("Start mock exam");
    expect(container.textContent).not.toContain("Question 2 of 3");
  });

  it("a marker for a different sitting never blocks this sitting's resume", async () => {
    // The same test taken again later carries the same session
    // key (the mock group cycles back to it): a leave-submit
    // marker from the earlier sitting must not block the new
    // sitting from resuming on a fresh visit.
    const startedAt = Date.now();
    sessionStorage.setItem(
      `tg-jamb-in-progress:${MOCK_KEY}`,
      JSON.stringify({
        shell: makeMockShell(),
        answers: [0, null, null],
        order: [0, 1, 2],
        current: 1,
        startedAt,
        finishedSections: [],
        activeSection: 0,
      }),
    );
    sessionStorage.setItem(
      `tg-jamb-leave-submitted:${MOCK_KEY}`,
      JSON.stringify({ startedAt: startedAt - 7 * 24 * 60 * 60 * 1000 }),
    );
    stubNavigationType("navigate");
    await renderMockRoom();
    expect(container.textContent).not.toContain("Start mock exam");
    expect(container.textContent).toContain("Question 2 of 3");
    expect(container.textContent).toContain("1 of 3 answered");
  });
});
