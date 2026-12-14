import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import ChatRoom from "@/components/ChatRoom";

export const metadata: Metadata = { title: "Student chatroom", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function ChatroomPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/signin?next=/chatroom");
  return <ChatRoom />;
}
