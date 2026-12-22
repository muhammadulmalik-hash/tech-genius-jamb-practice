/**
 * Non-active subscriber benefit emails — SERVER ONLY.
 *
 * Registered students WITHOUT an active subscription get one
 * benefit email every two days: what subscribing unlocks, in
 * rotating templates so consecutive emails differ in subject,
 * structure and featured benefits. Features only — no prices,
 * no "free" claims, and nothing is framed as already available
 * to an unsubscribed student.
 *
 * Volume is staggered so the shared Resend free allowance
 * (100 emails a day) is never burst: students split into two
 * deterministic cohorts by user-id hash, cohort 0 preferred on
 * even Africa/Lagos epoch-days and cohort 1 on odd ones, and a
 * run sends at most BENEFIT_BATCH_CAP (70) benefit emails. The
 * cohort is a scheduling preference only — the 48-hour cadence
 * measured from the last successful send, plus the cap, always
 * govern: a student who misses their cohort day (cap reached
 * or send failed) is retried first on the next run, and spare
 * capacity after today's cohort fills from the other cohort,
 * so nobody starves and nobody is ever sent twice inside 48
 * hours. Capped or failed sends are never recorded as sent.
 *
 * Cadence and dedupe live in the BenefitEmailState row (one per
 * student): lastSentAt, the last template index used, a claim
 * timestamp and a permanent opt-out. A run claims a student
 * atomically before sending (create the row, or an updateMany
 * that only matches while the student is due, not opted out and
 * not freshly claimed), so concurrent cron runs cannot send
 * twice and nobody gets two benefit emails inside 48 hours. A
 * failed send releases the claim, so the next daily run retries
 * with the same template; a claim left unsent for over 30
 * minutes (crashed run) can be reclaimed. Rotation advances
 * only on a successful send.
 *
 * Who is excluded: anyone with a subscription period still
 * running (endsAt in the future — stacked renewals included,
 * because the latest period is what keeps access active),
 * owner/admin addresses, example/test addresses, unverified
 * accounts, centre-role accounts, and anyone who has opted out.
 * Opt-out is permanent and honoured from three places: our own
 * signed unsubscribe link (HMAC, see below), a Resend audience
 * contact already marked unsubscribed (checked through the
 * Resend API when RESEND_API_KEY is set, then recorded locally
 * so it sticks), and Resend's own suppression handling on the
 * mail transport path (see ./mailTransport).
 *
 * The unsubscribe link is signed with an existing server secret
 * (BENEFIT_EMAIL_SECRET when set, otherwise the Resend /
 * offline-pack / Paystack secret already in the environment),
 * domain-separated so the token proves nothing anywhere else.
 * If no secret is available the run sends nothing — marketing
 * mail without a working opt-out must not go out. Rotating the
 * underlying secret invalidates older unsubscribe links; the
 * newest email's link always works.
 */

import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { type Transporter } from "nodemailer";
import { createMailTransport } from "./mailTransport";
import { emailFeatureRow, escapeEmailHtml, renderBrandedEmail } from "./emailTemplate";

/** The sender the student sees on the Gmail fallback. */
export const BENEFIT_EMAIL_FROM =
  "Tech Genius JAMB Practice <techgenius872@gmail.com>";

export const BENEFIT_SITE_URL = "https://techgeniusjambpractice.com";

/** At most one benefit email per student inside this window. */
export const BENEFIT_INTERVAL_MS = 48 * 60 * 60 * 1000;
/** An unsent claim older than this belongs to a crashed run. */
export const BENEFIT_STALE_CLAIM_MS = 30 * 60 * 1000;
/**
 * Most benefit emails one daily run sends. Resend's free
 * transactional allowance is 100 emails a day / 3,000 a month,
 * shared with verification codes, password resets, receipts
 * and renewal reminders — so benefit mail is capped at 70 a
 * day (about 2,100 a month), leaving roughly 30 a day of
 * headroom for that transactional mail. Students beyond the
 * cap are simply not claimed: nothing is recorded as sent, and
 * they are retried on the next run, oldest-waiting first.
 */
export const BENEFIT_BATCH_CAP = 70;
/** Upper bound on due rows scanned per run before capping. */
export const BENEFIT_SCAN_CAP = 1000;

/** Subscribe link carrying this email's template as the campaign. */
export function benefitSubscribeUrl(templateId: string): string {
  return `${BENEFIT_SITE_URL}/subscribe?utm_source=email&utm_medium=non-active-benefits&utm_campaign=${encodeURIComponent(templateId)}`;
}

/* ------------------------------------------------------------------ */
/* Templates — same message, different words and structure each time.  */
/* ------------------------------------------------------------------ */

type BenefitFeature = { emoji: string; title: string; detail: string };

type BenefitTemplate = {
  id: string;
  subject: string;
  heading: string;
  preheader: string;
  /** Opening line after the greeting. */
  lead: string;
  /** How the features are laid out — rotates with the template. */
  layout: "rows" | "steps" | "checklist" | "spotlight";
  features: BenefitFeature[];
  closing: string;
  ctaLabel: string;
};

export const BENEFIT_TEMPLATES: BenefitTemplate[] = [
  {
    id: "full-mock-exams",
    subject: "Sit a full JAMB mock: 180 questions, 2 hours, scored out of 400",
    heading: "Practise the real exam, start to finish",
    preheader: "Subscribing unlocks full timed mocks in the real JAMB format.",
    lead: "Your account is registered, but your subscription is not active — so the full exam room is still locked. Subscribing unlocks it:",
    layout: "rows",
    features: [
      { emoji: "⏱️", title: "Full timed mock exams", detail: "180 questions in 2 hours, exactly the real JAMB format, with your score out of 400 at the end." },
      { emoji: "📚", title: "Real past questions", detail: "Questions drawn from real JAMB papers across 26 subjects, not invented drills." },
      { emoji: "🎯", title: "See where you stand", detail: "Every mock shows your projected score and the topics losing you the most marks." },
    ],
    closing: "One full mock tells you more about your readiness than a week of guessing. Activate your subscription and sit your first one today.",
    ctaLabel: "Unlock full mocks →",
  },
  {
    id: "past-questions-explanations",
    subject: "Every answer explained: learn from each question you miss",
    heading: "Wrong answers become lessons",
    preheader: "Subscribing unlocks real past questions with explanations for every answer.",
    lead: "Reading questions is only half of preparation. With an active subscription, each question teaches you something:",
    layout: "steps",
    features: [
      { emoji: "📖", title: "Answer real past questions", detail: "Work through genuine JAMB questions in your four subjects." },
      { emoji: "💡", title: "Read the explanation", detail: "Every answer comes with a clear explanation, so a mistake turns into a method you can reuse." },
      { emoji: "🔁", title: "Drill the weak spot", detail: "Your weak topics are surfaced for you, ready for a focused drill before they lose you marks again." },
    ],
    closing: "That loop — answer, understand, drill — is what moves a score. It all opens up the moment your subscription is active.",
    ctaLabel: "Start learning from every answer →",
  },
  {
    id: "topic-practice",
    subject: "Weak in one topic? Practise that topic until it is strong",
    heading: "Topic by topic, gap by gap",
    preheader: "Subscribing unlocks practice by subject and topic across 26 subjects.",
    lead: "Most students do not fail everything — they lose marks in a few topics. An active subscription lets you hunt those topics down:",
    layout: "checklist",
    features: [
      { emoji: "🧩", title: "Practice by topic", detail: "Pick a subject, pick the exact topic, and practise it on its own until it clicks." },
      { emoji: "🗂️", title: "26 subjects covered", detail: "Your full JAMB combination is there, topic by topic, with instant results after every set." },
      { emoji: "📈", title: "Watch the gap close", detail: "Your results show which topics are improving and which still need another round." },
    ],
    closing: "Tell the platform where you are weak, and it gives you the exact practice to fix it. Subscribe to open topic practice in full.",
    ctaLabel: "Open topic practice →",
  },
  {
    id: "waec-gce-papers",
    subject: "WAEC/GCE past papers are waiting inside your account",
    heading: "One subscription, two exams covered",
    preheader: "Subscribing unlocks WAEC/GCE past papers alongside your JAMB practice.",
    lead: "Preparing for WAEC or GCE alongside JAMB? An active subscription covers both:",
    layout: "rows",
    features: [
      { emoji: "📝", title: "WAEC/GCE past papers", detail: "Real past papers to practise under exam conditions, subject by subject." },
      { emoji: "⏱️", title: "JAMB mocks as well", detail: "Full 180-question, 2-hour mocks scored out of 400 sit in the same account." },
      { emoji: "💡", title: "Explanations throughout", detail: "Answers are explained, so each paper you finish leaves you stronger than it found you." },
    ],
    closing: "Two exams, one place to prepare. Activate your subscription and open the WAEC/GCE papers today.",
    ctaLabel: "Open the past papers →",
  },
  {
    id: "offline-packs",
    subject: "No internet? Your practice does not have to stop",
    heading: "Download once, practise anywhere",
    preheader: "Subscribing unlocks offline packs you can practise without internet.",
    lead: "Data finishes. Light goes. Your preparation should not stop with them. Subscribing unlocks offline practice:",
    layout: "spotlight",
    features: [
      { emoji: "📥", title: "Offline packs", detail: "Download a pack while you have internet, then practise anywhere — on the bus, at home, in the hostel — with no connection at all." },
      { emoji: "🔄", title: "Answers sync later", detail: "When you are back online, your offline answers sync to your account automatically." },
      { emoji: "⏱️", title: "Full mocks offline too", detail: "A downloaded pack can carry a full timed mock, so exam practice never waits for network." },
    ],
    closing: "Your study time becomes yours again, wherever you are. Subscribe to download your first offline pack.",
    ctaLabel: "Get offline packs →",
  },
  {
    id: "flashcards-drill",
    subject: "Five spare minutes? Flashcards turn them into marks",
    heading: "Small moments, steady recall",
    preheader: "Subscribing unlocks flashcards for quick topic-by-topic revision.",
    lead: "Not every study session needs an hour. With an active subscription, the spare minutes count too:",
    layout: "checklist",
    features: [
      { emoji: "🃏", title: "Flashcards by topic", detail: "Pick a subject and topic, flip each card for the answer and its explanation." },
      { emoji: "🧠", title: "Mark what you know", detail: "Tell each card whether you knew it or are still learning, and focus your next round where it matters." },
      { emoji: "🎯", title: "Weak-topic drills", detail: "The topics you keep missing are gathered into drills you can attack directly." },
    ],
    closing: "Recall is built in small, repeated moments. Subscribe and put flashcards in your pocket.",
    ctaLabel: "Unlock flashcards →",
  },
  {
    id: "score-projection",
    subject: "What would you score today? Find out before exam day",
    heading: "Know your number, then raise it",
    preheader: "Subscribing unlocks score projection from your full mock results.",
    lead: "Guessing your JAMB score is stressful. Measuring it is not. An active subscription shows you the number:",
    layout: "steps",
    features: [
      { emoji: "⏱️", title: "Sit a full mock", detail: "180 questions, 2 hours, the real format — the closest thing to exam day." },
      { emoji: "🎯", title: "See your projected score", detail: "Your result is scored out of 400, with the topic losing you the most marks named clearly." },
      { emoji: "🔁", title: "Drill, then re-measure", detail: "Practise the weak topics, sit another mock, and watch the projection climb." },
    ],
    closing: "Students who measure improve faster than students who hope. Subscribe and get your first real number.",
    ctaLabel: "See my projected score →",
  },
  {
    id: "wounds-to-wings",
    subject: "Wounds to Wings, chapter by chapter, inside your account",
    heading: "Your set text, mastered in pieces",
    preheader: "Subscribing unlocks Wounds to Wings practice chapter by chapter.",
    lead: "The English set text carries real marks. With an active subscription, you can master it chapter by chapter:",
    layout: "rows",
    features: [
      { emoji: "📖", title: "Wounds to Wings practice", detail: "Questions organised by chapter, so you revise exactly the part you just read." },
      { emoji: "💡", title: "Explanations with answers", detail: "Each answer is explained, connecting the question back to the story." },
      { emoji: "📚", title: "Alongside everything else", detail: "The same subscription carries your subject practice, mocks and WAEC/GCE papers." },
    ],
    closing: "Chapter by chapter is how a whole book becomes easy marks. Subscribe to open Wounds to Wings practice.",
    ctaLabel: "Practise Wounds to Wings →",
  },
  {
    id: "study-community",
    subject: "You do not have to prepare alone",
    heading: "Serious students, one community",
    preheader: "Subscribing unlocks the full practice platform, with fellow students alongside.",
    lead: "Preparation is easier around students who are also serious. An active subscription puts the full platform in your hands:",
    layout: "spotlight",
    features: [
      { emoji: "💬", title: "Chatroom of fellow students", detail: "Ask questions, compare approaches and stay motivated with other JAMB candidates preparing alongside you." },
      { emoji: "⏱️", title: "Full mocks to compare", detail: "Sit the same 180-question format and know exactly where your score stands." },
      { emoji: "🧩", title: "Topic practice for gaps", detail: "When a discussion exposes a weak topic, practise that exact topic straight away." },
    ],
    closing: "Bring your questions, your mocks and your weak topics — and work on all three. Subscribe to join in fully.",
    ctaLabel: "Join the preparation →",
  },
  {
    id: "exam-day-confidence",
    subject: "Exam day should feel familiar, not frightening",
    heading: "Rehearse until it feels normal",
    preheader: "Subscribing unlocks repeated full mocks, past questions and offline practice.",
    lead: "Confidence on exam day comes from rehearsal. An active subscription gives you every rehearsal tool in one account:",
    layout: "steps",
    features: [
      { emoji: "⏱️", title: "Timed mocks, again and again", detail: "180 questions in 2 hours until the pace feels natural and the clock stops being an enemy." },
      { emoji: "📚", title: "Real past questions", detail: "Genuine JAMB questions with explanations, so the real paper holds no surprises." },
      { emoji: "📥", title: "Offline packs for anywhere", detail: "Keep rehearsing without internet, and let your answers sync when you reconnect." },
    ],
    closing: "The students who walk in calm are the ones who have already sat the exam many times. Subscribe and start rehearsing.",
    ctaLabel: "Start rehearsing →",
  },
];

/** Template for a rotation index (wraps around the list). */
export function benefitTemplateAt(index: number): BenefitTemplate {
  const n = BENEFIT_TEMPLATES.length;
  return BENEFIT_TEMPLATES[((index % n) + n) % n];
}

/** Next rotation index after the last one sent (0 when none yet). */
export function nextBenefitTemplateIndex(lastIndex: number | null): number {
  if (lastIndex === null || !Number.isFinite(lastIndex)) return 0;
  return (lastIndex + 1) % BENEFIT_TEMPLATES.length;
}

export type BenefitEmailInput = {
  studentName: string;
  templateIndex: number;
  unsubscribeUrl: string;
};

/**
 * Builds one benefit email. Features only, framed as what
 * subscribing unlocks; carries the signed unsubscribe link in
 * both the text and HTML parts.
 */
export function buildBenefitEmail(input: BenefitEmailInput): {
  subject: string;
  text: string;
  html: string;
  templateId: string;
} {
  const template = benefitTemplateAt(input.templateIndex);
  const subscribeUrl = benefitSubscribeUrl(template.id);
  const firstName = input.studentName.trim().split(/\s+/)[0] ?? "";
  const greeting = firstName ? `Hello ${firstName},` : "Hello,";

  const textFeatures =
    template.layout === "steps"
      ? template.features
          .map((f, i) => `${i + 1}. ${f.title} — ${f.detail}`)
          .join("\n")
      : template.layout === "checklist"
        ? template.features.map((f) => `✓ ${f.title} — ${f.detail}`).join("\n")
        : template.features.map((f) => `- ${f.title} — ${f.detail}`).join("\n");

  const text = `${greeting}

${template.lead}

${textFeatures}

${template.closing}

Subscribe here: ${subscribeUrl}

If you ever need help, write to us at techgenius872@gmail.com.

— Tech Genius JAMB Practice
techgenius872@gmail.com

You are receiving this because you registered on Tech Genius JAMB Practice and your subscription is not active. Stop these benefit emails: ${input.unsubscribeUrl}`;

  const htmlFeatures =
    template.layout === "steps"
      ? template.features
          .map(
            (f, i) =>
              `<p style="margin:0 0 14px 0;"><strong style="color:#075985;">${i + 1}. ${escapeEmailHtml(f.title)}</strong><br>${escapeEmailHtml(f.detail)}</p>`,
          )
          .join("")
      : template.layout === "checklist"
        ? template.features
            .map(
              (f) =>
                `<p style="margin:0 0 12px 0;">✓ <strong style="color:#075985;">${escapeEmailHtml(f.title)}</strong> — ${escapeEmailHtml(f.detail)}</p>`,
            )
            .join("")
        : template.layout === "spotlight"
          ? `${emailFeatureRow(template.features[0].emoji, template.features[0].title, template.features[0].detail)}${template.features
              .slice(1)
              .map(
                (f) =>
                  `<p style="margin:0 0 12px 0;">${f.emoji} <strong style="color:#075985;">${escapeEmailHtml(f.title)}</strong> — ${escapeEmailHtml(f.detail)}</p>`,
              )
              .join("")}`
          : template.features
              .map((f) => emailFeatureRow(f.emoji, f.title, f.detail))
              .join("");

  const html = renderBrandedEmail({
    preheader: template.preheader,
    heading: template.heading,
    bodyHtml: `<p style="margin:0;">${escapeEmailHtml(greeting)}</p><p style="margin:12px 0 18px 0;">${escapeEmailHtml(template.lead)}</p>${htmlFeatures}<p style="margin:16px 0 0 0;">${escapeEmailHtml(template.closing)}</p><p style="margin:16px 0 0 0;color:#5b7a90;">If you ever need help, write to us at <a href="mailto:techgenius872@gmail.com" style="color:#0284c7;">techgenius872@gmail.com</a>.</p>`,
    cta: { label: template.ctaLabel, url: subscribeUrl },
    footerNoteHtml: `You are receiving this because you registered on Tech Genius JAMB Practice and your subscription is not active. <a href="${escapeEmailHtml(input.unsubscribeUrl)}" style="color:#0284c7;">Stop these benefit emails</a>.`,
  });

  return { subject: template.subject, text, html, templateId: template.id };
}

/* ------------------------------------------------------------------ */
/* Exclusions and cadence.                                             */
/* ------------------------------------------------------------------ */

/** Owner/admin/test/example addresses never get benefit emails. */
export function isExcludedFromBenefit(
  email: string,
  excludedEmails: Iterable<string> = [],
): boolean {
  const normalised = email.trim().toLowerCase();
  const at = normalised.lastIndexOf("@");
  if (at <= 0) return true;
  const local = normalised.slice(0, at);
  const domain = normalised.slice(at + 1);
  if (
    domain === "example.com" ||
    domain === "example.org" ||
    domain === "example.net" ||
    domain.endsWith(".example.com") ||
    domain.endsWith(".example.org") ||
    domain.endsWith(".test") ||
    domain === "localhost"
  ) {
    return true;
  }
  // Test accounts: test@…, test.name@…, name+test@… — but not
  // ordinary names that merely contain the letters (testimony@…).
  if (/^test([._+-]|$)/.test(local) || local.endsWith("+test")) return true;
  for (const excluded of excludedEmails) {
    if (excluded.trim().toLowerCase() === normalised) return true;
  }
  return false;
}

/** Due when never sent, or the last send is at least 48h old. */
export function isBenefitDue(lastSentAt: Date | null, now: Date): boolean {
  if (!lastSentAt) return true;
  return now.getTime() - lastSentAt.getTime() >= BENEFIT_INTERVAL_MS;
}

/* ------------------------------------------------------------------ */
/* Cohorts — staggering the list across alternating days.              */
/* ------------------------------------------------------------------ */

/**
 * Which alternating cohort a student belongs to: 0 or 1, from a
 * hash of the user id, so the assignment is deterministic and
 * stable across runs with nothing stored, new registrants are
 * assigned automatically, and the list splits roughly in half.
 */
export function benefitCohort(userId: string): 0 | 1 {
  const digest = createHash("sha256").update(userId).digest();
  return (digest.readUInt32BE(0) % 2) as 0 | 1;
}

/**
 * Whole days since the epoch for the calendar date in Nigerian
 * time. Its parity is the cohort schedule: cohort 0 is
 * preferred on even Lagos epoch-days, cohort 1 on odd ones, so
 * each cohort's preferred day comes round every two days —
 * aligned with the 48-hour cadence.
 */
export function lagosEpochDay(now: Date): number {
  const lagosDate = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Lagos",
  }).format(now); // YYYY-MM-DD
  return Math.floor(Date.parse(`${lagosDate}T00:00:00.000Z`) / (24 * 60 * 60 * 1000));
}

/** True when today (Nigerian time) is this student's cohort day. */
export function isBenefitCohortDay(userId: string, now: Date): boolean {
  return benefitCohort(userId) === Math.abs(lagosEpochDay(now) % 2);
}

/* ------------------------------------------------------------------ */
/* Signed unsubscribe link.                                            */
/* ------------------------------------------------------------------ */

type SecretEnv = Record<string, string | undefined>;

/**
 * The secret unsubscribe tokens are signed with: a dedicated
 * BENEFIT_EMAIL_SECRET when set, otherwise an existing server
 * secret already present in production. Null when none is set —
 * the run then sends nothing rather than mail without opt-out.
 */
export function benefitOptOutSecret(env: SecretEnv = process.env): string | null {
  for (const key of [
    "BENEFIT_EMAIL_SECRET",
    "RESEND_API_KEY",
    "OFFLINE_PACK_SECRET",
    "PAYSTACK_SECRET_KEY",
  ]) {
    const value = env[key]?.trim();
    if (value) return value;
  }
  return null;
}

/** HMAC token proving an unsubscribe link was issued by us. */
export function signBenefitOptOutToken(userId: string, secret: string): string {
  return createHmac("sha256", secret)
    .update(`benefit-email-optout:v1:${userId}`)
    .digest("hex");
}

export function verifyBenefitOptOutToken(
  userId: string,
  token: string,
  secret: string | null,
): boolean {
  if (!secret || !userId || !token) return false;
  const expected = Buffer.from(signBenefitOptOutToken(userId, secret));
  const presented = Buffer.from(token.trim().toLowerCase());
  return presented.length === expected.length && timingSafeEqual(presented, expected);
}

/** The unsubscribe link carried by every benefit email. */
export function buildBenefitUnsubscribeUrl(userId: string, secret: string): string {
  const token = signBenefitOptOutToken(userId, secret);
  return `${BENEFIT_SITE_URL}/unsubscribe?u=${encodeURIComponent(userId)}&t=${token}`;
}

/* ------------------------------------------------------------------ */
/* Resend audience opt-out check.                                      */
/* ------------------------------------------------------------------ */

type FetchFn = typeof fetch;

function resendContactUrl(email: string, env: SecretEnv): string {
  const audienceId = env.RESEND_AUDIENCE_ID?.trim();
  const identifier = encodeURIComponent(email.trim().toLowerCase());
  return audienceId
    ? `https://api.resend.com/audiences/${encodeURIComponent(audienceId)}/contacts/${identifier}`
    : `https://api.resend.com/contacts/${identifier}`;
}

/**
 * Whether Resend already holds this address as unsubscribed
 * (for example from an earlier broadcast). True/false when
 * Resend answered; null when it could not be checked (no key,
 * network or API error) — the caller then relies on our own
 * opt-out record and Resend's send-time suppression. A 404
 * means the address is not a Resend contact at all: not opted
 * out there.
 */
export async function isResendContactUnsubscribed(
  email: string,
  fetchFn: FetchFn = fetch,
  env: SecretEnv = process.env,
): Promise<boolean | null> {
  const apiKey = env.RESEND_API_KEY?.trim();
  if (!apiKey) return null;
  try {
    const res = await fetchFn(resendContactUrl(email, env), {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(5000),
    });
    if (res.status === 404) return false;
    if (!res.ok) return null;
    const body = (await res.json()) as { unsubscribed?: unknown };
    return body.unsubscribed === true;
  } catch {
    return null;
  }
}

/**
 * Best-effort mirror of an opt-out into Resend, so broadcasts
 * stop too. Never throws; our database record is the one these
 * benefit emails obey.
 */
export async function markResendContactUnsubscribed(
  email: string,
  fetchFn: FetchFn = fetch,
  env: SecretEnv = process.env,
): Promise<boolean> {
  const apiKey = env.RESEND_API_KEY?.trim();
  if (!apiKey) return false;
  try {
    const res = await fetchFn(resendContactUrl(email, env), {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ unsubscribed: true }),
      signal: AbortSignal.timeout(5000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/* ------------------------------------------------------------------ */
/* The run.                                                            */
/* ------------------------------------------------------------------ */

export type BenefitStateRow = {
  userId: string;
  lastSentAt: Date | null;
  lastTemplateIndex: number | null;
  claimedAt: Date | null;
  claimedTemplateIndex: number | null;
  optedOutAt: Date | null;
};

export type BenefitCandidate = {
  id: string;
  name: string;
  email: string;
  createdAt: Date;
  benefitEmailState: BenefitStateRow | null;
};

/** The smallest database surface the benefit run needs. */
export interface BenefitEmailStore {
  user: {
    findMany(args: {
      where: {
        emailVerified: true;
        role: "student";
        subscriptions: { none: { endsAt: { gt: Date } } };
        OR: Array<Record<string, unknown>>;
      };
      select: {
        id: true;
        name: true;
        email: true;
        createdAt: true;
        benefitEmailState: {
          select: {
            userId: true;
            lastSentAt: true;
            lastTemplateIndex: true;
            claimedAt: true;
            claimedTemplateIndex: true;
            optedOutAt: true;
          };
        };
      };
      orderBy: { createdAt: "asc" };
      take: number;
    }): Promise<BenefitCandidate[]>;
  };
  benefitEmailState: {
    create(args: {
      data: {
        userId: string;
        claimedAt: Date;
        claimedTemplateIndex: number;
      };
    }): Promise<BenefitStateRow>;
    updateMany(args: {
      where: Record<string, unknown>;
      data: Record<string, unknown>;
    }): Promise<{ count: number }>;
    upsert(args: {
      where: { userId: string };
      create: { userId: string; optedOutAt: Date };
      update: { optedOutAt: Date; claimedAt: null; claimedTemplateIndex: null };
    }): Promise<BenefitStateRow>;
  };
}

export type BenefitRunResult = {
  checked: number;
  sent: number;
  skippedExcluded: number;
  skippedOptedOut: number;
  skippedInProgress: number;
  skippedNotDue: number;
  failed: number;
  /** True when nothing was sent because mail/opt-out is unconfigured. */
  notConfigured: boolean;
};

function isUniqueViolation(err: unknown): boolean {
  const code = (err as { code?: unknown })?.code;
  if (code === "P2002") return true;
  return err instanceof Error && /unique/i.test(err.message);
}

/**
 * Claim one student for this run. Returns the template index to
 * send, or null when another run holds the claim, the student
 * opted out, or the 48h cadence says not yet. The claim is the
 * atomic gate: creating the state row, or an updateMany that
 * only matches a due, opted-in, unclaimed (or stale-claimed) row.
 */
async function claimBenefitSend(
  db: BenefitEmailStore,
  candidate: BenefitCandidate,
  now: Date,
): Promise<number | null> {
  const state = candidate.benefitEmailState;
  const templateIndex = nextBenefitTemplateIndex(state?.lastTemplateIndex ?? null);
  if (!state) {
    try {
      await db.benefitEmailState.create({
        data: { userId: candidate.id, claimedAt: now, claimedTemplateIndex: templateIndex },
      });
      return templateIndex;
    } catch (err) {
      if (!isUniqueViolation(err)) throw err;
      // Another run (or an opt-out) created the row first; fall
      // through to the conditional claim below, which re-checks
      // cadence, opt-out and claim freshness against live data.
    }
  }
  const cutoff = new Date(now.getTime() - BENEFIT_INTERVAL_MS);
  const staleBefore = new Date(now.getTime() - BENEFIT_STALE_CLAIM_MS);
  const claimed = await db.benefitEmailState.updateMany({
    where: {
      userId: candidate.id,
      optedOutAt: null,
      OR: [{ lastSentAt: null }, { lastSentAt: { lte: cutoff } }],
      AND: [
        { OR: [{ claimedAt: null }, { claimedAt: { lt: staleBefore } }] },
      ],
    },
    data: { claimedAt: now, claimedTemplateIndex: templateIndex },
  });
  return claimed.count === 1 ? templateIndex : null;
}

/**
 * One benefit-email run: verified students with no active
 * subscription, due under the 48h cadence, oldest-waiting
 * first, at most BENEFIT_BATCH_CAP sends. Safe to run
 * concurrently and to re-run — claims, lastSentAt and the
 * opt-out record make every send happen at most once per 48h,
 * and a failed send releases its claim for the next run.
 */
export async function runBenefitEmails(
  db: BenefitEmailStore,
  options: {
    now?: Date;
    excludedEmails?: Iterable<string>;
    transporter?: Transporter;
    batchCap?: number;
    env?: SecretEnv;
    fetchFn?: FetchFn;
    /** Skip the Resend contact check (tests / no-key setups). */
    checkResendOptOut?: boolean;
  } = {},
): Promise<BenefitRunResult> {
  const now = options.now ?? new Date();
  const env = options.env ?? process.env;
  const result: BenefitRunResult = {
    checked: 0,
    sent: 0,
    skippedExcluded: 0,
    skippedOptedOut: 0,
    skippedInProgress: 0,
    skippedNotDue: 0,
    failed: 0,
    notConfigured: false,
  };

  const secret = benefitOptOutSecret(env);
  const mail = options.transporter
    ? { transporter: options.transporter, from: BENEFIT_EMAIL_FROM }
    : createMailTransport(BENEFIT_EMAIL_FROM);
  if (!secret || !mail) {
    // No working unsubscribe link or no mail transport: send
    // nothing, claim nothing — a later configured run still
    // reaches everyone who is due.
    result.notConfigured = true;
    return result;
  }

  const cutoff = new Date(now.getTime() - BENEFIT_INTERVAL_MS);
  const candidates = await db.user.findMany({
    where: {
      emailVerified: true,
      role: "student",
      // No subscription period still running. Stacked renewals
      // keep a future endsAt, so renewed students are excluded
      // by this alone; expired and never-subscribed are due.
      subscriptions: { none: { endsAt: { gt: now } } },
      OR: [
        { benefitEmailState: { is: null } },
        {
          benefitEmailState: {
            is: {
              optedOutAt: null,
              OR: [{ lastSentAt: null }, { lastSentAt: { lte: cutoff } }],
            },
          },
        },
      ],
    },
    select: {
      id: true,
      name: true,
      email: true,
      createdAt: true,
      benefitEmailState: {
        select: {
          userId: true,
          lastSentAt: true,
          lastTemplateIndex: true,
          claimedAt: true,
          claimedTemplateIndex: true,
          optedOutAt: true,
        },
      },
    },
    orderBy: { createdAt: "asc" },
    take: BENEFIT_SCAN_CAP,
  });

  // Scheduling order under the daily cap:
  // 1. Students who missed their day — last sent 72+ hours ago,
  //    so they were already due on an earlier run and were
  //    capped out or their send failed. They retry first,
  //    whichever cohort they are in.
  // 2. Today's cohort (see benefitCohort / lagosEpochDay).
  // 3. The other cohort, filling any capacity left over.
  // Within a tier, oldest-waiting first (never-sent before
  // longest-ago-sent), so the cap staggers fairly instead of
  // starving anyone. The 48-hour cadence from the last
  // successful send is checked for every tier — cohort order
  // can delay a send, never bring one forward inside 48 hours.
  const missedBefore = now.getTime() - BENEFIT_INTERVAL_MS - 24 * 60 * 60 * 1000;
  const tier = (c: BenefitCandidate): number => {
    const lastSentAt = c.benefitEmailState?.lastSentAt;
    if (lastSentAt && lastSentAt.getTime() <= missedBefore) return 0;
    return isBenefitCohortDay(c.id, now) ? 1 : 2;
  };
  const due = candidates
    .filter((c) => isBenefitDue(c.benefitEmailState?.lastSentAt ?? null, now))
    .sort((a, b) => {
      const tierDiff = tier(a) - tier(b);
      if (tierDiff !== 0) return tierDiff;
      const aSent = a.benefitEmailState?.lastSentAt?.getTime() ?? 0;
      const bSent = b.benefitEmailState?.lastSentAt?.getTime() ?? 0;
      if (aSent !== bSent) return aSent - bSent;
      return a.createdAt.getTime() - b.createdAt.getTime();
    });
  result.skippedNotDue = candidates.length - due.length;

  const cap = options.batchCap ?? BENEFIT_BATCH_CAP;
  let attempted = 0;
  for (const candidate of due) {
    if (attempted >= cap) break;
    result.checked++;

    if (isExcludedFromBenefit(candidate.email, options.excludedEmails)) {
      result.skippedExcluded++;
      continue;
    }
    if (candidate.benefitEmailState?.optedOutAt) {
      result.skippedOptedOut++;
      continue;
    }

    if (options.checkResendOptOut !== false) {
      const resendOptedOut = await isResendContactUnsubscribed(
        candidate.email,
        options.fetchFn,
        env,
      );
      if (resendOptedOut === true) {
        // Record it locally so it is permanent for these emails
        // even if the Resend contact later changes.
        await db.benefitEmailState
          .upsert({
            where: { userId: candidate.id },
            create: { userId: candidate.id, optedOutAt: now },
            update: { optedOutAt: now, claimedAt: null, claimedTemplateIndex: null },
          })
          .catch(() => {});
        result.skippedOptedOut++;
        continue;
      }
    }

    let templateIndex: number | null;
    try {
      templateIndex = await claimBenefitSend(db, candidate, now);
    } catch (err) {
      console.error("benefit email: could not claim send", err);
      result.failed++;
      continue;
    }
    if (templateIndex === null) {
      result.skippedInProgress++;
      continue;
    }
    attempted++;

    const unsubscribeUrl = buildBenefitUnsubscribeUrl(candidate.id, secret);
    const { subject, text, html } = buildBenefitEmail({
      studentName: candidate.name,
      templateIndex,
      unsubscribeUrl,
    });
    try {
      await mail.transporter.sendMail({
        from: mail.from,
        to: candidate.email,
        subject,
        text,
        html,
        headers: {
          "List-Unsubscribe": `<${unsubscribeUrl}>`,
          "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
        },
      });
    } catch (err) {
      // Release only our own claim so the next run retries the
      // same template; never log the student's email address.
      await db.benefitEmailState
        .updateMany({
          where: { userId: candidate.id, claimedAt: now },
          data: { claimedAt: null, claimedTemplateIndex: null },
        })
        .catch(() => {});
      console.error("benefit email: could not send email", err);
      result.failed++;
      continue;
    }
    await db.benefitEmailState.updateMany({
      where: { userId: candidate.id, claimedAt: now },
      data: {
        lastSentAt: now,
        lastTemplateIndex: templateIndex,
        claimedAt: null,
        claimedTemplateIndex: null,
      },
    });
    result.sent++;
  }

  return result;
}

/**
 * Record a permanent opt-out for a student (signed link or
 * one-click POST). Also clears any in-flight claim so a run
 * that already claimed the student cannot complete a send
 * record over the opt-out. Returns false when the user does
 * not exist (foreign-key failure) — the caller still shows the
 * same confirmation page either way.
 */
export async function recordBenefitOptOut(
  db: Pick<BenefitEmailStore, "benefitEmailState">,
  userId: string,
  now: Date = new Date(),
): Promise<boolean> {
  try {
    await db.benefitEmailState.upsert({
      where: { userId },
      create: { userId, optedOutAt: now },
      update: { optedOutAt: now, claimedAt: null, claimedTemplateIndex: null },
    });
    return true;
  } catch {
    return false;
  }
}
