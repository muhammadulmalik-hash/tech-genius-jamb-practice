import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import ChatRoom from "@/components/ChatRoom";

export const metadata: Metadata = { title: "Student chatroom", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function ChatroomPage({
  searchParams,
}: {
  searchParams: Promise<{ roomId?: string; section?: string }>;
}) {
  const user = await getCurrentUser();
  const params = await searchParams;
  if (!user) {
    const qs = new URLSearchParams();
    if (params.section) qs.set("section", params.section);
    if (params.roomId) qs.set("roomId", params.roomId);
    const next = qs.size ? `/chatroom?${qs.toString()}` : "/chatroom";
    redirect(`/signin?next=${encodeURIComponent(next)}`);
  }
  const initialSection = params.section === "inbox" || params.section === "private" || params.section === "public"
    ? params.section : null;
  return <ChatRoom initialRoomId={params.roomId ?? null} initialSection={initialSection} />;
}
