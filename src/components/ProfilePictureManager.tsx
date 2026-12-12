"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";

/** Hero avatar: photo replaces initials; upload/change/remove. */
export default function ProfilePictureManager({ initials, name, initialUpdatedAt, className }: {
  initials: string; name: string; initialUpdatedAt: string | null; className?: string;
}) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [updatedAt, setUpdatedAt] = useState(initialUpdatedAt);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  async function onFile(file: File) {
    setNotice(null);
    if (!["image/jpeg","image/png","image/webp"].includes(file.type)) { setNotice("Use a JPG, PNG or WebP picture."); return; }
    if (file.size > 8 * 1024 * 1024) { setNotice("Picture is too large — choose one under 8 MB."); return; }
    setBusy(true);
    try {
      // Centre-crop + resize to 512×512 JPEG on the phone: small
      // upload, consistent premium avatar, strips EXIF metadata.
      const bitmap = await createImageBitmap(file);
      const side = Math.min(bitmap.width, bitmap.height);
      const canvas = document.createElement("canvas"); canvas.width = 512; canvas.height = 512;
      const ctx = canvas.getContext("2d"); if (!ctx) throw new Error("canvas");
      ctx.drawImage(bitmap, (bitmap.width-side)/2, (bitmap.height-side)/2, side, side, 0, 0, 512, 512);
      const blob = await new Promise<Blob>((res, rej) => canvas.toBlob(b => b ? res(b) : rej(new Error("encode")), "image/jpeg", 0.88));
      const form = new FormData(); form.set("picture", blob, "profile.jpg");
      const res = await fetch("/api/profile/picture", { method:"POST", body:form });
      const data = await res.json().catch(()=>({}));
      if (!res.ok) throw new Error(data.error || "Upload failed.");
      setUpdatedAt(data.updatedAt || new Date().toISOString());
      setNotice("Profile picture updated.");
      router.refresh();
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Upload failed — try another picture.");
    } finally { setBusy(false); }
  }
  async function remove() {
    setBusy(true); setNotice(null);
    try {
      const res = await fetch("/api/profile/picture", { method:"DELETE" });
      if (!res.ok) throw new Error("Remove failed.");
      setUpdatedAt(null); setNotice("Profile picture removed."); router.refresh();
    } catch { setNotice("Could not remove it — try again."); }
    finally { setBusy(false); }
  }
  return (
    <div style={{display:"flex",flexDirection:"column",alignItems:"center",gap:".55rem"}}>
      <div className={className} style={{overflow:"hidden",padding:0}} aria-label={updatedAt ? `${name} profile picture` : undefined}>
        {updatedAt ? (
          // eslint-disable-next-line @next/next/no-img-element -- private API image
          <img src={`/api/profile/picture?v=${encodeURIComponent(updatedAt)}`} alt={`${name} profile picture`} style={{width:"100%",height:"100%",objectFit:"cover",display:"block"}} />
        ) : initials}
      </div>
      <input ref={inputRef} type="file" accept="image/jpeg,image/png,image/webp" hidden
        onChange={(e)=>{ const f=e.target.files?.[0]; e.target.value=""; if(f) void onFile(f); }} />
      <div style={{display:"flex",gap:".45rem",flexWrap:"wrap",justifyContent:"center"}}>
        <button type="button" disabled={busy} onClick={()=>inputRef.current?.click()}
          style={{minHeight:44,padding:".55rem .9rem",borderRadius:999,border:"1px solid rgb(255 255 255/.45)",background:"rgb(255 255 255/.16)",color:"#fff",fontWeight:850,backdropFilter:"blur(8px)"}}>
          {busy ? "Working…" : updatedAt ? "Change photo" : "Add photo"}
        </button>
        {updatedAt && <button type="button" disabled={busy} onClick={()=>void remove()}
          style={{minHeight:44,padding:".55rem .9rem",borderRadius:999,border:"1px solid rgb(255 255 255/.3)",background:"transparent",color:"#d8efff",fontWeight:800}}>Remove</button>}
      </div>
      {notice && <p role="status" style={{fontSize:".8rem",color:"#d8efff",textAlign:"center",maxWidth:"11rem"}}>{notice}</p>}
    </div>
  );
}
