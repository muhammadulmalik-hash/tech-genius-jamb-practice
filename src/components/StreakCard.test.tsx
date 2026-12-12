// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import StreakCard from "./StreakCard";
import { computeStreak, type StudySession } from "@/lib/streak";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const at = (isoDay: string) => new Date(`${isoDay}T12:00:00Z`);
const session = (isoDay: string): StudySession => ({
  kind: "drill",
  answeredCount: 10,
  at: at(isoDay),
});

describe("StreakCard", () => {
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
  });

  it("shows streak, banked freeze and freeze progress without shaming copy", async () => {
    const streak = computeStreak(
      [session("2026-12-07"), session("2026-12-08"), session("2026-12-09"), session("2026-12-10"), session("2026-12-11")],
      at("2026-12-12"),
    );
    await act(async () => {
      root.render(<StreakCard streak={streak} />);
    });
    expect(container.textContent).toContain("5 days");
    expect(container.textContent).toContain("one session today keeps it alive");
    expect(container.textContent).toContain("Streak freezes banked: 1");
    expect(container.textContent).toContain("NEPA");
  });

  it("empty state explains any real session counts", async () => {
    const streak = computeStreak([], at("2026-12-12"));
    await act(async () => {
      root.render(<StreakCard streak={streak} />);
    });
    expect(container.textContent).toContain("No streak yet");
    expect(container.textContent).toContain("Any real session counts");
  });
});
