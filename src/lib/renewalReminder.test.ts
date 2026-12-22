import { describe, expect, it, vi } from "vitest";
import type { Transporter } from "nodemailer";
import {
  buildRenewalEmail,
  isAuthorizedCronRequest,
  isExcludedFromRenewal,
  renewalStageFor,
  runRenewalReminders,
  RENEWAL_URL,
  type RenewalCandidate,
  type RenewalReminderStore,
} from "./renewalReminder";

const NOW = new Date("2026-12-22T08:00:00.000Z"); // 09:00 WAT
const DAY = 24 * 60 * 60 * 1000;
const inDays = (days: number) => new Date(NOW.getTime() + days * DAY);

function candidate(
  overrides: Partial<RenewalCandidate> = {},
): RenewalCandidate {
  return {
    id: "sub-1",
    userId: "user-1",
    endsAt: inDays(2),
    user: { name: "Ade Temi", email: "ade@student.ng" },
    ...overrides,
  };
}

type ReminderRow = {
  id: string;
  userId: string;
  subscriptionId: string;
  endsAt: Date;
  stage: string;
  claimedAt: Date;
  sentAt: Date | null;
};

/** In-memory store honouring the unique (userId, endsAt, stage). */
function fakeStore(subscriptions: RenewalCandidate[]) {
  const reminders: ReminderRow[] = [];
  let seq = 0;
  const db: RenewalReminderStore = {
    subscription: {
      findMany: async ({ where }) =>
        subscriptions.filter(
          (s) =>
            s.endsAt > where.endsAt.gt &&
            (where.endsAt.lte === undefined || s.endsAt <= where.endsAt.lte) &&
            (where.userId === undefined || where.userId.in.includes(s.userId)),
        ),
    },
    subscriptionRenewalReminder: {
      create: async ({ data }) => {
        const clash = reminders.some(
          (r) =>
            r.userId === data.userId &&
            r.endsAt.getTime() === data.endsAt.getTime() &&
            r.stage === data.stage,
        );
        if (clash) {
          throw Object.assign(new Error("Unique constraint failed"), {
            code: "P2002",
          });
        }
        const row: ReminderRow = {
          id: `rem-${++seq}`,
          ...data,
          sentAt: null,
        };
        reminders.push(row);
        return row;
      },
      findFirst: async ({ where }) =>
        reminders.find(
          (r) =>
            r.userId === where.userId &&
            r.endsAt.getTime() === where.endsAt.getTime() &&
            r.stage === where.stage,
        ) ?? null,
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const row of reminders) {
          if (row.id !== where.id || row.sentAt !== null) continue;
          if (!(row.claimedAt < where.claimedAt.lt)) continue;
          row.claimedAt = data.claimedAt;
          count++;
        }
        return { count };
      },
      update: async ({ where, data }) => {
        const row = reminders.find((r) => r.id === where.id)!;
        row.sentAt = data.sentAt;
        return row;
      },
      delete: async ({ where }) => {
        const index = reminders.findIndex((r) => r.id === where.id);
        return reminders.splice(index, 1)[0];
      },
    },
  };
  return { db, reminders };
}

function mockTransporter() {
  const sendMail = vi.fn().mockResolvedValue({});
  return { transporter: { sendMail } as unknown as Transporter, sendMail };
}

describe("renewalStageFor", () => {
  it("selects two-days between 24 and 48 hours out", () => {
    expect(renewalStageFor(inDays(2), NOW)).toBe("two-days");
    expect(renewalStageFor(inDays(1.5), NOW)).toBe("two-days");
    expect(renewalStageFor(inDays(2.1), NOW)).toBeNull();
  });

  it("selects expiry within a day, with a two-day catch-up", () => {
    expect(renewalStageFor(inDays(1), NOW)).toBe("expiry");
    expect(renewalStageFor(inDays(0.1), NOW)).toBe("expiry");
    expect(renewalStageFor(inDays(-1), NOW)).toBe("expiry");
    expect(renewalStageFor(inDays(-2), NOW)).toBeNull();
    expect(renewalStageFor(inDays(-30), NOW)).toBeNull();
  });
});

describe("buildRenewalEmail", () => {
  it("states stacking, the expiry date and the UTM subscribe link, with no prices", () => {
    const { subject, text, html } = buildRenewalEmail({
      studentName: "Ade Temi",
      stage: "two-days",
      endsAt: inDays(2),
      now: NOW,
    });
    expect(subject).toContain("24 December 2026");
    for (const body of [text, html]) {
      expect(body).toContain("Hello Ade,");
      expect(body).toContain("added on top of the days you still have left");
      expect(body).not.toMatch(/₦|NGN|naira/i);
    }
    expect(text).toContain(RENEWAL_URL);
    // HTML escapes & in the href; the UTM parameters survive.
    expect(html).toContain("utm_source=email&amp;utm_medium=renewal-reminder");
    expect(RENEWAL_URL).toContain("utm_source=email");
    expect(RENEWAL_URL).toContain("utm_medium=renewal-reminder");
  });

  it("uses ended wording after expiry", () => {
    const { subject, text } = buildRenewalEmail({
      studentName: "Ade Temi",
      stage: "expiry",
      endsAt: inDays(-1),
      now: NOW,
    });
    expect(subject).toContain("has ended");
    expect(text).toContain("starts again straight away");
  });
});

describe("isExcludedFromRenewal", () => {
  it("excludes owner/admin and example test addresses", () => {
    expect(isExcludedFromRenewal("owner@techgenius.ng", ["Owner@TechGenius.ng"])).toBe(true);
    expect(isExcludedFromRenewal("load1@example.com")).toBe(true);
    expect(isExcludedFromRenewal("ade@student.ng", ["owner@techgenius.ng"])).toBe(false);
  });
});

describe("runRenewalReminders", () => {
  it("sends once per stage and never duplicates on re-run", async () => {
    const { db, reminders } = fakeStore([candidate()]);
    const { transporter, sendMail } = mockTransporter();

    const first = await runRenewalReminders(db, { now: NOW, transporter });
    expect(first.sent).toBe(1);
    expect(sendMail).toHaveBeenCalledTimes(1);
    expect(sendMail.mock.calls[0][0].to).toBe("ade@student.ng");
    expect(reminders[0].sentAt).not.toBeNull();

    const second = await runRenewalReminders(db, { now: NOW, transporter });
    expect(second.sent).toBe(0);
    expect(second.skippedAlreadySent).toBe(1);
    expect(sendMail).toHaveBeenCalledTimes(1);
  });

  it("sends the expiry stage separately from the two-days stage", async () => {
    const { db } = fakeStore([candidate()]);
    const { transporter, sendMail } = mockTransporter();
    await runRenewalReminders(db, { now: NOW, transporter });
    const expiryRun = await runRenewalReminders(db, {
      now: inDays(1.5),
      transporter,
    });
    expect(expiryRun.sent).toBe(1);
    expect(sendMail).toHaveBeenCalledTimes(2);
  });

  it("does not remind a student who already renewed (stacked later period)", async () => {
    const renewed = candidate({
      id: "sub-2",
      endsAt: inDays(9),
    });
    const { db } = fakeStore([candidate(), renewed]);
    const { transporter, sendMail } = mockTransporter();
    const result = await runRenewalReminders(db, { now: NOW, transporter });
    expect(result.sent).toBe(0);
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("excludes admin and example.com accounts", async () => {
    const { db } = fakeStore([
      candidate({ user: { name: "Owner", email: "owner@techgenius.ng" } }),
      candidate({
        id: "sub-2",
        userId: "user-2",
        user: { name: "Load", email: "load1@example.com" },
      }),
    ]);
    const { transporter, sendMail } = mockTransporter();
    const result = await runRenewalReminders(db, {
      now: NOW,
      transporter,
      excludedEmails: ["owner@techgenius.ng"],
    });
    expect(result.skippedExcluded).toBe(2);
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("releases the claim on send failure so the next run retries", async () => {
    const { db, reminders } = fakeStore([candidate()]);
    const failing = {
      sendMail: vi.fn().mockRejectedValue(new Error("SMTP down")),
    } as unknown as Transporter;
    const failed = await runRenewalReminders(db, { now: NOW, transporter: failing });
    expect(failed.failed).toBe(1);
    expect(reminders).toHaveLength(0);

    const { transporter, sendMail } = mockTransporter();
    const retried = await runRenewalReminders(db, { now: NOW, transporter });
    expect(retried.sent).toBe(1);
    expect(sendMail).toHaveBeenCalledTimes(1);
  });

  it("skips a fresh in-progress claim and reclaims a stale one", async () => {
    const { db, reminders } = fakeStore([candidate()]);
    const { transporter, sendMail } = mockTransporter();
    reminders.push({
      id: "rem-existing",
      userId: "user-1",
      subscriptionId: "sub-1",
      endsAt: inDays(2),
      stage: "two-days",
      claimedAt: NOW,
      sentAt: null,
    });
    const fresh = await runRenewalReminders(db, { now: NOW, transporter });
    expect(fresh.skippedInProgress).toBe(1);
    expect(sendMail).not.toHaveBeenCalled();

    reminders[0].claimedAt = new Date(NOW.getTime() - 31 * 60 * 1000);
    const stale = await runRenewalReminders(db, { now: NOW, transporter });
    expect(stale.sent).toBe(1);
    expect(sendMail).toHaveBeenCalledTimes(1);
  });

  it("ignores subscriptions outside the windows", async () => {
    const { db } = fakeStore([
      candidate({ endsAt: inDays(30) }),
      candidate({ id: "sub-2", userId: "user-2", endsAt: inDays(-30) }),
    ]);
    const { transporter, sendMail } = mockTransporter();
    const result = await runRenewalReminders(db, { now: NOW, transporter });
    expect(result.checked).toBe(0);
    expect(sendMail).not.toHaveBeenCalled();
  });
});

describe("isAuthorizedCronRequest", () => {
  const headers = (map: Record<string, string>) => ({
    get: (name: string) => map[name.toLowerCase()] ?? null,
  });

  it("rejects plain unauthenticated calls", () => {
    expect(isAuthorizedCronRequest(headers({}), { NODE_ENV: "test" })).toBe(false);
  });

  it("accepts Vercel Cron's schedule header when no secret is set", () => {
    expect(
      isAuthorizedCronRequest(headers({ "x-vercel-cron-schedule": "0 8 * * *" }), { NODE_ENV: "test" }),
    ).toBe(true);
  });

  it("requires the Bearer secret once CRON_SECRET is set", () => {
    const env = { NODE_ENV: "test" as const, CRON_SECRET: "s3cret" } as NodeJS.ProcessEnv;
    expect(
      isAuthorizedCronRequest(headers({ "x-vercel-cron-schedule": "0 8 * * *" }), env),
    ).toBe(false);
    expect(
      isAuthorizedCronRequest(headers({ authorization: "Bearer s3cret" }), env),
    ).toBe(true);
    expect(
      isAuthorizedCronRequest(headers({ authorization: "Bearer wrong" }), env),
    ).toBe(false);
  });
});
