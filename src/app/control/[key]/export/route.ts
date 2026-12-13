import { getCurrentUser } from "@/lib/auth";
import { isAdminEmail, verifyAdminKey } from "@/lib/admin";
import { prisma } from "@/lib/prisma";
import { buildUsersCsv } from "@/lib/resendAudience";

export const dynamic = "force-dynamic";

/**
 * Download EVERY registered user's email as CSV, for reconciling
 * the Resend audience against registrations. Same gate as the
 * admin page: secret address + admin account, otherwise 404.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ key: string }> },
) {
  const { key } = await params;
  if (!verifyAdminKey(key)) return new Response("Not found", { status: 404 });
  const user = await getCurrentUser();
  if (!user || !isAdminEmail(user.email)) {
    return new Response("Not found", { status: 404 });
  }
  if (!prisma) return new Response("Database not set up", { status: 503 });
  const users = await prisma.user.findMany({
    orderBy: { createdAt: "asc" },
    select: {
      email: true,
      name: true,
      emailVerified: true,
      course: true,
      utmSource: true,
      utmCampaign: true,
      createdAt: true,
      subscriptions: {
        select: { endsAt: true },
        orderBy: { endsAt: "desc" },
        take: 1,
      },
    },
  });
  const csv = buildUsersCsv(
    users.map((u) => ({
      email: u.email,
      name: u.name,
      emailVerified: u.emailVerified,
      course: u.course,
      utmSource: u.utmSource,
      utmCampaign: u.utmCampaign,
      createdAt: u.createdAt,
      subscriptionEndsAt: u.subscriptions[0]?.endsAt ?? null,
    })),
  );
  const date = new Date().toISOString().slice(0, 10);
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="tech-genius-users-${date}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
