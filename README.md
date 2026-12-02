# Tech Genius JAMB Practice

JAMB CBT practice as a paid monthly subscription: a student creates an
account, picks an aspiring course, sees the minimum score to beat for
that course, gets their JAMB subjects auto-selected, subscribes for
**₦3,000/month** through Paystack, and practises while subscribed.
Progress is stored in the account.

- Full JAMB mock: English + any 3 subjects, 180 questions, 2 hours,
  scored out of 400 — like the real JAMB.
- Practice by subject, with answers and explanations.
- Original practice questions in JAMB style, covering the NERDC syllabus.
  They are **not** past JAMB papers and are never presented as such.

## Price

**₦3,000 per month** (decided 2026-12-02). One configurable value:
`MONTHLY_PRICE_NGN` in `src/lib/pricing.ts` (env var override). Charged in
Naira through Paystack; access is granted only after the server verifies
the payment — never from the browser.

## Questions

The bank lives as JSON files, one per subject, in `data/questions/`
(680 questions: English 120, each other subject 80):

```json
[{"id":"eng-001","topic":"Comprehension","question":"...","options":["...","...","...","..."],"answer":0,"explanation":"..."}]
```

- `answer` is the 0-based index of the correct option.
- `explanation` is optional but encouraged — shown when the student reviews answers.
- `topic` must match a NERDC syllabus topic.

## Courses

`data/courses.json` — one row per JAMB course (382 courses): the
standard JAMB subject combination, the typical compulsory O-level
subjects, and a general minimum score to beat. Derived from the
archived institution data with `scripts/derive-courses.py` (see
`data/courses.README.md` for the derivation rules and the yearly
update path). The score is the 75th percentile of the published
cut-off marks for the course, rounded up to the nearest 10 and
floored at the JAMB national minimum — a general guide, never an
official departmental cut-off; the site always labels it as such,
with its admission year. If a course is not in the table yet, the
flow says so plainly and the student picks subjects manually.

The per-institution dataset the table was derived from
(`data/requirements/*.json`, 10,080 entries) is archived under
`research/requirements-archive/` and is NOT loaded or shipped.

## Accounts & subscriptions

- Email + password accounts (scrypt hashes, httpOnly session cookies).
- `Subscription` rows are created only after server-side Paystack
  verification (`src/lib/subscription.ts`). A month is 30 days from the
  payment date; renewal extends from the payment date.
- `Attempt` rows store mock/practice history per account.

## Database

Prisma Postgres (see `prisma/schema.prisma`). Provisioned in the Prisma
"Personal workspace" as project `tech-genius-jamb-practice`
(eu-central-1). `DATABASE_URL` lives in Vercel env vars and local `.env`
(never in the repo). `prisma migrate deploy` runs in the Vercel build
(`vercel-build` script); preview deploys for this stack fail at the
migrate step while production succeeds, so verify on production.

## Develop

```bash
pnpm install
pnpm dev        # http://localhost:3000
pnpm test       # vitest
pnpm typecheck
pnpm lint
pnpm build
pnpm db:generate   # regenerate the Prisma client after schema changes
```

Direct database connections from this VM are blocked by a runtime
permission, so migrations cannot be applied locally — they apply on
Vercel production builds.
