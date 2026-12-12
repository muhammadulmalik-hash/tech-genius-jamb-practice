import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { validateProfilePicture } from "@/lib/profilePicture";

export async function GET() {
  const user = await getCurrentUser();
  if (!user || !prisma) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const row = await prisma.user.findUnique({ where:{id:user.id}, select:{profilePicture:true,profilePictureType:true} });
  if (!row?.profilePicture || !row.profilePictureType) return NextResponse.json({ error:"No profile picture." }, { status:404 });
  return new NextResponse(Buffer.from(row.profilePicture), { headers:{
    "Content-Type": row.profilePictureType,
    "Cache-Control":"private, max-age=3600",
    "X-Content-Type-Options":"nosniff",
    "Content-Disposition":"inline",
  }});
}
export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user || !prisma) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const form = await req.formData().catch(()=>null);
  const file = form?.get("picture");
  if (!(file instanceof File)) return NextResponse.json({ error:"Choose a picture first." }, { status:400 });
  const bytes = new Uint8Array(await file.arrayBuffer());
  const check = validateProfilePicture(bytes);
  if (!check.ok) return NextResponse.json({ error:check.error }, { status:400 });
  const updated = await prisma.user.update({ where:{id:user.id}, data:{
    profilePicture: Buffer.from(bytes), profilePictureType: check.type, profilePictureUpdatedAt: new Date(),
  }, select:{profilePictureUpdatedAt:true} });
  return NextResponse.json({ ok:true, updatedAt: updated.profilePictureUpdatedAt?.toISOString() });
}
export async function DELETE() {
  const user = await getCurrentUser();
  if (!user || !prisma) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  await prisma.user.update({ where:{id:user.id}, data:{profilePicture:null,profilePictureType:null,profilePictureUpdatedAt:null} });
  return NextResponse.json({ ok:true });
}
