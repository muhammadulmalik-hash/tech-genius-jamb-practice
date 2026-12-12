// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import ResultsPage from "./page";
import {
  PENDING_STORAGE_KEY,
  RESULT_STORAGE_KEY,
  type PendingSubmission,
  type StoredResult,
} from "@/components/ExamRoom";
import type { ExamResult } from "@/lib/jamb";

// React 19's act() needs this flag in a test environment.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

function makeResult(totalScore: number, autoSubmitted = true): ExamResult {
  return {
    mode: "mock",
    title: "Mock exam",
    answers: [0],
    subjects: [{ subject: "english", correct: 1, total: 60, score: totalScore }],
    totalScore,
    totalPossible: 400,
    autoSubmitted,
  };
}

function storedResult(
  sessionKey: string,
  startedAt: number,
  totalScore: number,
  autoSubmitted = true,
): StoredResult {
  return {
    result: makeResult(totalScore, autoSubmitted),
    review: [],
    subscribed: true,
    sessionKey,
    startedAt,
    savedToAccount: true,
  };
}

function pendingSubmission(
  sessionKey: string,
  startedAt: number,
): PendingSubmission {
  return {
    submission: {
      mode: "mock",
      title: "Mock exam",
      durationMin: 120,
      subjects: ["english"],
      answers: [{ id: "eng-1", chosen: 0 }],
      autoSubmitted: true,
      sessionKey,
      startedAt,
      save: true,
    },
    subscribed: true,
  };
}

describe("Results page sitting identity", () => {
  let container: HTMLDivElement;
  let root: Root;
  let fetchMock: ReturnType<typeof vi.fn>;
  // The score the recovery fetch returns for the pending sitting.
  let recoveredScore: number;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    sessionStorage.clear();
    recoveredScore = 231;
    fetchMock = vi.fn(async (url: string) => url === "/api/profile"
      ? { ok: true, json: async () => ({ name: "Test Student", hasPicture: false }) }
      : {
          ok: true,
          json: async () => ({
            result: makeResult(recoveredScore),
            review: [],
            savedToAccount: true,
          }),
        });
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    vi.unstubAllGlobals();
  });

  async function renderResults() {
    await act(async () => {
      root.render(<ResultsPage />);
    });
    await act(async () => {});
    await act(async () => {});
  }

  it("shows the current sitting's result after consecutive auto-submits, never the previous one", async () => {
    // First auto-submitted mock: its recovery stored the result
    // (28/400) and cleared the pending submission.
    sessionStorage.setItem(
      RESULT_STORAGE_KEY,
      JSON.stringify(storedResult("mock:group=1", 1_000, 28)),
    );
    // Second auto-submitted mock, straight after: the room wrote
    // its pending submission and navigated here, with the first
    // sitting's result still stored. The page must re-score the
    // pending sitting and show ITS result, not 28 again.
    sessionStorage.setItem(
      PENDING_STORAGE_KEY,
      JSON.stringify(pendingSubmission("mock:group=2", 2_000)),
    );
    await renderResults();
    expect(fetchMock.mock.calls.filter(([u]) => u !== "/api/profile")).toHaveLength(1);
    expect(container.textContent).toContain("231");
    expect(container.textContent).not.toContain("28 / 400");
    expect(sessionStorage.getItem(PENDING_STORAGE_KEY)).toBeNull();
    const stored = JSON.parse(
      sessionStorage.getItem(RESULT_STORAGE_KEY) ?? "{}",
    ) as StoredResult;
    expect(stored.startedAt).toBe(2_000);
    expect(stored.result.totalScore).toBe(231);

    // Third auto-submitted mock, again straight after: the same
    // again — its own result, not the second sitting's.
    await act(async () => {
      root.unmount();
    });
    root = createRoot(container);
    recoveredScore = 315;
    sessionStorage.setItem(
      PENDING_STORAGE_KEY,
      JSON.stringify(pendingSubmission("mock:group=3", 3_000)),
    );
    await renderResults();
    expect(container.textContent).toContain("315");
    expect(container.textContent).not.toContain("231");
  });

  it("never recovers a stale pending submission over a newer stored result", async () => {
    sessionStorage.setItem(
      RESULT_STORAGE_KEY,
      JSON.stringify(storedResult("mock:group=2", 2_000, 231)),
    );
    sessionStorage.setItem(
      PENDING_STORAGE_KEY,
      JSON.stringify(pendingSubmission("mock:group=1", 1_000)),
    );
    await renderResults();
    expect(fetchMock.mock.calls.filter(([u]) => u !== "/api/profile")).toHaveLength(0);
    expect(container.textContent).toContain("231");
    // The stale pending is dropped so it cannot surface later.
    expect(sessionStorage.getItem(PENDING_STORAGE_KEY)).toBeNull();
  });

  it("shows a stored manual result as before, with no recovery fetch", async () => {
    sessionStorage.setItem(
      RESULT_STORAGE_KEY,
      JSON.stringify(storedResult("mock:group=1", 1_000, 264, false)),
    );
    await renderResults();
    expect(fetchMock.mock.calls.filter(([u]) => u !== "/api/profile")).toHaveLength(0);
    expect(container.textContent).toContain("264");
    expect(container.textContent).not.toContain("submitted automatically");
  });

  it("recovers a pending submission when there is no stored result", async () => {
    sessionStorage.setItem(
      PENDING_STORAGE_KEY,
      JSON.stringify(pendingSubmission("mock:group=1", 1_000)),
    );
    await renderResults();
    expect(fetchMock.mock.calls.filter(([u]) => u !== "/api/profile")).toHaveLength(1);
    expect(container.textContent).toContain("231");
    expect(container.textContent).toContain("submitted automatically");
  });
});
