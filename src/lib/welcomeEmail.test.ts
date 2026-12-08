import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Transporter } from "nodemailer";
import {
  buildWelcomeEmail,
  sendWelcomeEmail,
  sendWelcomeEmailOnce,
  type WelcomeEmailDetails,
  type WelcomeEmailStore,
} from "./welcomeEmail";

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

const INPUT: WelcomeEmailDetails = {
  userId: "user-1",
  studentName: "Onoruoiza Abdul",
  studentEmail: "student@example.com",
};

type FakeUserRow = {
  id: string;
  welcomeSentAt: Date | null;
};

// In-memory stand-in for the database, so the welcome claim can
// be tested without a live database.
function fakeStore() {
  const users = new Map<string, FakeUserRow>();
  const db: WelcomeEmailStore = {
    user: {
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const row of users.values()) {
          if (where.id !== undefined && row.id !== where.id) continue;
          if (where.welcomeSentAt === null && row.welcomeSentAt !== null) continue;
          row.welcomeSentAt = data.welcomeSentAt;
          count++;
        }
        return { count };
      },
    },
  };
  return { db, users };
}

// A mock transporter that records what it was asked to send.
function mockTransporter() {
  const sendMail = vi.fn().mockResolvedValue({});
  const transporter = { sendMail } as unknown as Transporter;
  return { transporter, sendMail };
}

describe("buildWelcomeEmail", () => {
  it("welcomes the student by first name with the features and the site link", () => {
    const { subject, text, html } = buildWelcomeEmail(INPUT);
    expect(subject).toBe("Welcome to Tech Genius JAMB Practice");
    for (const body of [text, html]) {
      expect(body).toContain("Hello Onoruoiza,");
      expect(body).toContain("180 questions");
      expect(body).toContain("2 hours");
      expect(body).toContain("scored out of 400");
      expect(body).toContain("26 subjects");
      expect(body).toContain("instantly");
      expect(body).toContain("https://techgeniusjambpractice.com");
      expect(body).toContain("techgenius872@gmail.com");
    }
  });

  it("never states a price or a cost — features only", () => {
    const { text, html } = buildWelcomeEmail(INPUT);
    for (const body of [text, html]) {
      expect(body).not.toContain("₦");
      expect(body).not.toContain("3,000");
      expect(body).not.toMatch(/price/i);
      expect(body).not.toMatch(/cost/i);
      expect(body).not.toMatch(/pay/i);
      expect(body).not.toMatch(/subscription/i);
      expect(body).not.toMatch(/naira/i);
    }
  });

  it("greets plainly when no name is given", () => {
    const { text } = buildWelcomeEmail({ studentName: "  ", studentEmail: "a@b.com" });
    expect(text.startsWith("Hello,\n")).toBe(true);
  });
});

describe("sendWelcomeEmail", () => {
  it("sends from Tech Genius to the student's email", async () => {
    const { transporter, sendMail } = mockTransporter();
    const result = await sendWelcomeEmail(INPUT, transporter);
    expect(result).toEqual({ sent: true });
    expect(sendMail).toHaveBeenCalledTimes(1);
    const mail = sendMail.mock.calls[0][0] as Record<string, unknown>;
    expect(mail.from).toBe("Tech Genius JAMB Practice <techgenius872@gmail.com>");
    expect(mail.to).toBe("student@example.com");
    expect(mail.subject).toBe("Welcome to Tech Genius JAMB Practice");
  });

  it("skips sending when the mail setup is missing", async () => {
    const savedKey = process.env.RESEND_API_KEY;
    const savedUser = process.env.GMAIL_USER;
    const savedPass = process.env.GMAIL_APP_PASSWORD;
    delete process.env.RESEND_API_KEY;
    delete process.env.GMAIL_USER;
    delete process.env.GMAIL_APP_PASSWORD;
    try {
      const result = await sendWelcomeEmail(INPUT);
      expect(result).toEqual({ sent: false, reason: "not-configured" });
    } finally {
      if (savedKey !== undefined) process.env.RESEND_API_KEY = savedKey;
      if (savedUser !== undefined) process.env.GMAIL_USER = savedUser;
      if (savedPass !== undefined) process.env.GMAIL_APP_PASSWORD = savedPass;
    }
  });

  it("sends the welcome through Resend from the brand domain", async () => {
    const savedKey = process.env.RESEND_API_KEY;
    process.env.RESEND_API_KEY = FAKE_RESEND_KEY;
    try {
      const result = await sendWelcomeEmail(INPUT);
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
      expect(mail.to).toBe("student@example.com");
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
      const result = await sendWelcomeEmail(INPUT);
      expect(result).toEqual({ sent: true });
      const config = mailMocks.createTransport.mock.calls[0][0] as Record<string, unknown>;
      expect(config.host).toBe("smtp.gmail.com");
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

describe("sendWelcomeEmailOnce", () => {
  it("sends once and refuses the second attempt", async () => {
    const { db, users } = fakeStore();
    users.set("user-1", { id: "user-1", welcomeSentAt: null });
    const { transporter, sendMail } = mockTransporter();

    const first = await sendWelcomeEmailOnce(db, INPUT, transporter);
    expect(first).toEqual({ sent: true });
    expect(sendMail).toHaveBeenCalledTimes(1);

    const second = await sendWelcomeEmailOnce(db, INPUT, transporter);
    expect(second).toEqual({ sent: false, reason: "already-sent" });
    expect(sendMail).toHaveBeenCalledTimes(1);
  });

  it("never sends when the welcome was already claimed", async () => {
    const { db, users } = fakeStore();
    users.set("user-1", { id: "user-1", welcomeSentAt: new Date() });
    const { transporter, sendMail } = mockTransporter();

    const result = await sendWelcomeEmailOnce(db, INPUT, transporter);
    expect(result).toEqual({ sent: false, reason: "already-sent" });
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("releases the claim when the send fails, so a later attempt retries", async () => {
    const { db, users } = fakeStore();
    users.set("user-1", { id: "user-1", welcomeSentAt: null });
    const failing = {
      sendMail: vi.fn().mockRejectedValue(new Error("smtp down")),
    } as unknown as Transporter;

    const failed = await sendWelcomeEmailOnce(db, INPUT, failing);
    expect(failed).toEqual({ sent: false, reason: "send-failed" });
    expect(users.get("user-1")?.welcomeSentAt).toBeNull();

    const { transporter, sendMail } = mockTransporter();
    const retried = await sendWelcomeEmailOnce(db, INPUT, transporter);
    expect(retried).toEqual({ sent: true });
    expect(sendMail).toHaveBeenCalledTimes(1);
  });

  it("never throws — a database failure returns send-failed", async () => {
    const broken = {
      user: {
        updateMany: async () => {
          throw new Error("db down");
        },
      },
    } as unknown as WelcomeEmailStore;
    const { transporter } = mockTransporter();
    const result = await sendWelcomeEmailOnce(broken, INPUT, transporter);
    expect(result).toEqual({ sent: false, reason: "send-failed" });
  });
});
