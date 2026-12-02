/**
 * Page gating, for server components.
 *
 * `requireUser`: the page needs an account — otherwise the
 * student is sent to sign in, and comes back afterwards.
 *
 * There is deliberately no subscription gate here any more: the
 * test starts free, and the subscription is asked for only after
 * the student has answered 10 questions (see FREE_ANSWERS in
 * ./jamb and the paywall in components/ExamRoom). The dashboard
 * is where a student subscribes up front for full usage.
 */

import { redirect } from "next/navigation";
import { getCurrentUser, type SessionUser } from "./auth";

export async function requireUser(next: string): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) redirect(`/signin?next=${encodeURIComponent(next)}`);
  return user;
}
