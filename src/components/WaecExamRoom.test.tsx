// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import WaecExamRoom from "./WaecExamRoom";
import { getExamKind, setExamActive } from "@/lib/examLock";
import type { WaecClientQuestion, WaecReviewItem } from "@/lib/waec";

// React 19's act() needs this flag in a test environment.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// jsdom does not implement scrollIntoView; the room calls it when
// jumping from the navigator.
if (typeof Element !== "undefined" && !Element.prototype.scrollIntoView) {
  Element.prototype.scrollIntoView = () => {};
}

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

/** Every question fetch the room made. */
function questionFetches() {
  return fetchMock.mock.calls
    .map((call) => String(call[0]))
    .filter((url) => url.includes("/api/waec/questions"));
}


/** The run fetches (indices=...), which record no views. */
function runFetches() {
  return questionFetches().filter((u) => u.includes("indices="));
}

/** The single-stem display fetches (index=...), which record views. */
function recordingFetches() {
  return questionFetches().filter((u) => u.includes("index="));
}

/** Serve stems from a bank the way the endpoint does: a run
 * (indices=...) gets one entry per index, a display fetch
 * (index=...) gets the single question. */
function serveQuestions(url: string, bank: WaecClientQuestion[]) {
  const parsed = new URL(url, "http://localhost");
  const rawIndices = parsed.searchParams.get("indices");
  if (rawIndices !== null) {
    const indices = rawIndices.split(",").map(Number);
    return {
      ok: true,
      status: 200,
      json: async () => ({
        questions: indices.map((index) => ({ index, question: bank[index] })),
      }),
    };
  }
  const index = Number(parsed.searchParams.get("index"));
  return {
    ok: true,
    status: 200,
    json: async () => ({ question: bank[index] }),
  };
}

function paywalledResponse() {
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

/** A free user whose budget is already spent past index 9:
 * runs withhold indices 10+ as refused entries, a display
 * fetch for one is a 402. */
function serveCappedAt10(url: string) {
  const bank = makeQuestions(12);
  const parsed = new URL(url, "http://localhost");
  const rawIndices = parsed.searchParams.get("indices");
  if (rawIndices !== null) {
    const indices = rawIndices.split(",").map(Number);
    return {
      ok: true,
      status: 200,
      json: async () => ({
        questions: indices.map((index) =>
          index >= 10 ? { index, refused: true } : { index, question: bank[index] },
        ),
      }),
    };
  }
  const index = Number(parsed.searchParams.get("index"));
  if (index >= 10) return paywalledResponse();
  return {
    ok: true,
    status: 200,
    json: async () => ({ question: bank[index] }),
  };
}

/** A server-shaped free-budget mock: a run fetch only checks
 * the budget in request order and records nothing; a display
 * fetch records the view and refuses the 11th distinct
 * question with a 402. */
function makeBudgetServer(bank: WaecClientQuestion[]) {
  const viewed = new Set<number>();
  const handler = async (url: string) => {
    const parsed = new URL(url, "http://localhost");
    const rawIndices = parsed.searchParams.get("indices");
    if (rawIndices !== null) {
      const indices = rawIndices.split(",").map(Number);
      const allowedNew = new Set<number>();
      const questions = indices.map((index) => {
        if (viewed.has(index) || allowedNew.has(index)) {
          return { index, question: bank[index] };
        }
        if (viewed.size + allowedNew.size < 10) {
          allowedNew.add(index);
          return { index, question: bank[index] };
        }
        return { index, refused: true };
      });
      return { ok: true, status: 200, json: async () => ({ questions }) };
    }
    const index = Number(parsed.searchParams.get("index"));
    if (!viewed.has(index) && viewed.size >= 10) return paywalledResponse();
    viewed.add(index);
    return {
      ok: true,
      status: 200,
      json: async () => ({ question: bank[index] }),
    };
  };
  return { viewed, handler };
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
  // By default every question fetch serves stems from a
  // 50-question bank — runs and single display fetches alike,
  // with no budget. The paywall tests override this.
  fetchMock.mockImplementation(async (url: string) =>
    serveQuestions(String(url), makeQuestions(50)),
  );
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
    // The whole 3-question paper arrived in one run fetch,
    // and opening question 1 recorded its view.
    expect(runFetches()).toEqual([expect.stringContaining("indices=0,1,2")]);
    expect(recordingFetches()).toEqual([expect.stringContaining("index=0")]);
  });

  it("fetches a run of questions at once, and navigating inside it makes no further stem fetches", async () => {
    const el = renderRoom({ questionIds: makeQuestions(12).map((q) => q.id) });
    await flush();
    // On load: one run fetch for questions 1–10, and the
    // view-recording fetch for question 1. The run records no
    // views — recordingFetches holds only question 1.
    expect(runFetches()).toEqual([
      expect.stringContaining("indices=0,1,2,3,4,5,6,7,8,9"),
    ]);
    expect(recordingFetches()).toEqual([expect.stringContaining("index=0")]);
    act(() => {
      buttonByText("Next →").click();
    });
    await flush();
    expect(el.textContent).toContain("Question 2 of 12");
    expect(el.textContent).toContain("WAEC question 2?");
    // Question 2's stem was already on the phone from the run,
    // so no new stem fetch — but opening it still makes the
    // recording fetch for index 1: that fetch is what records
    // the view on the server. Without it the budget would
    // never advance past the first question and the
    // 11th-question paywall would never fire.
    expect(runFetches()).toHaveLength(1);
    expect(recordingFetches()).toEqual([
      expect.stringContaining("index=0"),
      expect.stringContaining("index=1"),
    ]);
    // Moving further inside the run is the same: instant, no
    // stem fetch, one recording per question opened.
    act(() => {
      buttonByText("Next →").click();
    });
    await flush();
    expect(el.textContent).toContain("Question 3 of 12");
    expect(runFetches()).toHaveLength(1);
    expect(recordingFetches()).toHaveLength(3);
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
    fetchMock.mockImplementation(async (url: string) => serveCappedAt10(String(url)));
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
    // A server-shaped mock: a run fetch only checks the budget
    // and records nothing; a display fetch records the view
    // and refuses the 11th distinct question with a 402. The
    // background run here brings question 11's stem while
    // budget remains — the worst case — so the room must still
    // refuse it on its display fetch and drop the cached stem
    // instead of showing it.
    const server = makeBudgetServer(makeQuestions(12));
    const viewed = server.viewed;
    fetchMock.mockImplementation(server.handler);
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
    // stem arrived in a run while budget remained: the display
    // fetch refused it and the cached stem was dropped.
    expect(el.textContent).toContain("You have viewed your 10 free questions");
    expect(el.textContent).toContain("Subscribe for full usage");
    expect(el.textContent).not.toContain("WAEC question 11?");
    // Every question opened made a display fetch — the view was
    // recorded for each of the first 10, and the 11th was
    // refused on its display fetch.
    for (let i = 0; i <= 10; i++) {
      expect(recordingFetches().some((u) => u.includes(`index=${i}`))).toBe(true);
    }
    // Each of the first 10 views was recorded exactly once.
    expect(recordingFetches()).toHaveLength(11);
    expect(viewed.size).toBe(10);
  });

  it("re-opens a question already viewed after the budget is spent, and the paywall does not follow it", async () => {
    const server = makeBudgetServer(makeQuestions(12));
    fetchMock.mockImplementation(server.handler);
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
  it("fetches the next run in the background before the boundary", async () => {
    const el = renderRoom({ questionIds: makeQuestions(25).map((q) => q.id) });
    await flush();
    expect(runFetches()).toEqual([
      expect.stringContaining("indices=0,1,2,3,4,5,6,7,8,9"),
    ]);
    // On question 6 only four cached questions remain ahead,
    // so the next run is fetched in the background.
    act(() => {
      el.querySelector('button[aria-label="Question 6"]')!.dispatchEvent(
        new MouseEvent("click", { bubbles: true }),
      );
    });
    await flush();
    expect(el.textContent).toContain("Question 6 of 25");
    expect(runFetches()).toHaveLength(2);
    expect(runFetches()[1]).toContain("indices=10,11,12,13,14,15,16,17,18,19");
    // Crossing the boundary is instant: question 11 is already
    // on the phone, so opening it makes no stem fetch.
    act(() => {
      el.querySelector('button[aria-label="Question 11"]')!.dispatchEvent(
        new MouseEvent("click", { bubbles: true }),
      );
    });
    await flush();
    expect(el.textContent).toContain("Question 11 of 25");
    expect(el.textContent).toContain("WAEC question 11?");
    expect(runFetches()).toHaveLength(2);
  });

  it("a failed background run is silent — the boundary still loads on display", async () => {
    vi.useFakeTimers();
    let backgroundFails = true;
    fetchMock.mockImplementation(async (url: string) => {
      if (String(url).includes("/api/waec/answers")) {
        return { ok: true, status: 200, json: async () => ({ ok: true }) };
      }
      const parsed = new URL(String(url), "http://localhost");
      const rawIndices = parsed.searchParams.get("indices");
      if (backgroundFails && rawIndices !== null && rawIndices.startsWith("10")) {
        return { ok: false, status: 500, json: async () => ({ error: "down" }) };
      }
      return serveQuestions(String(url), makeQuestions(25));
    });
    const el = renderRoom({ questionIds: makeQuestions(25).map((q) => q.id) });
    await flush();
    act(() => {
      el.querySelector('button[aria-label="Question 6"]')!.dispatchEvent(
        new MouseEvent("click", { bubbles: true }),
      );
    });
    await flush();
    expect(el.textContent).toContain("Question 6 of 25");
    // The background run retries itself (1s, 2s, 4s) and still
    // fails — silently: no error card while reading question 6.
    for (const delay of [1000, 2000, 4000]) {
      await act(async () => {
        vi.advanceTimersByTime(delay);
      });
      await flush();
    }
    expect(el.textContent).toContain("Question 6 of 25");
    expect(el.textContent).not.toContain("could not be loaded");
    // The connection is back: opening question 11 fetches its
    // run on display and shows it.
    backgroundFails = false;
    act(() => {
      el.querySelector('button[aria-label="Question 11"]')!.dispatchEvent(
        new MouseEvent("click", { bubbles: true }),
      );
    });
    await flush();
    expect(el.textContent).toContain("Question 11 of 25");
    expect(el.textContent).toContain("WAEC question 11?");
  });

  it("retries a failed run fetch automatically before showing any error", async () => {
    vi.useFakeTimers();
    let runAttempts = 0;
    fetchMock.mockImplementation(async (url: string) => {
      const parsed = new URL(String(url), "http://localhost");
      if (parsed.searchParams.get("indices") !== null) {
        runAttempts += 1;
        if (runAttempts === 1) throw new Error("network down");
      }
      return serveQuestions(String(url), makeQuestions(12));
    });
    const el = renderRoom({ questionIds: makeQuestions(12).map((q) => q.id) });
    await flush();
    // First attempt dropped: still loading, no error card yet.
    expect(el.textContent).toContain("Loading question…");
    expect(el.textContent).not.toContain("could not be loaded");
    await act(async () => {
      vi.advanceTimersByTime(1000);
    });
    await flush();
    expect(runAttempts).toBe(2);
    expect(el.textContent).toContain("Question 1 of 12");
    expect(el.textContent).toContain("WAEC question 1?");
  });

  it("shows the error card only after every automatic retry fails, and manual retry runs the cycle again", async () => {
    vi.useFakeTimers();
    let runAttempts = 0;
    let connectionBack = false;
    fetchMock.mockImplementation(async (url: string) => {
      const parsed = new URL(String(url), "http://localhost");
      if (parsed.searchParams.get("indices") !== null) {
        runAttempts += 1;
        if (!connectionBack) {
          return { ok: false, status: 503, json: async () => ({ error: "down" }) };
        }
      }
      return serveQuestions(String(url), makeQuestions(12));
    });
    const el = renderRoom({ questionIds: makeQuestions(12).map((q) => q.id) });
    await flush();
    expect(el.textContent).toContain("Loading question…");
    for (const delay of [1000, 2000]) {
      await act(async () => {
        vi.advanceTimersByTime(delay);
      });
      await flush();
      expect(el.textContent).toContain("Loading question…");
      expect(el.textContent).not.toContain("could not be loaded");
    }
    await act(async () => {
      vi.advanceTimersByTime(4000);
    });
    await flush();
    // First attempt plus three retries, then the card.
    expect(runAttempts).toBe(4);
    expect(el.textContent).toContain("could not be loaded");
    connectionBack = true;
    act(() => {
      buttonByText("Try again").click();
    });
    await flush();
    expect(runAttempts).toBe(5);
    expect(el.textContent).toContain("Question 1 of 12");
  });

  it("leaving the room cancels a pending retry", async () => {
    vi.useFakeTimers();
    let runAttempts = 0;
    fetchMock.mockImplementation(async (url: string) => {
      const parsed = new URL(String(url), "http://localhost");
      if (parsed.searchParams.get("indices") !== null) {
        runAttempts += 1;
        throw new Error("network down");
      }
      return serveQuestions(String(url), makeQuestions(12));
    });
    renderRoom({ questionIds: makeQuestions(12).map((q) => q.id) });
    await flush();
    expect(runAttempts).toBe(1);
    unmountRoom();
    await act(async () => {
      vi.advanceTimersByTime(10000);
    });
    await flush();
    expect(runAttempts).toBe(1);
  });

  it("never retries a 402 refusal", async () => {
    vi.useFakeTimers();
    fetchMock.mockImplementation(async (url: string) => serveCappedAt10(String(url)));
    const el = renderRoom({
      questionIds: makeQuestions(12).map((q) => q.id),
      initialCurrent: 10,
    });
    await flush();
    expect(el.textContent).toContain("You have viewed your 10 free questions");
    expect(runFetches()).toHaveLength(1);
    await act(async () => {
      vi.advanceTimersByTime(10000);
    });
    await flush();
    expect(runFetches()).toHaveLength(1);
    expect(el.textContent).toContain("You have viewed your 10 free questions");
  });

  it("never retries another 4xx refusal", async () => {
    vi.useFakeTimers();
    let runAttempts = 0;
    fetchMock.mockImplementation(async (url: string) => {
      const parsed = new URL(String(url), "http://localhost");
      if (parsed.searchParams.get("indices") !== null) {
        runAttempts += 1;
        return { ok: false, status: 404, json: async () => ({ error: "gone" }) };
      }
      return serveQuestions(String(url), makeQuestions(12));
    });
    const el = renderRoom({ questionIds: makeQuestions(12).map((q) => q.id) });
    await flush();
    expect(runAttempts).toBe(1);
    expect(el.textContent).toContain("could not be loaded");
    await act(async () => {
      vi.advanceTimersByTime(10000);
    });
    await flush();
    expect(runAttempts).toBe(1);
  });

  it("opening a budget-refused index shows the paywall with no fetch", async () => {
    fetchMock.mockImplementation(async (url: string) => serveCappedAt10(String(url)));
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
    expect(el.textContent).not.toContain("WAEC question 11?");
    const runsAtPaywall = runFetches().length;
    // Back to question 10, then to 11 again: the refusal is
    // remembered, so the paywall shows with no fetch at all.
    act(() => {
      buttonByText("Go back to your questions").click();
    });
    await flush();
    expect(el.textContent).toContain("Question 10 of 12");
    act(() => {
      el.querySelector('button[aria-label="Question 11"]')!.dispatchEvent(
        new MouseEvent("click", { bubbles: true }),
      );
    });
    await flush();
    expect(el.textContent).toContain("You have viewed your 10 free questions");
    expect(runFetches()).toHaveLength(runsAtPaywall);
    expect(recordingFetches().some((u) => u.includes("index=10"))).toBe(false);
  });

  it("cached-but-undisplayed stems never count as views", async () => {
    const server = makeBudgetServer(makeQuestions(25));
    fetchMock.mockImplementation(server.handler);
    const el = renderRoom({ questionIds: makeQuestions(25).map((q) => q.id) });
    await flush();
    // The first run brought questions 1–10; only question 1
    // was opened, so only one view is recorded.
    expect(server.viewed).toEqual(new Set([0]));
    // Jump to question 10, then 11: questions 2–9 sat cached
    // and undisplayed, so question 11 is only the third
    // distinct question opened — no paywall.
    act(() => {
      el.querySelector('button[aria-label="Question 10"]')!.dispatchEvent(
        new MouseEvent("click", { bubbles: true }),
      );
    });
    await flush();
    expect(el.textContent).toContain("Question 10 of 25");
    act(() => {
      el.querySelector('button[aria-label="Question 11"]')!.dispatchEvent(
        new MouseEvent("click", { bubbles: true }),
      );
    });
    await flush();
    expect(el.textContent).toContain("Question 11 of 25");
    expect(el.textContent).toContain("WAEC question 11?");
    expect(el.textContent).not.toContain("You have viewed your 10 free questions");
    expect(server.viewed).toEqual(new Set([0, 9, 10]));
  });

  it("a subscriber receives full runs with no paywall", async () => {
    const el = renderRoom({ questionIds: makeQuestions(25).map((q) => q.id) });
    await flush();
    act(() => {
      el.querySelector('button[aria-label="Question 11"]')!.dispatchEvent(
        new MouseEvent("click", { bubbles: true }),
      );
    });
    await flush();
    expect(el.textContent).toContain("Question 11 of 25");
    expect(el.textContent).toContain("WAEC question 11?");
    act(() => {
      el.querySelector('button[aria-label="Question 21"]')!.dispatchEvent(
        new MouseEvent("click", { bubbles: true }),
      );
    });
    await flush();
    expect(el.textContent).toContain("Question 21 of 25");
    expect(el.textContent).toContain("WAEC question 21?");
    expect(el.textContent).not.toContain("You have viewed your 10 free questions");
    expect(runFetches().some((u) => u.includes("indices=10,11,12,13,14,15,16,17,18,19"))).toBe(true);
    expect(runFetches().some((u) => u.includes("indices=20,21,22,23,24"))).toBe(true);
  });

  it("a free user can view and jump to any question; the banner comes only on answering an 11th distinct question, and changing an existing answer stays allowed", async () => {
    // Default mock serves every stem (viewing is free) and the
    // room is unsubscribed by default.
    const el = renderRoom({ questionIds: makeQuestions(12).map((q) => q.id) });
    await flush();
    const jump = async (n: number) => {
      act(() => {
        el.querySelector(`button[aria-label="Question ${n}"]`)!.dispatchEvent(
          new MouseEvent("click", { bubbles: true }),
        );
      });
      await flush();
    };
    // Jump straight past the free answers: stems show, no banner.
    await jump(12);
    expect(el.textContent).toContain("Question 12 of 12");
    expect(el.textContent).toContain("WAEC question 12?");
    await jump(11);
    expect(el.textContent).toContain("WAEC question 11?");
    expect(el.textContent).not.toContain(
      "You have answered your 10 free questions",
    );
    // Answer 10 distinct questions: the 10th brings no banner.
    await jump(1);
    for (let n = 1; n <= 10; n += 1) {
      act(() => {
        buttonByText(`Q${n} option A`).click();
      });
      if (n < 10) {
        act(() => {
          buttonByText("Next →").click();
        });
        await flush();
      }
    }
    expect(el.textContent).toContain("10 of 12 answered");
    expect(el.textContent).not.toContain(
      "You have answered your 10 free questions",
    );
    // Changing one of the 10 answers stays allowed.
    await jump(1);
    act(() => {
      buttonByText("Q1 option B").click();
    });
    expect(el.textContent).not.toContain(
      "You have answered your 10 free questions",
    );
    expect(el.textContent).toContain("10 of 12 answered");
    expect(buttonByText("Q1 option B").getAttribute("aria-pressed")).toBe("true");
    // Viewing an 11th distinct question is still free; trying
    // to answer it shows the banner above the question — the
    // stem and navigator stay up, and the pick is not recorded.
    await jump(12);
    expect(el.textContent).toContain("WAEC question 12?");
    expect(el.textContent).not.toContain(
      "You have answered your 10 free questions",
    );
    act(() => {
      buttonByText("Q12 option A").click();
    });
    expect(el.textContent).toContain("You have answered your 10 free questions");
    expect(el.textContent).toContain(
      "You can keep viewing and jumping to any question.",
    );
    expect(el.textContent).toContain("WAEC question 12?");
    expect(el.querySelector('[aria-label="Question navigator"]')).not.toBeNull();
    expect(el.textContent).toContain("10 of 12 answered");
    expect(buttonByText("Q12 option A").getAttribute("aria-pressed")).toBe("false");
    // Keep viewing dismisses the banner; jumping on still works.
    act(() => {
      buttonByText("Keep viewing questions").click();
    });
    expect(el.textContent).not.toContain(
      "You have answered your 10 free questions",
    );
    await jump(11);
    expect(el.textContent).toContain("WAEC question 11?");
    expect(el.textContent).not.toContain(
      "You have answered your 10 free questions",
    );
  });
});

describe("WaecExamRoom — jump-to-question navigator", () => {
  it("renders at the top of the room with every question number, as in Practice by Subject", async () => {
    fetchMock.mockImplementation(async (url: string) =>
      serveQuestions(String(url), makeQuestions(80)),
    );
    const el = renderRoom({ questionIds: makeQuestions(80).map((q) => q.id) });
    await flush();
    const nav = el.querySelector('[aria-label="Question navigator"]');
    expect(nav).not.toBeNull();
    // At the top: the navigator comes before the question card.
    const questionHeading = [...el.querySelectorAll("p")].find((p) =>
      p.textContent?.includes("Question 1 of 80"),
    );
    expect(questionHeading).toBeDefined();
    expect(
      nav!.compareDocumentPosition(questionHeading!) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    // The whole paper is numbered — an 80-question English
    // paper included — with the toggle, count and legend.
    expect(nav!.querySelectorAll('button[aria-label^="Question"]').length).toBe(80);
    expect(nav!.querySelector('button[aria-label="Question 80"]')).not.toBeNull();
    expect(nav!.textContent).toContain("Jump to a question");
    expect(nav!.textContent).toContain("0 of 80 answered");
    expect(nav!.textContent).toContain("You are here");
    expect(nav!.textContent).toContain("Answered");
    expect(nav!.textContent).toContain("Not answered");
    const toggle = [...nav!.querySelectorAll("button")].find(
      (b) => b.textContent === "Hide",
    );
    expect(toggle).toBeDefined();
    expect(toggle!.getAttribute("aria-expanded")).toBe("true");
    // The current question is marked.
    expect(
      nav!.querySelector('button[aria-label="Question 1"]')!.getAttribute("aria-current"),
    ).toBe("true");
  });

  it("the Hide/Show toggle collapses and expands the numbers", async () => {
    const el = renderRoom();
    await flush();
    const nav = () => el.querySelector('[aria-label="Question navigator"]')!;
    expect(nav().querySelectorAll('button[aria-label^="Question"]').length).toBe(3);
    act(() => {
      buttonByText("Hide").click();
    });
    expect(nav().querySelectorAll('button[aria-label^="Question"]').length).toBe(0);
    expect(buttonByText("Show").getAttribute("aria-expanded")).toBe("false");
    // The question itself is untouched by hiding the numbers.
    expect(el.textContent).toContain("WAEC question 1?");
    act(() => {
      buttonByText("Show").click();
    });
    expect(nav().querySelectorAll('button[aria-label^="Question"]').length).toBe(3);
    expect(buttonByText("Hide").getAttribute("aria-expanded")).toBe("true");
  });

  it("tapping a number jumps there; answered/current states show and picks persist", async () => {
    vi.useFakeTimers();
    const el = renderRoom();
    await flush();
    act(() => {
      buttonByText("Q1 option B").click();
    });
    act(() => {
      el.querySelector('button[aria-label="Question 3"]')!.dispatchEvent(
        new MouseEvent("click", { bubbles: true }),
      );
    });
    await flush();
    expect(el.textContent).toContain("Question 3 of 3");
    expect(el.textContent).toContain("WAEC question 3?");
    const nav = el.querySelector('[aria-label="Question navigator"]')!;
    expect(nav.textContent).toContain("1 of 3 answered");
    expect(
      nav.querySelector('button[aria-label="Question 3"]')!.getAttribute("aria-current"),
    ).toBe("true");
    // Question 1 is shaded answered; question 2 is not.
    expect(nav.querySelector('button[aria-label="Question 1"]')!.className).toContain(
      "bg-tg-mist",
    );
    expect(nav.querySelector('button[aria-label="Question 2"]')!.className).not.toContain(
      "bg-tg-mist",
    );
    // The jump saved the position with the pick, so a refresh
    // resumes on question 3 with the answer kept.
    await act(async () => {
      vi.advanceTimersByTime(500);
    });
    await flush();
    const saves = answerSaves();
    expect(saves.length).toBeGreaterThan(0);
    expect(saves[saves.length - 1].body.current).toBe(2);
    expect(saves[saves.length - 1].body.answers[0].chosen).toBe("B");
    // Jumping back, the pick is still selected.
    act(() => {
      el.querySelector('button[aria-label="Question 1"]')!.dispatchEvent(
        new MouseEvent("click", { bubbles: true }),
      );
    });
    await flush();
    expect(el.textContent).toContain("Question 1 of 3");
    expect(buttonByText("Q1 option B").getAttribute("aria-pressed")).toBe("true");
  });

  it("jumping beyond the view budget shows the paywall with no stem, and jumping back works", async () => {
    fetchMock.mockImplementation(async (url: string) => serveCappedAt10(String(url)));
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
    expect(el.textContent).not.toContain("WAEC question 11?");
    // The navigator stays up at the paywall, numbers only.
    const nav = el.querySelector('[aria-label="Question navigator"]');
    expect(nav).not.toBeNull();
    expect(nav!.textContent).not.toContain("WAEC question");
    act(() => {
      el.querySelector('button[aria-label="Question 1"]')!.dispatchEvent(
        new MouseEvent("click", { bubbles: true }),
      );
    });
    await flush();
    expect(el.textContent).toContain("Question 1 of 12");
    expect(el.textContent).toContain("WAEC question 1?");
  });
});

describe("WaecExamRoom — submitting", () => {
  it("submits ids + chosen letters and shows the score with the worked solutions", async () => {
    const review: WaecReviewItem[] = QUESTIONS.map((q, i) => ({
      id: q.id,
      displayNumber: i + 1,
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
      return serveQuestions(String(url), QUESTIONS);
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

  it("shows the capped note when the server scored only their 10 free questions", async () => {
    const review: WaecReviewItem[] = QUESTIONS.slice(0, 1).map((q) => ({
      id: q.id,
      displayNumber: 1,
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
      return serveQuestions(String(url), QUESTIONS);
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
    expect(el.textContent).toContain("This is your score for your 10 free questions.");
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
      return serveQuestions(String(url), QUESTIONS);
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
      displayNumber: i + 1,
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
      return serveQuestions(String(url), topicless);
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
              displayNumber: 1,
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
      return serveQuestions(String(url), QUESTIONS);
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
    fetchMock.mockImplementation(async (url: string) => serveCappedAt10(String(url)));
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

  it("resumes with 10 answers saved straight into taking, not the banner", async () => {
    const el = renderRoom({
      questionIds: makeQuestions(12).map((q) => q.id),
      initialAnswers: [...Array(10).fill("A"), null, null],
      initialCurrent: 10,
    });
    await flush();
    // Taking, on question 11, answers kept, no banner yet.
    expect(el.textContent).toContain("Question 11 of 12");
    expect(el.textContent).toContain("WAEC question 11?");
    expect(el.textContent).toContain("10 of 12 answered");
    expect(el.textContent).not.toContain(
      "You have answered your 10 free questions",
    );
    // The banner returns only on answering that 11th question,
    // with the question still visible and the pick unrecorded.
    act(() => {
      buttonByText("Q11 option A").click();
    });
    expect(el.textContent).toContain("You have answered your 10 free questions");
    expect(el.textContent).toContain("WAEC question 11?");
    expect(el.textContent).toContain("10 of 12 answered");
    expect(buttonByText("Q11 option A").getAttribute("aria-pressed")).toBe("false");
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
      return serveQuestions(String(url), QUESTIONS);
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
      displayNumber: i + 1,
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
      return serveQuestions(String(url), QUESTIONS);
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
    fetchMock.mockImplementation(async (url: string) => serveCappedAt10(String(url)));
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
      return serveQuestions(String(url), QUESTIONS);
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
