/**
 * Page gating, for server components.
 *
 * - `requireUser`: the page needs an account — otherwise the
 *   student is sent to sign in, and comes back afterwards.
 * - `requireSubscription`: the page needs an active subscription —
 *   otherwise the student is sent to subscribe (or to sign in
 *   first). Practice is locked without an active subscription;
 *   when it expires, the subscribe page is the renew prompt.
 */

import { redirect } from "next/navigation";
import { getCurrentUser, type SessionUser } from "./auth";
import { getActiveSubscription, type ActiveSubscription } from "./subscription";

export async function requireUser(next: string): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) redirect(`/signin?next=${encodeURIComponent(next)}`);
  return user;
}

export async function requireSubscription(next: string): Promise<{
  user: SessionUser;
  subscription: ActiveSubscription;
}> {
  const user = await requireUser(next);
  const subscription = await getActiveSubscription(user.id);
  if (!subscription) redirect(`/subscribe?next=${encodeURIComponent(next)}`);
  return { user, subscription };
}
