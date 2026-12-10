import { describe, expect, it, vi } from "vitest";
import { isConnectionError, withDbRetry } from "./dbRetry";

/** A fake Prisma error carrying a code, like the real one does. */
function codedError(code: string, message = "database error"): Error {
  return Object.assign(new Error(message), { code });
}

/** The shape of Sentry issue #4: an unknown request error whose
 * message carries the Postgres code and the driver's wording. */
function sentryIssue4Error(): Error {
  return new Error(
    'Error occurred during query execution: error connecting to server: 08P01: server conn crashed? (FATAL)',
  );
}

describe("isConnectionError", () => {
  it.each(["P1001", "P1002", "P1017", "P2037", "08P01"])(
    "treats Prisma/Postgres code %s as a connection error",
    (code) => {
      expect(isConnectionError(codedError(code))).toBe(true);
    },
  );

  it("treats the Sentry issue #4 message as a connection error", () => {
    expect(isConnectionError(sentryIssue4Error())).toBe(true);
  });

  it("treats a dropped-connection message as a connection error", () => {
    expect(isConnectionError(new Error("Connection terminated unexpectedly"))).toBe(true);
    expect(isConnectionError(new Error("Connection timed out"))).toBe(true);
  });

  it("finds a connection error wrapped as a cause", () => {
    const wrapped = Object.assign(new Error("query failed"), {
      cause: codedError("P1017", "Server has closed the connection"),
    });
    expect(isConnectionError(wrapped)).toBe(true);
  });

  it.each(["P2025", "P2002", "P2016"])(
    "does not treat Prisma code %s as a connection error",
    (code) => {
      expect(isConnectionError(codedError(code, "record not found"))).toBe(false);
    },
  );

  it("does not treat plain application errors as connection errors", () => {
    expect(isConnectionError(new Error("unique constraint"))).toBe(false);
    expect(isConnectionError(new Error("That question is not part of this test."))).toBe(false);
    expect(isConnectionError(null)).toBe(false);
    expect(isConnectionError(undefined)).toBe(false);
    expect(isConnectionError("P1017")).toBe(false);
  });
});

describe("withDbRetry", () => {
  it("returns the value when the first call succeeds, calling it once", async () => {
    const operation = vi.fn(async () => "ok");
    await expect(withDbRetry(operation)).resolves.toBe("ok");
    expect(operation).toHaveBeenCalledTimes(1);
  });

  it("retries once after a connection error and returns the retried value", async () => {
    const operation = vi
      .fn()
      .mockRejectedValueOnce(codedError("P1017", "Server has closed the connection"))
      .mockResolvedValueOnce("ok");
    await expect(withDbRetry(operation)).resolves.toBe("ok");
    expect(operation).toHaveBeenCalledTimes(2);
  });

  it("retries after the Sentry issue #4 error shape and returns the value", async () => {
    const operation = vi
      .fn()
      .mockRejectedValueOnce(sentryIssue4Error())
      .mockResolvedValueOnce("ok");
    await expect(withDbRetry(operation)).resolves.toBe("ok");
    expect(operation).toHaveBeenCalledTimes(2);
  });

  it("does not retry a non-connection error, calling it exactly once", async () => {
    const operation = vi.fn(async () => {
      throw codedError("P2025", "record not found");
    });
    await expect(withDbRetry(operation)).rejects.toThrow("record not found");
    expect(operation).toHaveBeenCalledTimes(1);
  });

  it("throws the second error when the retry also fails with a connection error", async () => {
    const operation = vi
      .fn()
      .mockRejectedValueOnce(codedError("P1001", "Can't reach database server"))
      .mockRejectedValueOnce(codedError("P1001", "Can't reach database server"));
    await expect(withDbRetry(operation)).rejects.toThrow("Can't reach database server");
    expect(operation).toHaveBeenCalledTimes(2);
  });
});
