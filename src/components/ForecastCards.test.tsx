// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import ForecastPanel from "./ForecastPanel";
import MistakeCardSession from "./MistakeCardSession";
import { buildForecast, type TimedAnswer } from "@/lib/forecast";
import type { SessionCard } from "@/lib/mistakeCards";

// React 19's act() needs this flag in a test environment.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SUBJECTS = ["english", "biology", "chemistry", "physics"];
const NAMES = {
  english: "Use of English",
  biology: "Biology",
  chemistry: "Chemistry",
  physics: "Physics",
};

function history(perSubject: [number, number][]): TimedAnswer[] {
  return SUBJECTS.flatMap((subject, s) =>
    Array.from({ length: perSubject[s][0] }, (_, i) => ({
      questionId: `${subject}-${i}`,
      subject,
      topic: "Ecology",
      correct: i < perSubject[s][1],
      at: Date.now() - 1000,
    })),
  );
}

describe("ForecastPanel + MistakeCardSession", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.restoreAllMocks();
  });

  it("ready forecast shows a rounded range, confidence and the caveat — not a bare point", async () => {
    const forecast = buildForecast(
      SUBJECTS,
      history([[60, 45], [40, 30], [40, 30], [40, 30]]),
    );
    await act(async () =>
      root.render(<ForecastPanel forecast={forecast} subjectNames={NAMES} />),
    );
    expect(container.textContent).toContain("about 300");
    expect(container.textContent).toContain("Likely range");
    expect(container.textContent).toContain("confidence");
    expect(container.textContent).toContain("not a promise");
    expect(container.textContent).toContain("Where marks are leaking");
  });

  it("insufficient data shows no projected number, only what is needed", async () => {
    const forecast = buildForecast(SUBJECTS, history([[10, 9], [0, 0], [0, 0], [0, 0]]));
    await act(async () =>
      root.render(<ForecastPanel forecast={forecast} subjectNames={NAMES} />),
    );
    expect(container.textContent).toContain("Not enough practice yet");
    expect(container.textContent).toContain("10 more needed");
    expect(container.textContent).not.toContain("/ 400");
  });

  it("card front hides the answer; reveal shows answer, chosen and why; know posts the review", async () => {
    const fetchMock = vi.fn(async () => ({ ok: true }));
    vi.stubGlobal("fetch", fetchMock);
    const card: SessionCard = {
      questionId: "bio-1",
      subject: "biology",
      topic: "Ecology",
      question: "Which gas do plants absorb?",
      options: ["Oxygen", "Carbon dioxide", "Nitrogen", "Hydrogen"],
      answer: 1,
      chosen: 0,
      explanation: "Plants absorb carbon dioxide for photosynthesis.",
      image: null,
      lastMissedAt: Date.now(),
      timesMissed: 2,
      state: null,
      isNew: true,
      due: true,
    };
    await act(async () =>
      root.render(<MistakeCardSession cards={[card]} subjectNames={NAMES} />),
    );
    expect(container.textContent).toContain("Which gas do plants absorb?");
    expect(container.textContent).not.toContain("correct answer");
    expect(container.textContent).not.toContain("photosynthesis");

    const show = [...container.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("Show answer"),
    )!;
    await act(async () => show.click());
    expect(container.textContent).toContain("correct answer");
    expect(container.textContent).toContain("what you chose");
    expect(container.textContent).toContain("photosynthesis");

    const know = [...container.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("I know this now"),
    )!;
    await act(async () => know.click());
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/cards/review",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ questionId: "bio-1", known: true }),
      }),
    );
    expect(container.textContent).toContain("Session done");
    expect(container.textContent).toContain("knew 1 of 1");
  });
});
