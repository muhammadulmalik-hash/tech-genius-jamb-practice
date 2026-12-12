import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { adminEmails, isAdminEmail, verifyAdminKey } from "./admin";
import { buildFlagAlertEmail, sendFlagAlertEmail } from "./adminAlert";

describe("hidden admin gate", () => {
  it("accepts only the exact secret key (hash compared)", () => {
    const hash = createHash("sha256").update("s3cret-key").digest("hex");
    expect(verifyAdminKey("s3cret-key", hash)).toBe(true);
    expect(verifyAdminKey("admin", hash)).toBe(false);
    expect(verifyAdminKey("", hash)).toBe(false);
  });
  it("admin account gate: owner emails only, env overrides", () => {
    expect(isAdminEmail("Muhammadulmalik@gmail.com")).toBe(true);
    expect(isAdminEmail("student@example.com")).toBe(false);
    expect(isAdminEmail(null)).toBe(false);
    const env = { ADMIN_EMAILS: "boss@example.com, two@example.com" } as unknown as NodeJS.ProcessEnv;
    expect(adminEmails(env)).toEqual(["boss@example.com", "two@example.com"]);
    expect(isAdminEmail("muhammadulmalik@gmail.com", env)).toBe(false);
  });
});

describe("flag email alert", () => {
  const flag = { subject: "physics", batch: 1, questionId: "phy-125", reason: "missing-diagram", note: "No diagram", stemSnapshot: "The diagram shows…", reporterName: "Ada", reporterEmail: "ada@example.com" };
  it("builds a clear alert without the secret address", () => {
    const mail = buildFlagAlertEmail(flag);
    expect(mail.subject).toContain("phy-125");
    expect(mail.text).toContain("missing-diagram");
    expect(mail.text).not.toContain("/control/");
  });
  it("sends to the admin and never throws on failure", async () => {
    const sendMail = vi.fn().mockResolvedValue({});
    await expect(sendFlagAlertEmail(flag, { sendMail } as never)).resolves.toBe(true);
    expect(sendMail.mock.calls[0][0].to).toBe("muhammadulmalik@gmail.com");
    const bad = vi.fn().mockRejectedValue(new Error("smtp down"));
    await expect(sendFlagAlertEmail(flag, { sendMail: bad } as never)).resolves.toBe(false);
  });
});
