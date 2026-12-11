import { describe, expect, it, vi } from "vitest";

// Pretend the Wounds to Wings batch-2 file does not exist: every other file
// reads normally, but that one read fails with ENOENT — exactly what
// the loader sees for a subject with no later-set file yet. The mock
// is scoped to this file (vitest isolates test files), so the real
// batch-2 tests in questions.test.ts still read the real file.
vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();
  return {
    ...actual,
    readFile: (async (...args: unknown[]) => {
      if (
        typeof args[0] === "string" &&
        args[0].endsWith("wounds-to-wings-batch2.json")
      ) {
        const err = new Error(
          "ENOENT: no such file or directory",
        ) as NodeJS.ErrnoException;
        err.code = "ENOENT";
        throw err;
      }
      return actual.readFile(
        ...(args as Parameters<typeof actual.readFile>),
      );
    }) as typeof actual.readFile,
  };
});

import { loadQuestionBank } from "./questions";

describe("missing later-set file falls back to batch 1", () => {
  it("a missing batch-2 file serves batch 1 instead of failing", async () => {
    const batch1 = await loadQuestionBank("wounds-to-wings", 1);
    const batch2 = await loadQuestionBank("wounds-to-wings", 2);
    expect(batch2).toHaveLength(70);
    expect(batch2.map((question) => question.id)).toEqual(
      batch1.map((question) => question.id),
    );
  });

  it("a bad set number still throws, even with the fallback in place", async () => {
    await expect(loadQuestionBank("wounds-to-wings", 3)).rejects.toThrow(
      "Unknown question set 3",
    );
  });
});
