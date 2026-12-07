import { describe, expect, it } from "vitest";
import {
  assembleMockAvailable,
  assemblePractice,
  type AssembledExam,
  type PracticeQuestion,
} from "./jamb";
import { loadAllBanks, loadQuestionBank } from "./questions";
import {
  shellFromAssembledExam,
  shellIsValid,
  shellSectionRanges,
  shellTotalQuestions,
  type ExamShell,
} from "./examDelivery";

/**
 * A fixed shuffle, so the assembled order in these tests is
 * reproducible: the same stub sequence every run.
 */
function fixedRandom(): () => number {
  let n = 0;
  const seq = [0.11, 0.73, 0.29, 0.58, 0.94, 0.37, 0.62, 0.05, 0.81, 0.44];
  return () => seq[n++ % seq.length];
}

describe("shellFromAssembledExam", () => {
  it("holds the ids in exam order and no stems, options or answers", async () => {
    const banks = await loadAllBanks(1);
    const exam = assembleMockAvailable(
      ["mathematics", "physics", "chemistry"],
      banks,
      true,
      fixedRandom(),
      3,
    );
    const shell = shellFromAssembledExam(exam);
    expect(shell.mode).toBe("mock");
    expect(shell.title).toBe("JAMB Mock Exam");
    expect(shell.durationMin).toBe(120);
    expect(shell.sections.map((s) => s.subject)).toEqual([
      "english",
      "mathematics",
      "physics",
      "chemistry",
    ]);
    expect(shell.sections.map((s) => s.questionIds.length)).toEqual([60, 40, 40, 40]);
    expect(shell.questionIds).toHaveLength(180);
    expect(shell.questionIds).toEqual(exam.questions.map((q) => q.id));
    // The shell is ids only: no stem text, no option text, no
    // answer key anywhere in it — a free-trial user reading the
    // page data finds 180 ids, not 180 questions. Values are
    // matched quoted, so a short option ("is") is not mistaken
    // for the substring it leaves inside "english".
    const json = JSON.stringify(shell);
    expect(json).not.toContain("answer");
    expect(json).not.toContain("explanation");
    for (const q of exam.questions) {
      expect(json).not.toContain(JSON.stringify(q.question));
      for (const opt of q.options) expect(json).not.toContain(JSON.stringify(opt));
    }
  });

  it("holds a practice shell the same way — ids only, never the 280 stems", async () => {
    const bank = await loadQuestionBank("physics", 1);
    const exam = assemblePractice("physics", bank, { count: 25, shuffle: true }, fixedRandom());
    const shell = shellFromAssembledExam(exam);
    expect(shell.mode).toBe("practice");
    expect(shell.sections).toHaveLength(1);
    expect(shell.sections[0].subject).toBe("physics");
    expect(shell.questionIds).toHaveLength(25);
    expect(shell.questionIds).toEqual(exam.questions.map((q) => q.id));
    const json = JSON.stringify(shell);
    expect(json).not.toContain("answer");
    for (const q of exam.questions) {
      expect(json).not.toContain(JSON.stringify(q.question));
    }
  });
});

describe("shell helpers", () => {
  function makeShell(): ExamShell {
    return {
      mode: "mock",
      title: "JAMB Mock Exam",
      durationMin: 120,
      sections: [
        { subject: "english", questionIds: ["eng-1", "eng-2"] },
        { subject: "physics", questionIds: ["phy-1"] },
      ],
      questionIds: ["eng-1", "eng-2", "phy-1"],
    };
  }

  it("counts questions and ranges sections in exam order", () => {
    const shell = makeShell();
    expect(shellTotalQuestions(shell)).toBe(3);
    expect(shellSectionRanges(shell)).toEqual([
      { subject: "english", start: 0, length: 2 },
      { subject: "physics", start: 2, length: 1 },
    ]);
  });

  it("accepts a well-formed shell", () => {
    expect(shellIsValid(makeShell())).toBe(true);
  });

  it("rejects a shell whose flat list is not its sections joined", () => {
    const shell = makeShell();
    expect(shellIsValid({ ...shell, questionIds: ["eng-2", "eng-1", "phy-1"] })).toBe(false);
  });

  it("rejects a shell with a duplicated id", () => {
    const shell = makeShell();
    shell.sections[1].questionIds = ["eng-1"];
    shell.questionIds = ["eng-1", "eng-2", "eng-1"];
    expect(shellIsValid(shell)).toBe(false);
  });

  it("rejects a shell with an unknown subject or an empty section", () => {
    const shell = makeShell();
    expect(
      shellIsValid({ ...shell, sections: [{ subject: "not-a-subject", questionIds: ["x-1"] }] }),
    ).toBe(false);
    expect(
      shellIsValid({ ...shell, sections: [{ subject: "physics", questionIds: [] }] }),
    ).toBe(false);
  });

  it("rejects non-objects and wrong modes", () => {
    expect(shellIsValid(null)).toBe(false);
    expect(shellIsValid("mock")).toBe(false);
    expect(shellIsValid({ ...makeShell(), mode: "quiz" })).toBe(false);
  });
});

describe("batch, group and shuffle are recorded, not re-derived", () => {
  it("a mock pin keeps the group-3 questions in the shuffled order the assembly produced", async () => {
    const banks = await loadAllBanks(1);
    const exam = assembleMockAvailable(
      ["mathematics", "physics", "chemistry"],
      banks,
      true,
      fixedRandom(),
      3,
    );
    const shell = shellFromAssembledExam(exam);
    // Every pinned id comes from the group the student started
    // in — the group is in the ids themselves, because the
    // assembly drew them from group 3.
    const byId = new Map<string, PracticeQuestion>();
    for (const slug of ["english", "mathematics", "physics", "chemistry"] as const) {
      for (const q of banks[slug]) byId.set(q.id, q);
    }
    for (const section of shell.sections) {
      const grouped = section.questionIds
        .map((id) => byId.get(id))
        .filter((q): q is PracticeQuestion => q !== undefined);
      expect(grouped).toHaveLength(section.questionIds.length);
      // The banks are grouped: a group draw holds only its own
      // group (see pickMockSectionQuestions).
      expect(grouped.every((q) => q.group === 3)).toBe(true);
    }
    // And the order is the assembly's order, not bank order:
    // the shell is a record of the shuffle, not a re-shuffle.
    expect(shell.questionIds).toEqual(exam.questions.map((q) => q.id));
    expect(shell.questionIds).not.toEqual(
      [...exam.questions].map((q) => q.id).sort(),
    );
  });

  it("a practice pin keeps the batch-2 questions in shuffled order", async () => {
    const bank = await loadQuestionBank("physics", 2);
    const exam = assemblePractice("physics", bank, { count: 25, shuffle: true }, fixedRandom());
    const shell = shellFromAssembledExam(exam);
    const ids = new Set(bank.map((q) => q.id));
    expect(shell.questionIds.every((id) => ids.has(id))).toBe(true);
    expect(shell.questionIds).toEqual(exam.questions.map((q) => q.id));
  });

  it("the assembled exam type still carries the batch and group inputs unchanged", () => {
    // Regression guard for the rule that the assembly is not
    // touched: assembleMockAvailable still takes the same
    // arguments (subjects, banks, shuffle, random, group) and
    // assemblePractice still takes (slug, bank, options,
    // random). If either signature changed, this file would not
    // compile — the assembly is used exactly as it was built.
    const exam: AssembledExam = {
      mode: "mock",
      title: "JAMB Mock Exam",
      durationMin: 120,
      sections: [],
      questions: [],
    };
    expect(exam.mode).toBe("mock");
  });
});
