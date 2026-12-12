import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { getQuestionBatch, hasActiveSubscription } from "@/lib/subscription";
import { parseSearchQuery, paginateSearch, searchEntries } from "@/lib/questionSearch";
import { loadSearchEntries } from "@/lib/questionLookup.server";
import { isBlocked, recordHit, retryAfterMessage, type RateLimitRule } from "@/lib/rateLimit";

/**
 * GET /api/search?q=&subject=&topic=&page=
 *
 * Question search over the student's CURRENT question set.
 * Auth required. Paywall integrity lives in
 * src/lib/questionSearch.ts: a non-subscriber gets at most 10
 * truncated previews (subject/topic/stem start — no options,
 * image, answer or explanation) and no paging; a subscriber
 * gets full stems + options, 20 per page. The answer key is
 * never in a search response for anyone.
 *
 * The per-user rate limit is the scraping brake behind those
 * caps: previews are small, but unlimited keyword walks could
 * still map the bank's stems a slice at a time.
 */
const FREE_SEARCH_RULE: RateLimitRule = { max: 60, windowMs: 60 * 60 * 1000, blockMs: 60 * 60 * 1000 };
const PAID_SEARCH_RULE: RateLimitRule = { max: 300, windowMs: 60 * 60 * 1000, blockMs: 60 * 60 * 1000 };

export async function GET(request: Request) {
  if (!prisma) {
    return NextResponse.json(
      { error: "Account storage is not set up yet (DATABASE_URL is missing)." },
      { status: 503 },
    );
  }
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });

  const url = new URL(request.url);
  const parsed = parseSearchQuery({
    q: url.searchParams.get("q"),
    subject: url.searchParams.get("subject"),
    topic: url.searchParams.get("topic"),
    page: url.searchParams.get("page"),
  });
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });

  const subscribed = await hasActiveSubscription(user.id);
  const key = `search:user:${user.id}`;
  const block = await isBlocked(key);
  if (block.blocked) {
    return NextResponse.json(
      { error: `Too many searches. ${retryAfterMessage(block.retryAfterSeconds)}` },
      { status: 429 },
    );
  }
  await recordHit(key, subscribed ? PAID_SEARCH_RULE : FREE_SEARCH_RULE);

  const batch = await getQuestionBatch(user.id);
  const entries = await loadSearchEntries(batch, parsed.query.subject);
  const matches = searchEntries(entries, parsed.query);
  const page = paginateSearch(matches, parsed.query, subscribed);

  // Which of these results the student already bookmarked, so
  // the button renders in its saved state.
  const bookmarked = new Set<string>();
  if (page.results.length > 0) {
    const rows = await prisma.bookmark.findMany({
      where: {
        userId: user.id,
        OR: page.results.map((r) => ({
          subject: r.subject,
          batch: r.batch,
          questionId: r.questionId,
        })),
      },
      select: { subject: true, batch: true, questionId: true },
    });
    for (const row of rows) bookmarked.add(`${row.subject}:${row.batch}:${row.questionId}`);
  }

  return NextResponse.json({
    ...page,
    results: page.results.map((r) => ({
      ...r,
      bookmarked: bookmarked.has(`${r.subject}:${r.batch}:${r.questionId}`),
    })),
  });
}
