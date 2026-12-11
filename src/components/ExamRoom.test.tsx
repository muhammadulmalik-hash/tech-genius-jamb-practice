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

describe("ExamRoom question delivery", () => {
  let container: HTMLDivElement;
  let root: Root;
  let fetchMock: ReturnType<typeof vi.fn>;
  let fetchedIndexes: number[];
  let fetchedCalls: { index: number; prefetch: boolean }[];

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    sessionStorage.clear();
    setExamActive(null);
    push.mockClear();
    fetchedIndexes = [];
    fetchedCalls = [];
    fetchMock = vi.fn(async (url: string) => {
      const u = new URL(url, "http://localhost");
      const index = Number(u.searchParams.get("index"));
      const prefetch = u.searchParams.get("prefetch") === "1";
      fetchedIndexes.push(index);
      fetchedCalls.push({ index, prefetch });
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

  async function renderRoom(shell: ExamShell = makeShell()) {
    await act(async () => {
      root.render(
        <ExamRoom
          shell={shell}
          shuffle={false}
          autoSubmitOnLeave={false}
          persist
          subscribed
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

  async function click(element: HTMLElement) {
    await act(async () => {
      element.click();
    });
    // Let the question fetch resolve and the room re-render.
    await act(async () => {});
  }

  /** Replace the fetch mock, keeping the call recording above. */
  function mockQuestionFetch(
    respond: (index: number, prefetch: boolean) => Response | Promise<Response>,
  ) {
    fetchMock.mockImplementation(async (url: string) => {
      const u = new URL(url, "http://localhost");
      const index = Number(u.searchParams.get("index"));
      const prefetch = u.searchParams.get("prefetch") === "1";
      fetchedIndexes.push(index);
      fetchedCalls.push({ index, prefetch });
      return respond(index, prefetch);
    });
  }

  function okQuestion(index: number): Response {
    return {
      ok: true,
      json: async () => ({ question: QUESTIONS[index] }),
    } as Response;
  }

  /** Display (view-recording) fetches made for one question. */
  function displayFetches(index: number): number {
    return fetchedCalls.filter((c) => c.index === index && !c.prefetch).length;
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

  it("fetches the question on screen and prefetches the next — and no other", async () => {
    await renderRoom();
    await click(buttonWith("Start practice"));
    // Starting fetches the first question the student sees, and
    // prefetches the next one in the background — no other stem
    // has been fetched, and the prefetched stem is not shown.
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const firstIndex = fetchedIndexes[0];
    expect(fetchedCalls[0]).toEqual({ index: firstIndex, prefetch: false });
    const prefetchedIndex = fetchedIndexes[1];
    expect(fetchedCalls[1]).toEqual({ index: prefetchedIndex, prefetch: true });
    expect(prefetchedIndex).not.toBe(firstIndex);
    expect(container.textContent).toContain(QUESTIONS[firstIndex].question);
    for (let i = 0; i < QUESTIONS.length; i += 1) {
      if (i !== firstIndex) expect(container.textContent).not.toContain(QUESTIONS[i].question);
    }
    // Moving on shows the prefetched stem at once, records its
    // view in the background, and prefetches the question after
    // it — two more fetches, and no loading card in between.
    await click(buttonWith("Next"));
    expect(container.textContent).toContain(QUESTIONS[prefetchedIndex].question);
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(fetchedCalls[2]).toEqual({ index: prefetchedIndex, prefetch: false });
    expect(fetchedCalls[3]).toEqual({ index: 2, prefetch: true });
    // Going back does not refetch: the stem is kept for the attempt.
    await click(buttonWith("Previous"));
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(container.textContent).toContain(QUESTIONS[firstIndex].question);
  });

  it("a failed prefetch is silent — the next question still loads on display", async () => {
    // The prefetch fails (the network dropped while reading),
    // but the display fetch works: no error is shown for the
    // prefetch, and moving on fetches the question normally.
    fetchMock.mockImplementation(async (url: string) => {
      const u = new URL(url, "http://localhost");
      const index = Number(u.searchParams.get("index"));
      const prefetch = u.searchParams.get("prefetch") === "1";
      fetchedIndexes.push(index);
      fetchedCalls.push({ index, prefetch });
      if (prefetch) throw new Error("Network dropped");
      return {
        ok: true,
        json: async () => ({ question: QUESTIONS[index] }),
      } as Response;
    });
    await renderRoom();
    await click(buttonWith("Start practice"));
    // The display fetch landed; the failed prefetch showed nothing.
    expect(container.textContent).toContain(QUESTIONS[0].question);
    expect(container.textContent).not.toContain("Could not load this question");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    // Moving on fetches the question normally — the failed
    // prefetch cost nothing.
    await click(buttonWith("Next"));
    expect(container.textContent).toContain(QUESTIONS[1].question);
    expect(container.textContent).not.toContain("Could not load this question");
    expect(fetchedCalls).toContainEqual({ index: 1, prefetch: false });
  });

  it("retries a failed display fetch automatically — no error card, view recorded once", async () => {
    // The first display fetch drops (a slow connection), the
    // automatic retry lands: the student sees the loading card
    // and then the question, never the error card.
    vi.useFakeTimers();
    try {
      let attempts = 0;
      mockQuestionFetch((index, prefetch) => {
        if (index === 0 && !prefetch) {
          attempts += 1;
          if (attempts === 1) throw new TypeError("Failed to fetch");
        }
        return okQuestion(index);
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
      // The view was recorded by the successful attempt, once:
      // leaving and coming back does not fetch the question again.
      await click(buttonWith("Next"));
      await click(buttonWith("Previous"));
      expect(attempts).toBe(2);
      expect(displayFetches(0)).toBe(2);
      expect(container.textContent).toContain(QUESTIONS[0].question);
    } finally {
      vi.useRealTimers();
    }
  });

  it("retries a 5xx display fetch automatically", async () => {
    vi.useFakeTimers();
    try {
      let attempts = 0;
      mockQuestionFetch((index, prefetch) => {
        if (index === 0 && !prefetch) {
          attempts += 1;
          if (attempts === 1) {
            return {
              ok: false,
              status: 503,
              json: async () => ({}),
            } as Response;
          }
        }
        return okQuestion(index);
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
      mockQuestionFetch((index, prefetch) => {
        if (index === 0 && !prefetch) {
          attempts += 1;
          if (failing) throw new TypeError("Failed to fetch");
        }
        return okQuestion(index);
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
      expect(attempts).toBe(4);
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

  it("never retries a 402 — the subscribe prompt shows at once", async () => {
    vi.useFakeTimers();
    try {
      mockQuestionFetch((index, prefetch) => {
        if (index === 0 && !prefetch) {
          return {
            ok: false,
            status: 402,
            json: async () => ({
              error: "You have viewed your 10 free questions for this test.",
              needsSubscription: true,
              freeViewLimit: 10,
            }),
          } as Response;
        }
        return okQuestion(index);
      });
      await renderRoom();
      await click(buttonWith("Start practice"));
      expect(container.textContent).toContain(
        "You have viewed your 10 free questions",
      );
      expect(container.textContent).not.toContain("Could not load this question");
      await act(async () => {
        await vi.advanceTimersByTimeAsync(10000);
      });
      // No retry was made for the refused question.
      expect(displayFetches(0)).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("never retries another 4xx refusal", async () => {
    vi.useFakeTimers();
    try {
      mockQuestionFetch((index, prefetch) => {
        if (index === 0 && !prefetch) {
          return {
            ok: false,
            status: 404,
            json: async () => ({}),
          } as Response;
        }
        return okQuestion(index);
      });
      await renderRoom();
      await click(buttonWith("Start practice"));
      // A refusal is not a connection problem: the error card
      // shows straight away, with no automatic retry behind it.
      expect(container.textContent).toContain("Could not load this question");
      await act(async () => {
        await vi.advanceTimersByTimeAsync(10000);
      });
      expect(displayFetches(0)).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("leaving the room cancels a pending retry", async () => {
    vi.useFakeTimers();
    try {
      let attempts = 0;
      mockQuestionFetch((index, prefetch) => {
        if (index === 0 && !prefetch) {
          attempts += 1;
          throw new TypeError("Failed to fetch");
        }
        return okQuestion(index);
      });
      await renderRoom();
      await click(buttonWith("Start practice"));
      expect(attempts).toBe(1);
      // The first attempt failed and a retry is waiting out
      // its delay. Leaving the room (unmounting it) abandons
      // that retry: no further fetch is made for the question.
      await act(async () => {
        root.unmount();
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(10000);
      });
      expect(attempts).toBe(1);
      expect(displayFetches(0)).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("answers the fetched question and records it", async () => {
    await renderRoom();
    await click(buttonWith("Start practice"));
    const firstIndex = fetchedIndexes[0];
    const radio = container.querySelector('input[type="radio"]') as HTMLInputElement;
    await click(radio);
    expect(radio.checked).toBe(true);
    // The answer is recorded against the fetched question: the
    // navigator shows 1 of 3 answered.
    expect(container.textContent).toContain("1 of 3 answered");
    expect(QUESTIONS[firstIndex].question).toBeTruthy();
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
    // The resumed question is fetched, and the next one is
    // prefetched — two calls, the second a prefetch.
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchedIndexes[0]).toBe(0);
    expect(fetchedCalls[0]).toEqual({ index: 0, prefetch: false });
    expect(fetchedCalls[1]).toEqual({ index: 1, prefetch: true });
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
});

describe("ExamRoom leave auto-submit", () => {
  let container: HTMLDivElement;
  let root: Root;
  let fetchMock: ReturnType<typeof vi.fn>;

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
    fetchMock = vi.fn(async (url: string) => {
      const u = new URL(url, "http://localhost");
      const index = Number(u.searchParams.get("index"));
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

  it("does not auto-submit when the subscribe prompt is showing", async () => {
    await renderLeaveRoom();
    await click(buttonWith("Start practice"));
    // Answer 10 questions: the 10th brings up the subscribe prompt.
    for (let i = 0; i < 10; i += 1) {
      const radio = container.querySelector(
        'input[type="radio"]',
      ) as HTMLInputElement;
      await click(radio);
      if (i < 9) await click(buttonWith("Next"));
    }
    expect(container.textContent).toContain("You have used your 10 free answers");
    await leavePage();
    expect(submittedAttempts()).toHaveLength(0);
    expect(push).not.toHaveBeenCalled();
  });

  it("an 11th question shows the subscribe prompt, not a load error", async () => {
    // The server refuses the 11th distinct question with a 402
    // — for the prefetch and for the display fetch alike.
    fetchMock.mockImplementation(async (url: string) => {
      const u = new URL(url, "http://localhost");
      const index = Number(u.searchParams.get("index"));
      if (index === 10) {
        return {
          ok: false,
          status: 402,
          json: async () => ({
            error: "You have viewed your 10 free questions for this test.",
            needsSubscription: true,
            freeViewLimit: 10,
          }),
        } as Response;
      }
      return {
        ok: true,
        json: async () => ({ question: LEAVE_QUESTIONS[index] }),
      } as Response;
    });
    await renderLeaveRoom();
    await click(buttonWith("Start practice"));
    // Open the first 10 questions, one by one: each display
    // fetch is a view, and each next question is prefetched —
    // the prefetch for the 11th is refused silently.
    for (let i = 0; i < 10; i += 1) {
      await click(buttonWith("Next"));
    }
    // The 11th question is behind the subscription: the
    // subscribe prompt, not a load error.
    expect(container.textContent).toContain("You have viewed your 10 free questions");
    expect(container.textContent).not.toContain("Could not load this question");
  });

  it("a prefetched stem never shows once the view budget is spent", async () => {
    // The server's budget, simulated: display fetches record a
    // view, prefetches only check — exactly like the endpoint.
    const recordedViews = new Set<number>();
    const refused = {
      ok: false,
      status: 402,
      json: async () => ({ needsSubscription: true, freeViewLimit: 10 }),
    } as Response;
    fetchMock.mockImplementation(async (url: string) => {
      const u = new URL(url, "http://localhost");
      const index = Number(u.searchParams.get("index"));
      const prefetch = u.searchParams.get("prefetch") === "1";
      if (!recordedViews.has(index) && recordedViews.size >= 10) return refused;
      if (!prefetch) recordedViews.add(index);
      return {
        ok: true,
        json: async () => ({ question: LEAVE_QUESTIONS[index] }),
      } as Response;
    });
    await renderLeaveRoom();
    await click(buttonWith("Start practice"));
    // Question 1 is on screen and question 2 is prefetched.
    // Spend the budget on other questions — jumping straight to
    // each one, never opening question 2 — until 10 distinct
    // questions are viewed.
    for (const n of [3, 4, 5, 6, 7, 8, 9, 10, 11]) {
      await click(navButton(n));
    }
    expect(recordedViews.size).toBe(10);
    expect(recordedViews.has(1)).toBe(false);
    // Now open question 2: its stem arrived by prefetch, but
    // the budget is spent — the subscribe prompt must show
    // instead of the prefetched stem.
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
    await renderLeaveRoom();
    await click(buttonWith("Start practice"));
    // Answer 10 questions: the 10th brings up the subscribe prompt.
    for (let i = 0; i < 10; i += 1) {
      const radio = container.querySelector(
        'input[type="radio"]',
      ) as HTMLInputElement;
      await click(radio);
      if (i < 9) await click(buttonWith("Next"));
    }
    expect(container.textContent).toContain("You have used your 10 free answers");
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
      const index = Number(u.searchParams.get("index"));
      const questions = u.searchParams.get("sessionKey")?.startsWith("mock:")
        ? MOCK_QUESTIONS
        : QUESTIONS;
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

  async function renderMockRoom() {
    await act(async () => {
      root.render(
        <ExamRoom
          shell={makeMockShell()}
          shuffle={false}
          autoSubmitOnLeave
          persist
          subscribed
          sessionKey={MOCK_KEY}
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
