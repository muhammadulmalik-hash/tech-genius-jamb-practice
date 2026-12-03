import { describe, expect, it, vi } from "vitest";
import { DELETE } from "./route";

const mocks = vi.hoisted(() => ({
  deleteMany: vi.fn().mockResolvedValue({ count: 3 }),
  getCurrentUser: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: { attempt: { deleteMany: mocks.deleteMany } },
}));

vi.mock("@/lib/auth", () => ({
  getCurrentUser: mocks.getCurrentUser,
}));

describe("DELETE /api/attempts", () => {
  it("deletes only the signed-in student's own sessions", async () => {
    mocks.getCurrentUser.mockResolvedValue({ id: "user-1" });
    const res = await DELETE();
    expect(res.status).toBe(200);
    expect(mocks.deleteMany).toHaveBeenCalledWith({ where: { userId: "user-1" } });
    expect(await res.json()).toEqual({ ok: true, deleted: 3 });
  });

  it("refuses without sign-in", async () => {
    mocks.getCurrentUser.mockResolvedValue(null);
    const res = await DELETE();
    expect(res.status).toBe(401);
    expect(mocks.deleteMany).not.toHaveBeenCalled();
  });
});
