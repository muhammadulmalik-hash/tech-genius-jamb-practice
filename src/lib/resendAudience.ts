/**
 * Resend audience sync + admin user export — SERVER ONLY.
 *
 * Every verified registration (email code or Google) is added to
 * the Resend audience automatically, so a broadcast reaches every
 * registered student — not only the ones who happened to be added
 * by hand. The secret admin page can also export every registered
 * email as CSV and backfill-sync all existing users in one tap,
 * which is how the audience is reconciled against registrations.
 *
 * Best-effort by design: syncing never throws and never blocks a
 * sign-up. Without RESEND_API_KEY it is a no-op (local/dev). When
 * RESEND_AUDIENCE_ID is set the contact goes into that audience;
 * otherwise a global Resend contact is created, which is what the
 * dashboard "All contacts" broadcast audience lists.
 */

export type AudienceContact = { email: string; name?: string | null };

export type SyncResult =
  | { status: "synced" }
  | { status: "exists" }
  | { status: "skipped" }
  | { status: "failed"; httpStatus?: number };

type FetchFn = typeof fetch;

export function splitName(name: string | null | undefined): {
  first_name?: string;
  last_name?: string;
} {
  const parts = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return {};
  if (parts.length === 1) return { first_name: parts[0] };
  return { first_name: parts[0], last_name: parts.slice(1).join(" ") };
}

export function resendContactsUrl(env: Record<string, string | undefined> = process.env): string {
  const audienceId = env.RESEND_AUDIENCE_ID?.trim();
  return audienceId
    ? `https://api.resend.com/audiences/${encodeURIComponent(audienceId)}/contacts`
    : "https://api.resend.com/contacts";
}

/** Add one verified student to the Resend audience. Never throws. */
export async function syncContactToResend(
  contact: AudienceContact,
  fetchFn: FetchFn = fetch,
  env: Record<string, string | undefined> = process.env,
): Promise<SyncResult> {
  const apiKey = env.RESEND_API_KEY?.trim();
  const email = contact.email?.trim().toLowerCase();
  if (!apiKey || !email) return { status: "skipped" };
  try {
    const res = await fetchFn(resendContactsUrl(env), {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        email,
        ...splitName(contact.name),
        unsubscribed: false,
      }),
      signal: AbortSignal.timeout(5000),
    });
    if (res.ok) return { status: "synced" };
    // Already in the audience is the desired end state.
    if (res.status === 409 || res.status === 422) return { status: "exists" };
    return { status: "failed", httpStatus: res.status };
  } catch {
    return { status: "failed" };
  }
}

export type SyncAllResult = {
  total: number;
  synced: number;
  exists: number;
  skipped: number;
  failed: number;
};

/** Backfill: sync every given user, one by one. Never throws. */
export async function syncAllContactsToResend(
  contacts: AudienceContact[],
  fetchFn: FetchFn = fetch,
  env: Record<string, string | undefined> = process.env,
): Promise<SyncAllResult> {
  const result: SyncAllResult = {
    total: contacts.length,
    synced: 0,
    exists: 0,
    skipped: 0,
    failed: 0,
  };
  for (const contact of contacts) {
    const one = await syncContactToResend(contact, fetchFn, env);
    result[one.status] += 1;
  }
  return result;
}

export type ExportUser = {
  email: string;
  name: string;
  emailVerified: boolean;
  course: string | null;
  utmSource: string | null;
  utmCampaign: string | null;
  createdAt: Date;
  subscriptionEndsAt: Date | null;
};

function csvCell(value: string): string {
  // Neutralise spreadsheet formula injection from names/courses.
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

/** Every registered user as CSV, for reconciling against Resend. */
export function buildUsersCsv(users: ExportUser[]): string {
  const header = [
    "email",
    "name",
    "email_verified",
    "joined",
    "course",
    "source",
    "campaign",
    "subscription_ends",
  ];
  const rows = users.map((u) =>
    [
      u.email,
      u.name,
      u.emailVerified ? "yes" : "no",
      u.createdAt.toISOString(),
      // Blank means the student never picked a course — say so
      // plainly instead of leaving an empty cell. A chosen course
      // is exported exactly as stored.
      u.course?.trim() ? u.course : "Not set",
      u.utmSource ?? "",
      u.utmCampaign ?? "",
      u.subscriptionEndsAt ? u.subscriptionEndsAt.toISOString() : "",
    ]
      .map(csvCell)
      .join(","),
  );
  return [header.join(","), ...rows].join("\n") + "\n";
}
