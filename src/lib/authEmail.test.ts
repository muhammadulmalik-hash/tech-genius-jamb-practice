import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildPasswordResetEmail,
  buildSigninCodeEmail,
  buildVerificationEmail,
  sendPasswordResetEmail,
  sendSigninCodeEmail,
  sendVerificationCodeEmail,
} from "./authEmail";

const mailMocks = vi.hoisted(() => ({
  sendMail: vi.fn(),
  createTransport: vi.fn(),
}));

vi.mock("nodemailer", () => ({
  default: { createTransport: mailMocks.createTransport },
}));

/** A fake key: it proves the transport reads the value from the
 * environment — no real key is written anywhere in code or tests. */
const FAKE_RESEND_KEY = "re_test_fake_key_12345";

beforeEach(() => {
  mailMocks.sendMail.mockReset();
  mailMocks.sendMail.mockResolvedValue({});
  mailMocks.createTransport.mockReset();
  mailMocks.createTransport.mockImplementation(() => ({ sendMail: mailMocks.sendMail }));
});

const fakeTransporter = () => ({ sendMail: vi.fn().mockResolvedValue({}) });

describe("account emails", () => {
  it("the verification email carries the code and the expiry", () => {
    const { subject, text, html } = buildVerificationEmail("482916", 20);
    expect(subject).toContain("verification code");
    expect(text).toContain("482916");
    expect(text).toContain("20 minutes");
    expect(html).toContain("482916");
  });

  it("the sign-in code email is worded for signing in, not creating an account", () => {
    const { subject, text, html } = buildSigninCodeEmail("482916", 20);
    expect(subject).toContain("sign-in code");
    expect(text).toContain("482916");
    expect(text).toContain("20 minutes");
    expect(text).toContain("finish signing in");
    expect(text).not.toContain("creating your account");
    expect(html).toContain("482916");
    expect(html).toContain("finish signing in");
    expect(html).not.toContain("creating your account");
  });

  it("the sign-up verification email still says finish creating your account", () => {
    const { text, html } = buildVerificationEmail("482916", 20);
    expect(text).toContain("finish creating your account");
    expect(html).toContain("finish creating your account");
  });

  it("sends the sign-in code through an injected transporter", async () => {
    const mailer = fakeTransporter();
    const result = await sendSigninCodeEmail("aisha@example.com", "482916", 20, mailer as never);
    expect(result).toEqual({ sent: true });
    expect(mailer.sendMail).toHaveBeenCalledOnce();
    const args = mailer.sendMail.mock.calls[0][0] as { to: string; text: string };
    expect(args.to).toBe("aisha@example.com");
    expect(args.text).toContain("482916");
    expect(args.text).toContain("finish signing in");
    expect(args.text).not.toContain("creating your account");
  });

  it("the reset email carries the link and the expiry", () => {
    const url = "https://techgeniusjambpractice.com/reset-password?token=abc123";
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
    const url = "https://techgeniusjambpractice.com/reset-password?token=abc123";
    const result = await sendPasswordResetEmail("aisha@example.com", url, 60, mailer as never);
    expect(result).toEqual({ sent: true });
    const args = mailer.sendMail.mock.calls[0][0] as { to: string; text: string };
    expect(args.to).toBe("aisha@example.com");
    expect(args.text).toContain(url);
  });

  it("reports not-configured when no mail setup is present", async () => {
    const savedKey = process.env.RESEND_API_KEY;
    const savedUser = process.env.GMAIL_USER;
    const savedPass = process.env.GMAIL_APP_PASSWORD;
    delete process.env.RESEND_API_KEY;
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
      if (savedKey !== undefined) process.env.RESEND_API_KEY = savedKey;
      if (savedUser !== undefined) process.env.GMAIL_USER = savedUser;
      if (savedPass !== undefined) process.env.GMAIL_APP_PASSWORD = savedPass;
    }
  });

  it("sends the verification code through Resend from the brand domain", async () => {
    const savedKey = process.env.RESEND_API_KEY;
    process.env.RESEND_API_KEY = FAKE_RESEND_KEY;
    try {
      const result = await sendVerificationCodeEmail("aisha@example.com", "482916", 20);
      expect(result).toEqual({ sent: true });
      expect(mailMocks.createTransport).toHaveBeenCalledOnce();
      const config = mailMocks.createTransport.mock.calls[0][0] as Record<string, unknown>;
      expect(config.host).toBe("smtp.resend.com");
      expect(config.auth).toEqual({ user: "resend", pass: FAKE_RESEND_KEY });
      expect(mailMocks.sendMail).toHaveBeenCalledOnce();
      const mail = mailMocks.sendMail.mock.calls[0][0] as Record<string, unknown>;
      expect(mail.from).toBe(
        "Tech Genius JAMB Practice <no-reply@techgeniusjambpractice.com>",
      );
      expect(mail.to).toBe("aisha@example.com");
    } finally {
      if (savedKey !== undefined) process.env.RESEND_API_KEY = savedKey;
      else delete process.env.RESEND_API_KEY;
    }
  });

  it("sends the reset link through Resend from the brand domain", async () => {
    const savedKey = process.env.RESEND_API_KEY;
    process.env.RESEND_API_KEY = FAKE_RESEND_KEY;
    try {
      const url = "https://techgeniusjambpractice.com/reset-password?token=abc123";
      const result = await sendPasswordResetEmail("aisha@example.com", url, 60);
      expect(result).toEqual({ sent: true });
      const config = mailMocks.createTransport.mock.calls[0][0] as Record<string, unknown>;
      expect(config.host).toBe("smtp.resend.com");
      const mail = mailMocks.sendMail.mock.calls[0][0] as Record<string, unknown>;
      expect(mail.from).toBe(
        "Tech Genius JAMB Practice <no-reply@techgeniusjambpractice.com>",
      );
      expect(mail.text).toContain(url);
    } finally {
      if (savedKey !== undefined) process.env.RESEND_API_KEY = savedKey;
      else delete process.env.RESEND_API_KEY;
    }
  });

  it("falls back to Gmail from the Gmail address when no Resend key is set", async () => {
    const savedKey = process.env.RESEND_API_KEY;
    const savedUser = process.env.GMAIL_USER;
    const savedPass = process.env.GMAIL_APP_PASSWORD;
    delete process.env.RESEND_API_KEY;
    process.env.GMAIL_USER = "techgenius872@gmail.com";
    process.env.GMAIL_APP_PASSWORD = "gmail-app-password";
    try {
      const result = await sendVerificationCodeEmail("aisha@example.com", "482916", 20);
      expect(result).toEqual({ sent: true });
      const config = mailMocks.createTransport.mock.calls[0][0] as Record<string, unknown>;
      expect(config.host).toBe("smtp.gmail.com");
      expect(config.auth).toEqual({
        user: "techgenius872@gmail.com",
        pass: "gmail-app-password",
      });
      const mail = mailMocks.sendMail.mock.calls[0][0] as Record<string, unknown>;
      expect(mail.from).toBe("Tech Genius JAMB Practice <techgenius872@gmail.com>");
    } finally {
      if (savedKey !== undefined) process.env.RESEND_API_KEY = savedKey;
      else delete process.env.RESEND_API_KEY;
      if (savedUser !== undefined) process.env.GMAIL_USER = savedUser;
      else delete process.env.GMAIL_USER;
      if (savedPass !== undefined) process.env.GMAIL_APP_PASSWORD = savedPass;
      else delete process.env.GMAIL_APP_PASSWORD;
    }
  });
});
