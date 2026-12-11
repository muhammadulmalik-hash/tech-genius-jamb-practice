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
