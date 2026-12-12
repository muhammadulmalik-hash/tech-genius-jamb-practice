import { describe, expect, it } from "vitest";
import {
  BOOKMARK_LIMIT,
  bookmarkLimitReached,
  isReportReason,
  validateBookmarkInput,
  validateReportInput,
} from "./notebook";

describe("validateBookmarkInput", () => {
  it("accepts a full question ref", () => {
    expect(
      validateBookmarkInput({ subject: "biology", batch: 2, questionId: "bio-tp-077" }),
    ).toEqual({ ok: true, value: { subject: "biology", batch: 2, questionId: "bio-tp-077" } });
  });

  it("requires the batch — a bookmark names one exact question", () => {
    expect(validateBookmarkInput({ subject: "biology", questionId: "bio-1" }).ok).toBe(false);
    expect(validateBookmarkInput({ subject: "biology", batch: 0, questionId: "bio-1" }).ok).toBe(false);
    expect(validateBookmarkInput({ subject: "biology", batch: 1.5, questionId: "bio-1" }).ok).toBe(false);
  });

  it("rejects unknown subjects and malformed ids", () => {
    expect(validateBookmarkInput({ subject: "alchemy", batch: 1, questionId: "x-1" }).ok).toBe(false);
    expect(validateBookmarkInput({ subject: "biology", batch: 1, questionId: "../etc" }).ok).toBe(false);
    expect(validateBookmarkInput({ subject: "biology", batch: 1, questionId: "" }).ok).toBe(false);
    expect(validateBookmarkInput(null).ok).toBe(false);
  });
});

describe("bookmarkLimitReached", () => {
  it("caps new bookmarks but never blocks re-saving an existing one", () => {
    expect(bookmarkLimitReached(BOOKMARK_LIMIT - 1, false)).toBe(false);
    expect(bookmarkLimitReached(BOOKMARK_LIMIT, false)).toBe(true);
    expect(bookmarkLimitReached(BOOKMARK_LIMIT, true)).toBe(false);
  });
});

describe("validateReportInput", () => {
  it("accepts a report with and without a batch (exam room)", () => {
    expect(
      validateReportInput({ subject: "physics", batch: 1, questionId: "phy-125", reason: "missing-diagram" }),
    ).toEqual({
      ok: true,
      value: { subject: "physics", batch: 1, questionId: "phy-125", reason: "missing-diagram", note: null },
    });
    const noBatch = validateReportInput({
      subject: "physics",
      questionId: "phy-125",
      reason: "wrong-answer",
      note: "  Option B is   correct. ",
    });
    expect(noBatch.ok && noBatch.value.batch).toBeNull();
    expect(noBatch.ok && noBatch.value.note).toBe("Option B is correct.");
  });

  it("rejects unknown reasons and overlong notes", () => {
    expect(
      validateReportInput({ subject: "physics", questionId: "phy-1", reason: "spam" }).ok,
    ).toBe(false);
    expect(
      validateReportInput({
        subject: "physics",
        questionId: "phy-1",
        reason: "typo",
        note: "x".repeat(501),
      }).ok,
    ).toBe(false);
  });

  it("'other' requires a note so the queue stays actionable", () => {
    expect(
      validateReportInput({ subject: "physics", questionId: "phy-1", reason: "other" }).ok,
    ).toBe(false);
    expect(
      validateReportInput({
        subject: "physics",
        questionId: "phy-1",
        reason: "other",
        note: "The units are inconsistent.",
      }).ok,
    ).toBe(true);
  });

  it("knows its reason list", () => {
    expect(isReportReason("wrong-answer")).toBe(true);
    expect(isReportReason("delete-this")).toBe(false);
  });
});
