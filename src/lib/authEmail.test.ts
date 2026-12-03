import { describe, expect, it, vi } from "vitest";
import {
  buildPasswordResetEmail,
  buildVerificationEmail,
  sendPasswordResetEmail,
  sendVerificationCodeEmail,
} from "./authEmail";

const fakeTransporter = () => ({ sendMail: vi.fn().mockResolvedValue({}) });

describe("account emails", () => {
  it("the verification email carries the code and the expiry", () => {
    const { subject, text, html } = buildVerificationEmail("482916", 20);
    expect(subject).toContain("verification code");
    expect(text).toContain("482916");
    expect(text).toContain("20 minutes");
    expect(html).toContain("482916");
  });

  it("the reset email carries the link and the expiry", () => {
    const url = "https://tech-genius-jamb-practice.vercel.app/reset-password?token=abc123";
    const { subject, text, html } = buildPasswordResetEmail(url, 60);
    expect(subject).toContain("Reset your");
    expect(text).toContain(url);
    expect(text).toContain("60 minutes");
    expect(html).toContain(url);
  });

  it("sends the verification code through an injected transporter", async () => {
    const mailer = fakeTransporter();
    const result = await sendVerificationCodeEmail(
      "aisha@example.com",
      "482916",
      20,
      mailer as never,
    );
    expect(result).toEqual({ sent: true });
    expect(mailer.sendMail).toHaveBeenCalledOnce();
    const args = mailer.sendMail.mock.calls[0][0] as { to: string; text: string };
    expect(args.to).toBe("aisha@example.com");
    expect(args.text).toContain("482916");
  });

  it("sends the reset link through an injected transporter", async () => {
    const mailer = fakeTransporter();
    const url = "https://tech-genius-jamb-practice.vercel.app/reset-password?token=abc123";
    const result = await sendPasswordResetEmail("aisha@example.com", url, 60, mailer as never);
    expect(result).toEqual({ sent: true });
    const args = mailer.sendMail.mock.calls[0][0] as { to: string; text: string };
    expect(args.to).toBe("aisha@example.com");
    expect(args.text).toContain(url);
  });

  it("reports not-configured when the Gmail credentials are missing", async () => {
    const savedUser = process.env.GMAIL_USER;
    const savedPass = process.env.GMAIL_APP_PASSWORD;
    delete process.env.GMAIL_USER;
    delete process.env.GMAIL_APP_PASSWORD;
    try {
      expect(await sendVerificationCodeEmail("aisha@example.com", "482916", 20)).toEqual({
        sent: false,
        reason: "not-configured",
      });
      expect(
        await sendPasswordResetEmail("aisha@example.com", "https://example.com/reset", 60),
      ).toEqual({ sent: false, reason: "not-configured" });
    } finally {
      if (savedUser !== undefined) process.env.GMAIL_USER = savedUser;
      if (savedPass !== undefined) process.env.GMAIL_APP_PASSWORD = savedPass;
    }
  });
});
