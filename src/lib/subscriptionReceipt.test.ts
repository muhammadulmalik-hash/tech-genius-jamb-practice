import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Transporter } from "nodemailer";
import {
  buildSubscriptionReceipt,
  sendSubscriptionReceiptEmail,
  sendSubscriptionReceiptOnce,
  subscriptionStartsAt,
  type SubscriptionReceiptInput,
  type SubscriptionReceiptStore,
} from "./subscriptionReceipt";

const INPUT: SubscriptionReceiptInput = {
  studentName: "Onoruoiza Abdul",
  studentEmail: "student@example.com",
  amountKobo: 300000,
  reference: "TGJAMB-testref-1",
  startsAt: new Date("2026-12-03T10:00:00Z"),
  endsAt: new Date("2027-01-02T10:00:00Z"),
  date: new Date("2026-12-03T10:00:00Z"),
};

type FakePaymentRow = {
  reference: string;
  receiptSentAt: Date | null;
};

// In-memory stand-in for the database, so the receipt claim can be
// tested without a live database.
function fakeStore() {
  const payments = new Map<string, FakePaymentRow>();
  const db: SubscriptionReceiptStore = {
    payment: {
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const row of payments.values()) {
          if (where.reference !== undefined && row.reference !== where.reference)
            continue;
          if (where.receiptSentAt === null && row.receiptSentAt !== null)
            continue;
          row.receiptSentAt = data.receiptSentAt;
          count++;
        }
        return { count };
      },
    },
  };
  return { db, payments };
}

// A mock transporter that records what it was asked to send.
function mockTransporter() {
  const sendMail = vi.fn().mockResolvedValue({});
  const transporter = { sendMail } as unknown as Transporter;
  return { transporter, sendMail };
}

describe("buildSubscriptionReceipt", () => {
  it("includes the name, plan, period, amount, reference and sign-in link", () => {
    const { subject, text, html } = buildSubscriptionReceipt(INPUT);
    expect(subject).toBe(
      "Your Tech Genius JAMB Practice receipt — subscription confirmed",
    );
    for (const body of [text, html]) {
      expect(body).toContain("Onoruoiza Abdul");
      expect(body).toContain("₦3,000/month");
      expect(body).toContain("3 December 2026");
      expect(body).toContain("2 January 2027");
      expect(body).toContain("₦3,000");
      expect(body).toContain("TGJAMB-testref-1");
      expect(body).toContain("https://tech-genius-jamb-practice.vercel.app");
    }
  });

  it("has no code and no test-code wording — access is account-based", () => {
    const { text, html } = buildSubscriptionReceipt(INPUT);
    for (const body of [text, html]) {
      expect(body).not.toMatch(/test code/i);
      expect(body).not.toMatch(/your code/i);
      expect(body).toContain("Sign in");
    }
  });

  it("greets without a name when the student left it blank", () => {
    const { text } = buildSubscriptionReceipt({ ...INPUT, studentName: "   " });
    expect(text).toContain("Hello,");
    expect(text).not.toContain("Hello  ,");
  });
});

describe("subscriptionStartsAt", () => {
  it("is the endsAt minus 30 days", () => {
    const endsAt = new Date("2027-01-02T10:00:00Z");
    expect(subscriptionStartsAt(endsAt)).toEqual(
      new Date("2026-12-03T10:00:00Z"),
    );
  });
});

describe("sendSubscriptionReceiptEmail", () => {
  const savedUser = process.env.GMAIL_USER;
  const savedPass = process.env.GMAIL_APP_PASSWORD;

  beforeEach(() => {
    delete process.env.GMAIL_USER;
    delete process.env.GMAIL_APP_PASSWORD;
  });

  afterEach(() => {
    if (savedUser !== undefined) process.env.GMAIL_USER = savedUser;
    else delete process.env.GMAIL_USER;
    if (savedPass !== undefined) process.env.GMAIL_APP_PASSWORD = savedPass;
    else delete process.env.GMAIL_APP_PASSWORD;
  });

  it("returns not-configured without throwing when Gmail is not set up", async () => {
    const result = await sendSubscriptionReceiptEmail(INPUT);
    expect(result).toEqual({ sent: false, reason: "not-configured" });
  });

  it("sends to the student with the right subject through an injected transporter", async () => {
    const { transporter, sendMail } = mockTransporter();
    const result = await sendSubscriptionReceiptEmail(INPUT, transporter);
    expect(result).toEqual({ sent: true });
    expect(sendMail).toHaveBeenCalledTimes(1);
    const mail = sendMail.mock.calls[0][0];
    expect(mail.to).toBe("student@example.com");
    expect(mail.subject).toBe(
      "Your Tech Genius JAMB Practice receipt — subscription confirmed",
    );
    expect(mail.from).toContain("techgenius872@gmail.com");
    expect(mail.text).toContain("3 December 2026");
    expect(mail.text).toContain("2 January 2027");
    expect(mail.html).toContain("₦3,000/month");
  });
});

describe("sendSubscriptionReceiptOnce", () => {
  it("sends once and does not send again for the same payment", async () => {
    const { db, payments } = fakeStore();
    payments.set("TGJAMB-testref-1", {
      reference: "TGJAMB-testref-1",
      receiptSentAt: null,
    });
    const { transporter, sendMail } = mockTransporter();
    const details = { ...INPUT, reference: "TGJAMB-testref-1" };

    const first = await sendSubscriptionReceiptOnce(db, details, transporter);
    expect(first).toEqual({ sent: true });
    expect(sendMail).toHaveBeenCalledTimes(1);
    expect(payments.get("TGJAMB-testref-1")?.receiptSentAt).toBeInstanceOf(Date);

    const second = await sendSubscriptionReceiptOnce(db, details, transporter);
    expect(second).toEqual({ sent: false, reason: "already-sent" });
    expect(sendMail).toHaveBeenCalledTimes(1);
  });

  it("releases the claim when sending fails, so a retry can send", async () => {
    const { db, payments } = fakeStore();
    payments.set("TGJAMB-testref-1", {
      reference: "TGJAMB-testref-1",
      receiptSentAt: null,
    });
    const failing = {
      sendMail: vi.fn().mockRejectedValue(new Error("SMTP down")),
    } as unknown as Transporter;
    const details = { ...INPUT, reference: "TGJAMB-testref-1" };

    const failed = await sendSubscriptionReceiptOnce(db, details, failing);
    expect(failed).toEqual({ sent: false, reason: "send-failed" });
    // The claim was released — the row is unclaimed again.
    expect(payments.get("TGJAMB-testref-1")?.receiptSentAt).toBeNull();

    const { transporter, sendMail } = mockTransporter();
    const retried = await sendSubscriptionReceiptOnce(db, details, transporter);
    expect(retried).toEqual({ sent: true });
    expect(sendMail).toHaveBeenCalledTimes(1);
  });

  it("returns not-configured and releases the claim when Gmail is not set up", async () => {
    delete process.env.GMAIL_USER;
    delete process.env.GMAIL_APP_PASSWORD;
    const { db, payments } = fakeStore();
    payments.set("TGJAMB-testref-1", {
      reference: "TGJAMB-testref-1",
      receiptSentAt: null,
    });
    const result = await sendSubscriptionReceiptOnce(db, {
      ...INPUT,
      reference: "TGJAMB-testref-1",
    });
    expect(result).toEqual({ sent: false, reason: "not-configured" });
    expect(payments.get("TGJAMB-testref-1")?.receiptSentAt).toBeNull();
  });
});
