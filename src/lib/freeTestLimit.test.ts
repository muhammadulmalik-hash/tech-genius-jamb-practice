import { beforeEach, describe, expect, it, vi } from "vitest";
import { countFreeTestStarts, FREE_TEST_LIMIT, freeTestLimitReached } from "./freeTestLimit";

const mocks = vi.hoisted(() => ({
  count: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    examSession: {
      count: mocks.count,
    },
  },
}));

beforeEach(() => {
  mocks.count.mockClear();
  mocks.count.mockResolvedValue(0);
});

describe("FREE_TEST_LIMIT", () => {
  it("is 5 free test starts", () => {
    expect(FREE_TEST_LIMIT).toBe(5);
  });
});

describe("countFreeTestStarts", () => {
  it("counts only the student's free starts", async () => {
    mocks.count.mockResolvedValue(3);
    expect(await countFreeTestStarts("user-1")).toBe(3);
    expect(mocks.count).toHaveBeenCalledWith({
      where: { userId: "user-1", freeStart: true },
    });
  });

  it("counts 0 when the student has started nothing", async () => {
    expect(await countFreeTestStarts("user-1")).toBe(0);
  });
});

describe("freeTestLimitReached", () => {
  it("a subscriber is never limited, however many tests they started", async () => {
    mocks.count.mockResolvedValue(99);
    expect(await freeTestLimitReached("user-1", true)).toBe(false);
    expect(mocks.count).not.toHaveBeenCalled();
  });

  it("an unpaid account with no starts yet may start", async () => {
    expect(await freeTestLimitReached("user-1", false)).toBe(false);
  });

  it("an unpaid account under the limit may start another test", async () => {
    mocks.count.mockResolvedValue(4);
    expect(await freeTestLimitReached("user-1", false)).toBe(false);
  });

  it("an unpaid account at exactly 5 is refused the 6th start", async () => {
    mocks.count.mockResolvedValue(5);
    expect(await freeTestLimitReached("user-1", false)).toBe(true);
  });

  it("an unpaid account over the limit stays refused", async () => {
    mocks.count.mockResolvedValue(7);
    expect(await freeTestLimitReached("user-1", false)).toBe(true);
  });
});
