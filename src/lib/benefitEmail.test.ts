import { describe, expect, it, vi } from "vitest";
import type { Transporter } from "nodemailer";
import {
  BENEFIT_BATCH_CAP,
  BENEFIT_TEMPLATES,
  benefitCohort,
  isBenefitCohortDay,
  lagosEpochDay,
  benefitSubscribeUrl,
  buildBenefitEmail,
  buildBenefitUnsubscribeUrl,
  isBenefitDue,
  isExcludedFromBenefit,
  isResendContactUnsubscribed,
  nextBenefitTemplateIndex,
  recordBenefitOptOut,
  runBenefitEmails,
  signBenefitOptOutToken,
  verifyBenefitOptOutToken,
  type BenefitCandidate,
  type BenefitEmailStore,
  type BenefitStateRow,
} from "./benefitEmail";

const NOW = new Date("2026-12-23T08:00:00.000Z"); // 09:00 WAT
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const ENV = { BENEFIT_EMAIL_SECRET: "test-secret-for-benefit-emails" };

type FakeUser = BenefitCandidate & {
  emailVerified: boolean;
  role: string;
  subscriptions: Array<{ endsAt: Date }>;
};

function user(overrides: Partial<FakeUser> = {}): FakeUser {
  return {
    id: "user-1",
    name: "Ade Temi",
    email: "ade@student.ng",
    createdAt: new Date(NOW.getTime() - 30 * DAY),
    benefitEmailState: null,
    emailVerified: true,
    role: "student",
    subscriptions: [],
    ...overrides,
  };
}

function state(overrides: Partial<BenefitStateRow> = {}): BenefitStateRow {
  return {
    userId: "user-1",
    lastSentAt: null,
    lastTemplateIndex: null,
    claimedAt: null,
    claimedTemplateIndex: null,
    optedOutAt: null,
    ...overrides,
  };
}

/** In-memory store honouring the unique userId and claim conditions. */
function fakeStore(users: FakeUser[]) {
  const states = new Map<string, BenefitStateRow>();
  for (const u of users) {
    if (u.benefitEmailState) states.set(u.id, { ...u.benefitEmailState });
  }

  const matchesClaimWhere = (
    row: BenefitStateRow,
    where: Record<string, unknown>,
  ): boolean => {
    if (where.userId !== undefined && row.userId !== where.userId) return false;
    if (where.optedOutAt === null && row.optedOutAt !== null) return false;
    if (where.claimedAt instanceof Date) {
      if (row.claimedAt?.getTime() !== where.claimedAt.getTime()) return false;
    }
    const or = where.OR as Array<Record<string, unknown>> | undefined;
    if (or) {
      const ok = or.some((clause) => {
        if (clause.lastSentAt === null) return row.lastSentAt === null;
        const lte = (clause.lastSentAt as { lte?: Date })?.lte;
        return Boolean(
          lte && row.lastSentAt && row.lastSentAt.getTime() <= lte.getTime(),
        );
      });
      if (!ok) return false;
    }
    const and = where.AND as Array<{ OR: Array<Record<string, unknown>> }> | undefined;
    if (and) {
      for (const group of and) {
        const ok = group.OR.some((clause) => {
          if (clause.claimedAt === null) return row.claimedAt === null;
          const lt = (clause.claimedAt as { lt?: Date })?.lt;
          return Boolean(
            lt && row.claimedAt && row.claimedAt.getTime() < lt.getTime(),
          );
        });
        if (!ok) return false;
      }
    }
    return true;
  };

  const db: BenefitEmailStore = {
    user: {
      findMany: async ({ where, take }) => {
        const cutoff = (
          where.OR[1] as {
            benefitEmailState: { is: { OR: Array<{ lastSentAt?: { lte: Date } }> } };
          }
        ).benefitEmailState.is.OR[1].lastSentAt!.lte;
        return users
          .filter((u) => u.emailVerified === where.emailVerified)
          .filter((u) => u.role === where.role)
          .filter(
            (u) =>
              !u.subscriptions.some(
                (s) => s.endsAt.getTime() > where.subscriptions.none.endsAt.gt.getTime(),
              ),
          )
          .filter((u) => {
            const row = states.get(u.id);
            if (!row) return true;
            if (row.optedOutAt) return false;
            return !row.lastSentAt || row.lastSentAt.getTime() <= cutoff.getTime();
          })
          .slice(0, take)
          .map((u) => ({
            id: u.id,
            name: u.name,
            email: u.email,
            createdAt: u.createdAt,
            benefitEmailState: states.get(u.id)
              ? { ...states.get(u.id)! }
              : null,
          }));
      },
    },
    benefitEmailState: {
      create: async ({ data }) => {
        if (states.has(data.userId)) {
          throw Object.assign(new Error("Unique constraint failed"), {
            code: "P2002",
          });
        }
        const row = state({
          userId: data.userId,
          claimedAt: data.claimedAt,
          claimedTemplateIndex: data.claimedTemplateIndex,
        });
        states.set(data.userId, row);
        return { ...row };
      },
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const row of states.values()) {
          if (matchesClaimWhere(row, where)) {
            Object.assign(row, data);
            count++;
          }
        }
        return { count };
      },
      upsert: async ({ where, create, update }) => {
        const existing = states.get(where.userId);
        if (existing) {
          Object.assign(existing, update);
          return { ...existing };
        }
        const row = state({ userId: create.userId, optedOutAt: create.optedOutAt });
        states.set(create.userId, row);
        return { ...row };
      },
    },
  };
  return { db, states };
}

function fakeTransporter(
  behaviour: "ok" | "fail" = "ok",
  delayMs = 0,
) {
  const sent: Array<Record<string, unknown>> = [];
  const transporter = {
    sendMail: vi.fn(async (mail: Record<string, unknown>) => {
      if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
      if (behaviour === "fail") throw new Error("SMTP unavailable");
      sent.push(mail);
      return { messageId: "test" };
    }),
  } as unknown as Transporter;
  return { transporter, sent };
}

const run = (
  db: BenefitEmailStore,
  transporter: Transporter,
  extra: Record<string, unknown> = {},
) =>
  runBenefitEmails(db, {
    now: NOW,
    transporter,
    env: ENV,
    checkResendOptOut: false,
    ...extra,
  });

describe("benefit templates", () => {
  it("rotates at least eight templates with unique ids", () => {
    expect(BENEFIT_TEMPLATES.length).toBeGreaterThanOrEqual(8);
    expect(new Set(BENEFIT_TEMPLATES.map((t) => t.id)).size).toBe(
      BENEFIT_TEMPLATES.length,
    );
  });

  it("consecutive templates differ in subject, heading and body", () => {
    const emails = BENEFIT_TEMPLATES.map((_, i) =>
      buildBenefitEmail({
        studentName: "Ade Temi",
        templateIndex: i,
        unsubscribeUrl: "https://techgeniusjambpractice.com/unsubscribe?u=x&t=y",
      }),
    );
    for (let i = 0; i < emails.length; i++) {
      const next = emails[(i + 1) % emails.length];
      expect(emails[i].subject).not.toBe(next.subject);
      expect(emails[i].text).not.toBe(next.text);
      expect(emails[i].html).not.toBe(next.html);
      expect(emails[i].templateId).not.toBe(next.templateId);
    }
  });

  it("covers every feature in the rotation", () => {
    const all = BENEFIT_TEMPLATES.map((_, i) =>
      buildBenefitEmail({
        studentName: "Ade",
        templateIndex: i,
        unsubscribeUrl: "https://example.invalid/unsubscribe",
      }).text.toLowerCase(),
    ).join("\n");
    for (const needle of [
      "180 questions",
      "2 hours",
      "out of 400",
      "past questions",
      "explanation",
      "topic",
      "waec/gce",
      "offline",
      "flashcard",
      "weak",
      "projected score",
      "wounds to wings",
      "chatroom",
    ]) {
      expect(all).toContain(needle);
    }
  });

  it("is features only: no prices and no free claims", () => {
    for (let i = 0; i < BENEFIT_TEMPLATES.length; i++) {
      const email = buildBenefitEmail({
        studentName: "Ade Temi",
        templateIndex: i,
        unsubscribeUrl: "https://techgeniusjambpractice.com/unsubscribe?u=x&t=y",
      });
      const whole = `${email.subject}\n${email.text}\n${email.html}`;
      expect(whole).not.toMatch(/₦|naira|\bprice\b|\bcost\b|\bfree\b/i);
      expect(email.text).toContain(benefitSubscribeUrl(email.templateId));
      expect(email.html).toContain(
        `utm_medium=non-active-benefits&amp;utm_campaign=${email.templateId}`,
      );
      expect(email.text).toContain("Stop these benefit emails");
      expect(email.html).toContain("Stop these benefit emails");
    }
  });

  it("rotation index advances and wraps", () => {
    expect(nextBenefitTemplateIndex(null)).toBe(0);
    expect(nextBenefitTemplateIndex(0)).toBe(1);
    expect(nextBenefitTemplateIndex(BENEFIT_TEMPLATES.length - 1)).toBe(0);
  });
});

describe("exclusions and cadence", () => {
  it("excludes owner/admin, example and test addresses", () => {
    const admins = ["owner@techgenius.ng"];
    expect(isExcludedFromBenefit("owner@techgenius.ng", admins)).toBe(true);
    expect(isExcludedFromBenefit("someone@example.com")).toBe(true);
    expect(isExcludedFromBenefit("someone@example.org")).toBe(true);
    expect(isExcludedFromBenefit("test@student.ng")).toBe(true);
    expect(isExcludedFromBenefit("ade+test@student.ng")).toBe(true);
    expect(isExcludedFromBenefit("testimony@student.ng")).toBe(false);
    expect(isExcludedFromBenefit("ade@student.ng", admins)).toBe(false);
    expect(isExcludedFromBenefit("not-an-email")).toBe(true);
  });

  it("is due only at or after 48 hours", () => {
    expect(isBenefitDue(null, NOW)).toBe(true);
    expect(isBenefitDue(new Date(NOW.getTime() - 47 * HOUR), NOW)).toBe(false);
    expect(isBenefitDue(new Date(NOW.getTime() - 48 * HOUR), NOW)).toBe(true);
    expect(isBenefitDue(new Date(NOW.getTime() - 49 * HOUR), NOW)).toBe(true);
  });
});

describe("runBenefitEmails", () => {
  it("sends to never-subscribed and expired students, not active ones", async () => {
    const { db } = fakeStore([
      user({ id: "never", email: "never@student.ng" }),
      user({
        id: "expired",
        email: "expired@student.ng",
        subscriptions: [{ endsAt: new Date(NOW.getTime() - DAY) }],
      }),
      user({
        id: "active",
        email: "active@student.ng",
        subscriptions: [{ endsAt: new Date(NOW.getTime() + DAY) }],
      }),
      user({
        id: "stacked",
        email: "stacked@student.ng",
        subscriptions: [
          { endsAt: new Date(NOW.getTime() + DAY) },
          { endsAt: new Date(NOW.getTime() + 31 * DAY) },
        ],
      }),
      user({ id: "unverified", email: "unv@student.ng", emailVerified: false }),
      user({ id: "centre", email: "centre@student.ng", role: "centre" }),
      user({ id: "admin", email: "owner@techgenius.ng" }),
      user({ id: "example", email: "someone@example.com" }),
    ]);
    const { transporter, sent } = fakeTransporter();
    const result = await run(db, transporter, {
      excludedEmails: ["owner@techgenius.ng"],
    });
    expect(result.sent).toBe(2);
    expect(sent.map((m) => m.to).sort()).toEqual([
      "expired@student.ng",
      "never@student.ng",
    ]);
    expect(result.skippedExcluded).toBe(2);
    const headers = sent[0].headers as Record<string, string>;
    expect(headers["List-Unsubscribe"]).toContain("/unsubscribe?u=");
    expect(headers["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
  });

  it("honours the 48-hour cadence across runs and rotates templates", async () => {
    const { db, states } = fakeStore([user()]);
    const { transporter, sent } = fakeTransporter();

    expect((await run(db, transporter)).sent).toBe(1);
    // Same day and 47 hours later: nothing more.
    expect((await run(db, transporter)).sent).toBe(0);
    const at47 = await runBenefitEmails(db, {
      now: new Date(NOW.getTime() + 47 * HOUR),
      transporter,
      env: ENV,
      checkResendOptOut: false,
    });
    expect(at47.sent).toBe(0);
    // At 48 hours the next template goes out, different subject.
    const at48 = await runBenefitEmails(db, {
      now: new Date(NOW.getTime() + 48 * HOUR),
      transporter,
      env: ENV,
      checkResendOptOut: false,
    });
    expect(at48.sent).toBe(1);
    expect(sent).toHaveLength(2);
    expect(sent[0].subject).not.toBe(sent[1].subject);
    expect(states.get("user-1")?.lastTemplateIndex).toBe(1);
  });

  it("concurrent runs send only once", async () => {
    const { db } = fakeStore([user()]);
    const { transporter, sent } = fakeTransporter("ok", 20);
    const [a, b] = await Promise.all([
      run(db, transporter),
      run(db, transporter),
    ]);
    expect(a.sent + b.sent).toBe(1);
    expect(sent).toHaveLength(1);
  });

  it("a fresh claim blocks, a stale claim is reclaimed", async () => {
    const fresh = fakeStore([
      user({
        benefitEmailState: state({
          claimedAt: new Date(NOW.getTime() - 5 * 60 * 1000),
          claimedTemplateIndex: 0,
        }),
      }),
    ]);
    const t1 = fakeTransporter();
    const r1 = await run(fresh.db, t1.transporter);
    expect(r1.sent).toBe(0);
    expect(r1.skippedInProgress).toBe(1);

    const stale = fakeStore([
      user({
        benefitEmailState: state({
          claimedAt: new Date(NOW.getTime() - 31 * 60 * 1000),
          claimedTemplateIndex: 0,
        }),
      }),
    ]);
    const t2 = fakeTransporter();
    const r2 = await run(stale.db, t2.transporter);
    expect(r2.sent).toBe(1);
  });

  it("a failed send releases the claim and retries the same template", async () => {
    const { db, states } = fakeStore([
      user({
        benefitEmailState: state({
          lastSentAt: new Date(NOW.getTime() - 3 * DAY),
          lastTemplateIndex: 2,
        }),
      }),
    ]);
    const failing = fakeTransporter("fail");
    const r1 = await run(db, failing.transporter);
    expect(r1.failed).toBe(1);
    expect(r1.sent).toBe(0);
    expect(states.get("user-1")?.claimedAt).toBeNull();
    expect(states.get("user-1")?.lastTemplateIndex).toBe(2);

    const working = fakeTransporter();
    const r2 = await run(db, working.transporter);
    expect(r2.sent).toBe(1);
    expect(working.sent[0].subject).toBe(BENEFIT_TEMPLATES[3].subject);
    // And no duplicate success on an immediate re-run.
    expect((await run(db, working.transporter)).sent).toBe(0);
    expect(working.sent).toHaveLength(1);
  });

  it("honours a recorded opt-out permanently", async () => {
    const { db } = fakeStore([user()]);
    await recordBenefitOptOut(db, "user-1", NOW);
    const { transporter, sent } = fakeTransporter();
    const result = await run(db, transporter);
    expect(result.sent).toBe(0);
    expect(sent).toHaveLength(0);
    const later = await runBenefitEmails(db, {
      now: new Date(NOW.getTime() + 30 * DAY),
      transporter,
      env: ENV,
      checkResendOptOut: false,
    });
    expect(later.sent).toBe(0);
  });

  it("honours a Resend contact already marked unsubscribed", async () => {
    const { db, states } = fakeStore([user()]);
    const { transporter, sent } = fakeTransporter();
    const fetchFn = vi.fn(async () =>
      new Response(JSON.stringify({ unsubscribed: true }), { status: 200 }),
    ) as unknown as typeof fetch;
    const result = await runBenefitEmails(db, {
      now: NOW,
      transporter,
      env: { ...ENV, RESEND_API_KEY: "re_test", RESEND_AUDIENCE_ID: "aud_1" },
      fetchFn,
    });
    expect(result.sent).toBe(0);
    expect(result.skippedOptedOut).toBe(1);
    expect(sent).toHaveLength(0);
    expect(states.get("user-1")?.optedOutAt).toEqual(NOW);
  });

  it("caps the batch and staggers the rest to later runs", async () => {
    const users = Array.from({ length: 5 }, (_, i) =>
      user({
        id: `user-${i}`,
        email: `student${i}@student.ng`,
        createdAt: new Date(NOW.getTime() - (30 - i) * DAY),
      }),
    );
    const { db } = fakeStore(users);
    const { transporter, sent } = fakeTransporter();
    expect((await run(db, transporter, { batchCap: 2 })).sent).toBe(2);
    expect((await run(db, transporter, { batchCap: 2 })).sent).toBe(2);
    expect((await run(db, transporter, { batchCap: 2 })).sent).toBe(1);
    expect(sent).toHaveLength(5);
    expect(new Set(sent.map((m) => m.to)).size).toBe(5);
  });

  it("sends nothing when no signing secret is configured", async () => {
    const { db, states } = fakeStore([user()]);
    const { transporter, sent } = fakeTransporter();
    const result = await runBenefitEmails(db, {
      now: NOW,
      transporter,
      env: {},
      checkResendOptOut: false,
    });
    expect(result.notConfigured).toBe(true);
    expect(result.sent).toBe(0);
    expect(sent).toHaveLength(0);
    expect(states.size).toBe(0);
  });
});

describe("unsubscribe token", () => {
  it("verifies only the token issued for that user", () => {
    const secret = ENV.BENEFIT_EMAIL_SECRET;
    const token = signBenefitOptOutToken("user-1", secret);
    expect(verifyBenefitOptOutToken("user-1", token, secret)).toBe(true);
    expect(verifyBenefitOptOutToken("user-2", token, secret)).toBe(false);
    expect(verifyBenefitOptOutToken("user-1", "0".repeat(64), secret)).toBe(false);
    expect(verifyBenefitOptOutToken("user-1", token, null)).toBe(false);
    expect(buildBenefitUnsubscribeUrl("user-1", secret)).toBe(
      `https://techgeniusjambpractice.com/unsubscribe?u=user-1&t=${token}`,
    );
  });
});

describe("Resend contact check", () => {
  it("reads the unsubscribed flag, 404 means not a contact", async () => {
    const env = { RESEND_API_KEY: "re_test", RESEND_AUDIENCE_ID: "aud_1" };
    const yes = vi.fn(async (url: string) => {
      expect(url).toContain("/audiences/aud_1/contacts/ade%40student.ng");
      return new Response(JSON.stringify({ unsubscribed: true }), { status: 200 });
    }) as unknown as typeof fetch;
    expect(await isResendContactUnsubscribed("ade@student.ng", yes, env)).toBe(true);

    const missing = vi.fn(async () => new Response("{}", { status: 404 })) as unknown as typeof fetch;
    expect(await isResendContactUnsubscribed("ade@student.ng", missing, env)).toBe(false);

    const broken = vi.fn(async () => new Response("{}", { status: 500 })) as unknown as typeof fetch;
    expect(await isResendContactUnsubscribed("ade@student.ng", broken, env)).toBeNull();

    expect(await isResendContactUnsubscribed("ade@student.ng", yes, {})).toBeNull();
  });
});

describe("cohorts and daily cap", () => {
  it("splits students roughly in half, deterministically", () => {
    const ids = Array.from({ length: 400 }, (_, i) => `student-${i}`);
    const cohort0 = ids.filter((id) => benefitCohort(id) === 0).length;
    expect(cohort0).toBeGreaterThan(160);
    expect(cohort0).toBeLessThan(240);
    // Same id, same cohort, every time — nothing stored.
    for (const id of ids.slice(0, 20)) {
      expect(benefitCohort(id)).toBe(benefitCohort(id));
    }
  });

  it("cohort days alternate with the Lagos epoch-day parity", () => {
    const tomorrow = new Date(NOW.getTime() + DAY);
    const dayAfter = new Date(NOW.getTime() + 2 * DAY);
    expect(lagosEpochDay(tomorrow)).toBe(lagosEpochDay(NOW) + 1);
    for (const id of ["a", "b", "c", "d", "e"]) {
      expect(isBenefitCohortDay(id, tomorrow)).toBe(!isBenefitCohortDay(id, NOW));
      expect(isBenefitCohortDay(id, dayAfter)).toBe(isBenefitCohortDay(id, NOW));
    }
  });

  it("caps benefit mail at 70 a day, leaving transactional headroom", () => {
    expect(BENEFIT_BATCH_CAP).toBe(70);
    // 70/day is about 2,100/month of the 3,000/month free
    // allowance, and leaves 30/day for codes and receipts.
    expect(BENEFIT_BATCH_CAP * 30).toBeLessThanOrEqual(2100);
  });

  it("capped students are not marked sent and are retried next run", async () => {
    const users = Array.from({ length: 3 }, (_, i) =>
      user({
        id: `capped-${i}`,
        email: `capped${i}@student.ng`,
        createdAt: new Date(NOW.getTime() - (30 - i) * DAY),
      }),
    );
    const { db, states } = fakeStore(users);
    const { transporter, sent } = fakeTransporter();
    expect((await run(db, transporter, { batchCap: 1 })).sent).toBe(1);
    const capped = users.filter(
      (u) => !sent.some((m) => m.to === u.email),
    );
    expect(capped).toHaveLength(2);
    for (const u of capped) {
      // Not claimed as sent: no state row, or no lastSentAt.
      expect(states.get(u.id)?.lastSentAt ?? null).toBeNull();
    }
    // Next run retries them; the one already sent is inside 48h.
    expect((await run(db, transporter, { batchCap: 1 })).sent).toBe(1);
    expect((await run(db, transporter, { batchCap: 1 })).sent).toBe(1);
    expect(new Set(sent.map((m) => m.to)).size).toBe(3);
  });

  it("prefers today's cohort, but a missed student retries first", async () => {
    // Find one id in today's cohort and one in the other.
    let todayId = "";
    let otherId = "";
    for (let i = 0; i < 100 && (!todayId || !otherId); i++) {
      const id = `cohort-probe-${i}`;
      if (isBenefitCohortDay(id, NOW)) todayId ||= id;
      else otherId ||= id;
    }
    expect(todayId).not.toBe("");
    expect(otherId).not.toBe("");

    // Both never sent, cap of one: today's cohort goes first.
    const fresh = fakeStore([
      user({ id: otherId, email: "other@student.ng" }),
      user({ id: todayId, email: "today@student.ng" }),
    ]);
    const t1 = fakeTransporter();
    await run(fresh.db, t1.transporter, { batchCap: 1 });
    expect(t1.sent.map((m) => m.to)).toEqual(["today@student.ng"]);

    // The other-cohort student missed yesterday (sent 3 days
    // ago, due since yesterday): they retry ahead of today's
    // cohort, and their cadence runs from this actual send.
    const missed = fakeStore([
      user({ id: todayId, email: "today@student.ng" }),
      user({
        id: otherId,
        email: "other@student.ng",
        benefitEmailState: state({
          userId: otherId,
          lastSentAt: new Date(NOW.getTime() - 3 * DAY),
          lastTemplateIndex: 0,
        }),
      }),
    ]);
    const t2 = fakeTransporter();
    await run(missed.db, t2.transporter, { batchCap: 1 });
    expect(t2.sent.map((m) => m.to)).toEqual(["other@student.ng"]);
    expect(missed.states.get(otherId)?.lastSentAt).toEqual(NOW);
    // No double-send inside 48 hours of that actual send.
    const again = await runBenefitEmails(missed.db, {
      now: new Date(NOW.getTime() + 47 * HOUR),
      transporter: t2.transporter,
      env: ENV,
      checkResendOptOut: false,
      batchCap: 1,
    });
    expect(again.sent).toBe(1); // today's-cohort student, not a repeat
    expect(t2.sent.map((m) => m.to)).toEqual([
      "other@student.ng",
      "today@student.ng",
    ]);
  });
});
