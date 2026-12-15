import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import ChatRoom from "@/components/ChatRoom";

export const metadata: Metadata = { title: "Student chatroom", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function ChatroomPage({
  searchParams,
}: {
  searchParams: Promise<{ roomId?: string; join?: string }>;
}) {
  const user = await getCurrentUser();
  const params = await searchParams;
  if (!user) {
    const next = params.join
      ? `/chatroom?join=${encodeURIComponent(params.join)}`
      : params.roomId
        ? `/chatroom?roomId=${encodeURIComponent(params.roomId)}`
        : "/chatroom";
    redirect(`/signin?next=${encodeURIComponent(next)}`);
  }
  return (
    <ChatRoom
      initialRoomId={params.roomId ?? null}
      initialJoinCode={params.join ?? null}
    />
  );
}
