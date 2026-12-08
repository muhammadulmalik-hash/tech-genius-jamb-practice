// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import ExamRoom from "./ExamRoom";
import type { ExamShell } from "@/lib/examDelivery";
import type { ClientQuestion } from "@/lib/jamb";
import { setExamActive } from "@/lib/examLock";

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

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    sessionStorage.clear();
    setExamActive(null);
    push.mockClear();
    fetchedIndexes = [];
    fetchMock = vi.fn(async (url: string) => {
      const u = new URL(url, "http://localhost");
      const index = Number(u.searchParams.get("index"));
      fetchedIndexes.push(index);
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

  it("fetches one stem at a time — the question on screen, and no other", async () => {
    await renderRoom();
    await click(buttonWith("Start practice"));
    // Starting fetches exactly one question: the first one the
    // student sees. No other stem has been fetched.
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const firstIndex = fetchedIndexes[0];
    expect(container.textContent).toContain(QUESTIONS[firstIndex].question);
    for (let i = 0; i < QUESTIONS.length; i += 1) {
      if (i !== firstIndex) expect(container.textContent).not.toContain(QUESTIONS[i].question);
    }
    // Moving on fetches the next question — and only that one.
    await click(buttonWith("Next"));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const secondIndex = fetchedIndexes[1];
    expect(secondIndex).not.toBe(firstIndex);
    expect(container.textContent).toContain(QUESTIONS[secondIndex].question);
    // Going back does not refetch: the stem is kept for the attempt.
    await click(buttonWith("Previous"));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(container.textContent).toContain(QUESTIONS[firstIndex].question);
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
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchedIndexes[0]).toBe(0);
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
});
