// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import WaecExamRoom from "./WaecExamRoom";
import { getExamKind, setExamActive } from "@/lib/examLock";
import type { WaecClientQuestion, WaecReviewItem } from "@/lib/waec";

// React 19's act() needs this flag in a test environment.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function makeQuestions(count: number): WaecClientQuestion[] {
  return Array.from({ length: count }, (_, i) => {
    const n = i + 1;
    return {
      id: `waec-mat-2024-${String(n).padStart(3, "0")}`,
      number: n,
      topic: "Indices",
      stem: `WAEC question ${n}?`,
      options: [
        { letter: "A", text: `Q${n} option A` },
        { letter: "B", text: `Q${n} option B` },
        { letter: "C", text: `Q${n} option C` },
        { letter: "D", text: `Q${n} option D` },
      ],
      ...(n === 2
        ? { image: "/images/waec/mathematics/2024/waec-2024-mat-obj-21.jpeg" }
        : {}),
    };
  });
}

const QUESTIONS = makeQuestions(3);

const fetchMock = vi.fn();

let root: Root | null = null;
let container: HTMLDivElement | null = null;

/** Flush the microtask queue inside act, so fetches land. */
async function flush(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

type RoomProps = {
  title?: string;
  subject?: string;
  year?: number;
  sessionKey?: string;
  questionIds?: string[];
  timed?: boolean;
  deadlineMs?: number | null;
  durationMin?: number;
  initialAnswers?: (string | null)[];
  initialCurrent?: number;
};

function renderRoom(props: RoomProps = {}) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(
      <WaecExamRoom
        title={props.title ?? "WAEC Mathematics 2024 Objective"}
        subject={props.subject ?? "mathematics"}
        year={props.year ?? 2024}
        sessionKey={props.sessionKey ?? "waec:mathematics:2024"}
        questionIds={props.questionIds ?? QUESTIONS.map((q) => q.id)}
        timed={props.timed ?? false}
        deadlineMs={props.deadlineMs ?? null}
        durationMin={props.durationMin ?? 33}
        initialAnswers={props.initialAnswers}
        initialCurrent={props.initialCurrent}
      />,
    );
  });
  return container;
}

function buttonByText(text: string): HTMLButtonElement {
  const found = [...(container as HTMLDivElement).querySelectorAll("button")].find((b) =>
    b.textContent?.includes(text),
  );
  if (!found) throw new Error(`No button with text: ${text}`);
  return found as HTMLButtonElement;
}

/** The question fetches, split into display fetches and prefetches. */
function questionFetches() {
  return fetchMock.mock.calls
    .map((call) => String(call[0]))
    .filter((url) => url.includes("/api/waec/questions"));
}

/** The answer-save requests, with their parsed bodies. */
function answerSaves(): { url: string; body: { sessionKey: string; answers: { id: string; chosen: string | null }[]; current: number }; keepalive?: boolean }[] {
  return fetchMock.mock.calls
    .filter((call) => String(call[0]).includes("/api/waec/answers"))
    .map((call) => ({
      url: String(call[0]),
      body: JSON.parse(String((call[1] as { body?: unknown }).body)),
      keepalive: (call[1] as { keepalive?: boolean }).keepalive,
    }));
}

function unmountRoom(): void {
  act(() => {
    root?.unmount();
  });
  root = null;
  if (container) {
    container.remove();
    container = null;
  }
}

beforeEach(() => {
  fetchMock.mockReset();
  // By default every question fetch serves the question at its
  // index of the 3-question paper (or the 12-question paper
  // when the test renders one). The paywall test overrides this
  // to refuse indices 10 and up with a 402.
  fetchMock.mockImplementation(async (url: string) => {
    const parsed = new URL(url, "http://localhost");
    const index = Number(parsed.searchParams.get("index"));
    const bank = index < 3 ? QUESTIONS : makeQuestions(12);
    return {
      ok: true,
      status: 200,
      json: async () => ({ question: bank[index] }),
    };
  });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  act(() => {
    root?.unmount();
  });
  root = null;
  if (container) {
    container.remove();
    container = null;
  }
  // The room clears the exam flag on unmount; belt and braces
  // so one test's flag can never leak into the next.
  setExamActive(null);
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("WaecExamRoom — delivery", () => {
  it("fetches the first question on load and shows it, with the whole paper's count", async () => {
    const el = renderRoom();
    await flush();
    expect(el.textContent).toContain("Question 1 of 3");
    expect(el.textContent).toContain("WAEC question 1?");
    expect(el.textContent).toContain("Q1 option A");
    expect(el.textContent).toContain("0 of 3 answered");
    // The whole paper is taken: the navigator holds every
    // question, and there is no number-of-questions picker.
    expect(el.querySelectorAll('button[aria-label^="Question"]').length).toBe(3);
    expect(el.querySelector("select")).toBeNull();
    expect(el.querySelector('input[type="number"]')).toBeNull();
    // Only one stem was served at load: the first question.
    expect(questionFetches().length).toBeGreaterThanOrEqual(1);
    expect(questionFetches()[0]).toContain("index=0");
    expect(questionFetches()[0]).not.toContain("prefetch=1");
  });

  it("prefetches the next question without recording a view, and opening it records the view", async () => {
    const el = renderRoom();
    await flush();
    // On load: a display fetch for question 1 and a prefetch
    // for question 2 — the prefetch carries prefetch=1, which
    // is what tells the server not to record the view.
    expect(questionFetches().some((u) => u.includes("index=1&prefetch=1"))).toBe(true);
    act(() => {
      buttonByText("Next →").click();
    });
    await flush();
    expect(el.textContent).toContain("Question 2 of 3");
    expect(el.textContent).toContain("WAEC question 2?");
    // Question 2's stem was already on screen from the
    // prefetch, but opening it still makes a display fetch for
    // index 1: that fetch is what records the view on the
    // server. Without it the budget would never advance past
    // the first question and the 11th-question paywall would
    // never fire.
    const displayFetches = questionFetches().filter((u) => !u.includes("prefetch=1"));
    expect(displayFetches).toEqual([
      expect.stringContaining("index=0"),
      expect.stringContaining("index=1"),
    ]);
  });

  it("selects an answer and moves to the next question", async () => {
    const el = renderRoom();
    await flush();
    act(() => {
      buttonByText("Q1 option B").click();
    });
    expect(el.textContent).toContain("1 of 3 answered");
    expect(
      (buttonByText("Q1 option B") as HTMLButtonElement).getAttribute("aria-pressed"),
    ).toBe("true");
    act(() => {
      buttonByText("Next →").click();
    });
    await flush();
    expect(el.textContent).toContain("Question 2 of 3");
    expect(el.textContent).toContain("WAEC question 2?");
  });

  it("shows the diagram image only on the question that has one", async () => {
    const el = renderRoom();
    await flush();
    expect(el.querySelector("img")).toBeNull();
    act(() => {
      buttonByText("Next →").click();
    });
    await flush();
    const img = el.querySelector("img");
    expect(img).not.toBeNull();
    expect(img?.getAttribute("src")).toBe("/images/waec/mathematics/2024/waec-2024-mat-obj-21.jpeg");
  });

  it("jumps to a question from the grid", async () => {
    const el = renderRoom();
    await flush();
    act(() => {
      el.querySelector('button[aria-label="Question 3"]')!.dispatchEvent(
        new MouseEvent("click", { bubbles: true }),
      );
    });
    await flush();
    expect(el.textContent).toContain("Question 3 of 3");
  });

  it("shows the subscribe prompt on the 11th question for a non-subscriber, and going back works", async () => {
    fetchMock.mockImplementation(async (url: string) => {
      const parsed = new URL(url, "http://localhost");
      const index = Number(parsed.searchParams.get("index"));
      if (index >= 10) {
        return {
          ok: false,
          status: 402,
          json: async () => ({
            error: "You have viewed your 10 free questions for this test.",
            needsSubscription: true,
            freeViewLimit: 10,
          }),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ question: makeQuestions(12)[index] }),
      };
    });
    const el = renderRoom({ questionIds: makeQuestions(12).map((q) => q.id) });
    await flush();
    expect(el.textContent).toContain("Question 1 of 12");
    act(() => {
      el.querySelector('button[aria-label="Question 11"]')!.dispatchEvent(
        new MouseEvent("click", { bubbles: true }),
      );
    });
    await flush();
    expect(el.textContent).toContain("You have viewed your 10 free questions");
    expect(el.textContent).toContain("Subscribe for full usage");
    // The refused question's stem never arrived.
    expect(el.textContent).not.toContain("WAEC question 11?");
    // Going back to a question already opened loads it as normal.
    act(() => {
      buttonByText("Go back to your questions").click();
    });
    await flush();
    expect(el.textContent).toContain("Question 10 of 12");
  });

  it("records a view on every question opened in sequence, and the 11th distinct question shows the subscribe prompt", async () => {
    // A server-shaped mock: a display fetch records the view
    // and refuses the 11th distinct question with a 402; a
    // prefetch never records anything. The prefetch here always
    // serves the stem — the worst case, a prefetch that landed
    // before the 10th view was recorded — so the room must
    // still refuse the 11th question on its display fetch and
    // drop the cached stem instead of showing it.
    const viewed = new Set<number>();
    fetchMock.mockImplementation(async (url: string) => {
      const parsed = new URL(url, "http://localhost");
      const index = Number(parsed.searchParams.get("index"));
      if (parsed.searchParams.get("prefetch") === "1") {
        return {
          ok: true,
          status: 200,
          json: async () => ({ question: makeQuestions(12)[index] }),
        };
      }
      if (!viewed.has(index) && viewed.size >= 10) {
        return {
          ok: false,
          status: 402,
          json: async () => ({
            error: "You have viewed your 10 free questions for this test.",
            needsSubscription: true,
            freeViewLimit: 10,
          }),
        };
      }
      viewed.add(index);
      return {
        ok: true,
        status: 200,
        json: async () => ({ question: makeQuestions(12)[index] }),
      };
    });
    const el = renderRoom({ questionIds: makeQuestions(12).map((q) => q.id) });
    await flush();
    expect(el.textContent).toContain("Question 1 of 12");
    // Walk question by question to the 11th, as a student does.
    for (let n = 2; n <= 11; n++) {
      act(() => {
        buttonByText("Next →").click();
      });
      await flush();
    }
    // The 11th question is behind the paywall, even though its
    // stem was prefetched while on question 10: the display
    // fetch refused it and the cached stem was dropped.
    expect(el.textContent).toContain("You have viewed your 10 free questions");
    expect(el.textContent).toContain("Subscribe for full usage");
    expect(el.textContent).not.toContain("WAEC question 11?");
    // Every question opened made a display fetch — the view was
    // recorded for each of the first 10, and the 11th was
    // refused on its display fetch.
    const displayFetches = questionFetches().filter((u) => !u.includes("prefetch=1"));
    for (let i = 0; i <= 10; i++) {
      expect(displayFetches.some((u) => u.includes(`index=${i}`))).toBe(true);
    }
    expect(viewed.size).toBe(10);
  });

  it("re-opens a question already viewed after the budget is spent, and the paywall does not follow it", async () => {
    const viewed = new Set<number>();
    fetchMock.mockImplementation(async (url: string) => {
      const parsed = new URL(url, "http://localhost");
      const index = Number(parsed.searchParams.get("index"));
      if (parsed.searchParams.get("prefetch") === "1") {
        return {
          ok: true,
          status: 200,
          json: async () => ({ question: makeQuestions(12)[index] }),
        };
      }
      if (!viewed.has(index) && viewed.size >= 10) {
        return {
          ok: false,
          status: 402,
          json: async () => ({
            error: "You have viewed your 10 free questions for this test.",
            needsSubscription: true,
            freeViewLimit: 10,
          }),
        };
      }
      viewed.add(index);
      return {
        ok: true,
        status: 200,
        json: async () => ({ question: makeQuestions(12)[index] }),
      };
    });
    const el = renderRoom({ questionIds: makeQuestions(12).map((q) => q.id) });
    await flush();
    for (let n = 2; n <= 11; n++) {
      act(() => {
        buttonByText("Next →").click();
      });
      await flush();
    }
    expect(el.textContent).toContain("You have viewed your 10 free questions");
    // Going back to a question already opened loads it as normal.
    act(() => {
      buttonByText("Go back to your questions").click();
    });
    await flush();
    expect(el.textContent).toContain("Question 10 of 12");
    expect(el.textContent).toContain("WAEC question 10?");
    expect(el.textContent).not.toContain("You have viewed your 10 free questions");
    // Jumping further back to the first question works too: it
    // was already viewed, so opening it again costs nothing
    // and never shows the paywall.
    act(() => {
      el.querySelector('button[aria-label="Question 1"]')!.dispatchEvent(
        new MouseEvent("click", { bubbles: true }),
      );
    });
    await flush();
    expect(el.textContent).toContain("Question 1 of 12");
    expect(el.textContent).toContain("WAEC question 1?");
    expect(el.textContent).not.toContain("You have viewed your 10 free questions");
  });
});

describe("WaecExamRoom — submitting", () => {
  it("submits ids + chosen letters and shows the score with the worked solutions", async () => {
    const review: WaecReviewItem[] = QUESTIONS.map((q, i) => ({
      id: q.id,
      number: q.number,
      topic: q.topic,
      stem: q.stem,
      options: q.options,
      chosen: i === 0 ? "B" : i === 1 ? "A" : null,
      correct: "B",
      solution: `Worked solution for question ${q.number}.`,
    }));
    fetchMock.mockImplementation(async (url: string) => {
      if (String(url).includes("/api/waec/attempts")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            ok: true,
            result: { correct: 1, total: 3, percent: 33 },
            review,
          }),
        };
      }
      const parsed = new URL(String(url), "http://localhost");
      const index = Number(parsed.searchParams.get("index"));
      return { ok: true, status: 200, json: async () => ({ question: QUESTIONS[index] }) };
    });
    const el = renderRoom();
    await flush();
    act(() => {
      buttonByText("Q1 option B").click();
    });
    act(() => {
      buttonByText("Next →").click();
    });
    await flush();
    act(() => {
      buttonByText("Q2 option A").click();
    });
    // The submit asks twice: one tap arms it, the next submits.
    act(() => {
      buttonByText("Submit test").click();
    });
    expect(el.textContent).toContain("Tap again to submit");
    await act(async () => {
      buttonByText("Tap again to submit").click();
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/waec/attempts",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          subject: "mathematics",
          year: 2024,
          answers: [
            { id: "waec-mat-2024-001", chosen: "B" },
            { id: "waec-mat-2024-002", chosen: "A" },
            { id: "waec-mat-2024-003", chosen: null },
          ],
        }),
      }),
    );
    expect(el.textContent).toContain("1 out of 3 correct (33%)");
    expect(el.textContent).toContain("Worked solution for question 1.");
    // The chosen option is the correct one, so it is marked as such;
    // the wrong choice on question 2 is marked as the student's answer.
    expect(el.textContent).toContain("Correct answer");
    expect(el.textContent).toContain("Your answer");
    expect(el.textContent).toContain("You did not answer this question.");
  });

  it("shows the capped note when the server scored only the first 10", async () => {
    const review: WaecReviewItem[] = QUESTIONS.slice(0, 1).map((q) => ({
      id: q.id,
      number: q.number,
      stem: q.stem,
      options: q.options,
      chosen: "B",
      correct: "B",
      solution: "",
    }));
    fetchMock.mockImplementation(async (url: string) => {
      if (String(url).includes("/api/waec/attempts")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            ok: true,
            result: { correct: 1, total: 1, percent: 100 },
            review,
            limitedToFree: true,
          }),
        };
      }
      const parsed = new URL(String(url), "http://localhost");
      const index = Number(parsed.searchParams.get("index"));
      return { ok: true, status: 200, json: async () => ({ question: QUESTIONS[index] }) };
    });
    const el = renderRoom();
    await flush();
    act(() => {
      buttonByText("Q1 option B").click();
    });
    act(() => {
      buttonByText("Submit test").click();
    });
    await act(async () => {
      buttonByText("Tap again to submit").click();
    });
    expect(el.textContent).toContain("This is your score for the first 10 questions.");
  });

  it("never submits a 0-answer test, and never shows a review for one", async () => {
    const el = renderRoom();
    await flush();
    act(() => {
      buttonByText("Submit test").click();
    });
    expect(el.textContent).toContain("Answer at least one question before submitting.");
    expect(el.textContent).toContain("Question 1 of 3");
    expect(
      fetchMock.mock.calls.some((call) => String(call[0]).includes("/api/waec/attempts")),
    ).toBe(false);
  });

  it("shows the error when marking fails, and stays on the test", async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (String(url).includes("/api/waec/attempts")) {
        return {
          ok: false,
          status: 500,
          json: async () => ({ error: "That WAEC paper is not available." }),
        };
      }
      const parsed = new URL(String(url), "http://localhost");
      const index = Number(parsed.searchParams.get("index"));
      return { ok: true, status: 200, json: async () => ({ question: QUESTIONS[index] }) };
    });
    const el = renderRoom();
    await flush();
    act(() => {
      buttonByText("Q1 option B").click();
    });
    act(() => {
      buttonByText("Submit test").click();
    });
    await act(async () => {
      buttonByText("Tap again to submit").click();
    });
    expect(el.textContent).toContain("That WAEC paper is not available.");
    expect(el.textContent).toContain("Question 1 of 3");
  });

  it("renders a topic-less paper without a topic label, and a review with no solutions", async () => {
    // Adopted Myschool questions carry no topic and (mostly) no
    // solution: the room must show the correct answer and never
    // a blank or broken solution panel.
    const topicless: WaecClientQuestion[] = [1, 2].map((n) => ({
      id: `waec-phy-2024-00${n}`,
      number: n,
      stem: `Physics question ${n}?`,
      options: [
        { letter: "A", text: `Q${n} option A` },
        { letter: "B", text: `Q${n} option B` },
        { letter: "C", text: `Q${n} option C` },
        { letter: "D", text: `Q${n} option D` },
      ],
    }));
    const review: WaecReviewItem[] = topicless.map((q, i) => ({
      id: q.id,
      number: q.number,
      stem: q.stem,
      options: q.options,
      chosen: i === 0 ? "B" : null,
      correct: "B",
      solution: "",
    }));
    fetchMock.mockImplementation(async (url: string) => {
      if (String(url).includes("/api/waec/attempts")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            ok: true,
            result: { correct: 1, total: 2, percent: 50 },
            review,
          }),
        };
      }
      const parsed = new URL(String(url), "http://localhost");
      const index = Number(parsed.searchParams.get("index"));
      return { ok: true, status: 200, json: async () => ({ question: topicless[index] }) };
    });
    const el = renderRoom({
      questionIds: topicless.map((q) => q.id),
      title: "WAEC Physics 2024 Objective",
      subject: "physics",
      year: 2024,
    });
    await flush();
    expect(el.textContent).toContain("Question 1 of 2");
    expect(el.textContent).not.toContain("Indices");
    act(() => {
      buttonByText("Submit test").click();
    });
    // A 0-answer test is never submitted — answer one first.
    expect(el.textContent).toContain("Answer at least one question before submitting.");
    act(() => {
      buttonByText("Q1 option B").click();
    });
    act(() => {
      buttonByText("Submit test").click();
    });
    await act(async () => {
      buttonByText("Tap again to submit").click();
    });
    expect(el.textContent).toContain("1 out of 2 correct (50%)");
    expect(el.textContent).toContain("Correct answer");
    expect(el.textContent).not.toContain("Worked solution");
  });
});

describe("WaecExamRoom — timed and untimed", () => {
  it("an untimed test shows no countdown", async () => {
    const el = renderRoom({ timed: false, deadlineMs: null });
    await flush();
    expect(el.textContent).toContain("untimed");
    expect(el.textContent).not.toContain("Time left");
  });

  it("a timed test shows the countdown from the pinned deadline", async () => {
    vi.useFakeTimers();
    const deadlineMs = Date.now() + 33 * 60 * 1000;
    const el = renderRoom({ timed: true, deadlineMs, durationMin: 33 });
    await flush();
    expect(el.textContent).toContain("timed — 33 minutes");
    expect(el.textContent).toContain("Time left");
    expect(el.textContent).toContain("33:00");
  });

  it("a timed test auto-submits at zero when at least one question was answered", async () => {
    vi.useFakeTimers();
    fetchMock.mockImplementation(async (url: string) => {
      if (String(url).includes("/api/waec/attempts")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            ok: true,
            result: { correct: 1, total: 3, percent: 33 },
            review: QUESTIONS.slice(0, 1).map((q) => ({
              id: q.id,
              number: q.number,
              topic: q.topic,
              stem: q.stem,
              options: q.options,
              chosen: "B",
              correct: "B",
              solution: "",
            })),
          }),
        };
      }
      const parsed = new URL(String(url), "http://localhost");
      const index = Number(parsed.searchParams.get("index"));
      return { ok: true, status: 200, json: async () => ({ question: QUESTIONS[index] }) };
    });
    const deadlineMs = Date.now() + 2000;
    const el = renderRoom({ timed: true, deadlineMs, durationMin: 33 });
    await flush();
    expect(el.textContent).toContain("Time left");
    act(() => {
      buttonByText("Q1 option B").click();
    });
    await act(async () => {
      vi.advanceTimersByTime(3000);
    });
    await flush();
    expect(
      fetchMock.mock.calls.some((call) => String(call[0]).includes("/api/waec/attempts")),
    ).toBe(true);
    expect(el.textContent).toContain("1 out of 3 correct (33%)");
  });

  it("a timed test that runs out with nothing answered never submits and never shows a review", async () => {
    vi.useFakeTimers();
    const deadlineMs = Date.now() + 2000;
    const el = renderRoom({ timed: true, deadlineMs, durationMin: 33 });
    await flush();
    await act(async () => {
      vi.advanceTimersByTime(3000);
    });
    await flush();
    expect(el.textContent).toContain("Time is up");
    expect(el.textContent).toContain("nothing was marked");
    expect(el.textContent).not.toContain("Your result");
    expect(
      fetchMock.mock.calls.some((call) => String(call[0]).includes("/api/waec/attempts")),
    ).toBe(false);
  });
});

describe("WaecExamRoom — answer persistence", () => {
  it("restores answers from initialAnswers on mount", async () => {
    const el = renderRoom({ initialAnswers: ["B", null, "A"] });
    await flush();
    expect(el.textContent).toContain("2 of 3 answered");
    expect(
      (buttonByText("Q1 option B") as HTMLButtonElement).getAttribute("aria-pressed"),
    ).toBe("true");
    act(() => {
      buttonByText("Next →").click();
    });
    await flush();
    expect(el.textContent).toContain("Question 2 of 3");
    act(() => {
      buttonByText("Next →").click();
    });
    await flush();
    expect(el.textContent).toContain("Question 3 of 3");
    expect(
      (buttonByText("Q3 option A") as HTMLButtonElement).getAttribute("aria-pressed"),
    ).toBe("true");
  });

  it("a pick triggers a debounced save with the full answers list", async () => {
    vi.useFakeTimers();
    const el = renderRoom();
    await flush();
    act(() => {
      buttonByText("Q1 option B").click();
    });
    expect(el.textContent).toContain("1 of 3 answered");
    // No save yet: the pick is debounced.
    expect(answerSaves()).toHaveLength(0);
    await act(async () => {
      vi.advanceTimersByTime(500);
    });
    await flush();
    const saves = answerSaves();
    expect(saves).toHaveLength(1);
    expect(saves[0].url).toBe("/api/waec/answers");
    expect(saves[0].body).toEqual({
      sessionKey: "waec:mathematics:2024",
      answers: [
        { id: QUESTIONS[0].id, chosen: "B" },
        { id: QUESTIONS[1].id, chosen: null },
        { id: QUESTIONS[2].id, chosen: null },
      ],
      current: 0,
    });
  });

  it("a simulated refresh keeps the picks", async () => {
    vi.useFakeTimers();
    renderRoom();
    await flush();
    act(() => {
      buttonByText("Q1 option B").click();
    });
    await act(async () => {
      vi.advanceTimersByTime(500);
    });
    await flush();
    expect(answerSaves()).toHaveLength(1);
    // The refresh: the page reloads, the test page reads the
    // stored answers back, and the room mounts with them.
    const stored = answerSaves()[0].body.answers.map((a) => a.chosen);
    unmountRoom();
    const reloaded = renderRoom({ initialAnswers: stored });
    await flush();
    expect(reloaded.textContent).toContain("1 of 3 answered");
    expect(
      (buttonByText("Q1 option B") as HTMLButtonElement).getAttribute("aria-pressed"),
    ).toBe("true");
  });

  it("restores the current question on reload, not question 1", async () => {
    vi.useFakeTimers();
    const el = renderRoom();
    await flush();
    act(() => {
      buttonByText("Next →").click();
    });
    await flush();
    expect(el.textContent).toContain("Question 2 of 3");
    // Moving saves the position with the picks.
    await act(async () => {
      vi.advanceTimersByTime(500);
    });
    await flush();
    const saves = answerSaves();
    expect(saves).toHaveLength(1);
    expect(saves[0].body.current).toBe(1);
    // The refresh: the page reloads, the test page reads the
    // stored position back, and the room mounts on it.
    const stored = saves[0].body;
    unmountRoom();
    const reloaded = renderRoom({
      initialAnswers: stored.answers.map((a) => a.chosen),
      initialCurrent: stored.current,
    });
    await flush();
    expect(reloaded.textContent).toContain("Question 2 of 3");
    expect(reloaded.textContent).not.toContain("Question 1 of 3");
  });

  it("a restored position on a paywalled question shows the prompt, not the stem", async () => {
    fetchMock.mockImplementation(async (url: string) => {
      const parsed = new URL(url, "http://localhost");
      const index = Number(parsed.searchParams.get("index"));
      if (index >= 10) {
        return {
          ok: false,
          status: 402,
          json: async () => ({
            error: "You have viewed your 10 free questions for this test.",
            needsSubscription: true,
            freeViewLimit: 10,
          }),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ question: makeQuestions(12)[index] }),
      };
    });
    // The student was on question 11 when the page went away:
    // resuming lands there, and the paywall greets them
    // exactly as if they had navigated to it.
    const el = renderRoom({
      questionIds: makeQuestions(12).map((q) => q.id),
      initialCurrent: 10,
    });
    await flush();
    expect(el.textContent).toContain("You have viewed your 10 free questions");
    expect(el.textContent).toContain("Subscribe for full usage");
    expect(el.textContent).not.toContain("WAEC question 11?");
    // Going back still works from the restored paywall.
    act(() => {
      buttonByText("Go back to your questions").click();
    });
    await flush();
    expect(el.textContent).toContain("Question 10 of 12");
  });

  it("saves on pagehide with a keepalive request", async () => {
    const el = renderRoom();
    await flush();
    act(() => {
      buttonByText("Q1 option B").click();
    });
    // No debounce wait: leaving the page saves at once.
    act(() => {
      window.dispatchEvent(new Event("pagehide"));
    });
    await flush();
    expect(el.textContent).toContain("1 of 3 answered");
    const saves = answerSaves();
    expect(saves).toHaveLength(1);
    expect(saves[0].keepalive).toBe(true);
    expect(saves[0].body.answers[0]).toEqual({ id: QUESTIONS[0].id, chosen: "B" });
  });

  it("a failed save never blocks answering", async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (String(url).includes("/api/waec/answers")) throw new Error("network down");
      const parsed = new URL(String(url), "http://localhost");
      const index = Number(parsed.searchParams.get("index"));
      return { ok: true, status: 200, json: async () => ({ question: QUESTIONS[index] }) };
    });
    vi.useFakeTimers();
    const el = renderRoom();
    await flush();
    act(() => {
      buttonByText("Q1 option B").click();
    });
    await act(async () => {
      vi.advanceTimersByTime(500);
    });
    await flush();
    expect(el.textContent).toContain("1 of 3 answered");
    expect(
      (buttonByText("Q1 option B") as HTMLButtonElement).getAttribute("aria-pressed"),
    ).toBe("true");
    act(() => {
      buttonByText("Next →").click();
    });
    await flush();
    expect(el.textContent).toContain("Question 2 of 3");
  });
});

describe("WaecExamRoom — site navigation lock", () => {
  it("marks the test as in progress while answering", async () => {
    const el = renderRoom();
    await flush();
    expect(el.textContent).toContain("Question 1 of 3");
    expect(document.documentElement.getAttribute("data-exam-active")).toBe("waec");
    expect(getExamKind()).toBe("waec");
  });

  it("clears the flag when the test is submitted and the result shows", async () => {
    const review: WaecReviewItem[] = QUESTIONS.map((q, i) => ({
      id: q.id,
      number: q.number,
      topic: q.topic,
      stem: q.stem,
      options: q.options,
      chosen: i === 0 ? "B" : null,
      correct: "B",
      solution: "",
    }));
    fetchMock.mockImplementation(async (url: string) => {
      if (String(url).includes("/api/waec/attempts")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            ok: true,
            result: { correct: 1, total: 3, percent: 33 },
            review,
          }),
        };
      }
      const parsed = new URL(String(url), "http://localhost");
      const index = Number(parsed.searchParams.get("index"));
      return { ok: true, status: 200, json: async () => ({ question: QUESTIONS[index] }) };
    });
    const el = renderRoom();
    await flush();
    expect(document.documentElement.getAttribute("data-exam-active")).toBe("waec");
    act(() => {
      buttonByText("Q1 option B").click();
    });
    // The submit asks twice: one tap arms it, the next submits.
    act(() => {
      buttonByText("Submit test").click();
    });
    await act(async () => {
      buttonByText("Tap again to submit").click();
    });
    expect(el.textContent).toContain("1 out of 3 correct (33%)");
    // The test is over: the top and bottom links come back.
    expect(document.documentElement.getAttribute("data-exam-active")).toBeNull();
    expect(getExamKind()).toBeNull();
  });

  it("clears the flag when a timed test runs out with nothing answered", async () => {
    vi.useFakeTimers();
    const deadlineMs = Date.now() + 2000;
    const el = renderRoom({ timed: true, deadlineMs, durationMin: 33 });
    await flush();
    expect(document.documentElement.getAttribute("data-exam-active")).toBe("waec");
    await act(async () => {
      vi.advanceTimersByTime(3000);
    });
    await flush();
    expect(el.textContent).toContain("Time is up");
    expect(document.documentElement.getAttribute("data-exam-active")).toBeNull();
  });

  it("clears the flag when the room unmounts", async () => {
    renderRoom();
    await flush();
    expect(document.documentElement.getAttribute("data-exam-active")).toBe("waec");
    unmountRoom();
    expect(document.documentElement.getAttribute("data-exam-active")).toBeNull();
  });

  it("keeps the flag at the paywall, and the subscribe link still works", async () => {
    fetchMock.mockImplementation(async (url: string) => {
      const parsed = new URL(url, "http://localhost");
      const index = Number(parsed.searchParams.get("index"));
      if (index >= 10) {
        return {
          ok: false,
          status: 402,
          json: async () => ({
            error: "You have viewed your 10 free questions for this test.",
            needsSubscription: true,
            freeViewLimit: 10,
          }),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ question: makeQuestions(12)[index] }),
      };
    });
    const el = renderRoom({ questionIds: makeQuestions(12).map((q) => q.id) });
    await flush();
    act(() => {
      el.querySelector('button[aria-label="Question 11"]')!.dispatchEvent(
        new MouseEvent("click", { bubbles: true }),
      );
    });
    await flush();
    expect(el.textContent).toContain("You have viewed your 10 free questions");
    // The test is still on, so the top and bottom links stay
    // gone — but the subscribe prompt inside the room is the
    // way out, and it is still there.
    expect(document.documentElement.getAttribute("data-exam-active")).toBe("waec");
    expect(el.querySelector('a[href*="/subscribe"]')).not.toBeNull();
  });

  it("sets the flag again when a failed submit returns the student to answering", async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (String(url).includes("/api/waec/attempts")) {
        return {
          ok: false,
          status: 500,
          json: async () => ({ ok: false, error: "Marking failed." }),
        };
      }
      const parsed = new URL(String(url), "http://localhost");
      const index = Number(parsed.searchParams.get("index"));
      return { ok: true, status: 200, json: async () => ({ question: QUESTIONS[index] }) };
    });
    const el = renderRoom();
    await flush();
    expect(document.documentElement.getAttribute("data-exam-active")).toBe("waec");
    act(() => {
      buttonByText("Q1 option B").click();
    });
    act(() => {
      buttonByText("Submit test").click();
    });
    await act(async () => {
      buttonByText("Tap again to submit").click();
    });
    // Marking failed, so the student is back answering — and
    // the links stay gone until a submit goes through.
    expect(el.textContent).toContain("Marking failed.");
    expect(el.textContent).toContain("Question 1 of 3");
    expect(document.documentElement.getAttribute("data-exam-active")).toBe("waec");
  });
});
