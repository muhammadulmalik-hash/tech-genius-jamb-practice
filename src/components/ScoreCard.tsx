"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  buildFacebookShareUrl,
  buildScoreCardSvg,
  buildScoreCardUrl,
  buildShareText,
  buildWhatsAppShareUrl,
  formatCardDate,
  scoreBandLine,
  scoreCardFileName,
  type ScoreCardData,
} from "@/lib/scoreCard";

/**
 * Shareable score card on the results page.
 *
 * Mobile fix (2026-12-12): the PNG is drawn directly on a canvas
 * (no SVG -> Image -> canvas step, which failed on the user's
 * Android phone with "The image could not be made") and it is
 * pre-rendered on mount, so Share/Download act inside the tap
 * gesture — Android Chrome refuses navigator.share and downloads
 * that start after a long async gap. Copy falls back to a
 * textarea selection when the Clipboard API is unavailable.
 */

function roundRect(ctx: CanvasRenderingContext2D, x:number,y:number,w:number,h:number,r:number){
  ctx.beginPath();
  ctx.moveTo(x+r,y); ctx.arcTo(x+w,y,x+w,y+h,r); ctx.arcTo(x+w,y+h,x,y+h,r);
  ctx.arcTo(x,y+h,x,y,r); ctx.arcTo(x,y,x+w,y,r); ctx.closePath();
}

async function renderPng(data: ScoreCardData, url: string): Promise<Blob> {
  const W=1080,H=1350;
  const canvas=document.createElement("canvas"); canvas.width=W; canvas.height=H;
  const ctx=canvas.getContext("2d"); if(!ctx) throw new Error("Canvas unavailable");
  const grad=ctx.createLinearGradient(0,0,W,H);
  grad.addColorStop(0,"#1287e4"); grad.addColorStop(1,"#084e7e");
  ctx.fillStyle=grad; ctx.fillRect(0,0,W,H);
  ctx.fillStyle="rgba(255,255,255,0.08)";
  ctx.beginPath(); ctx.arc(W-80,60,260,0,Math.PI*2); ctx.fill();
  ctx.fillStyle="rgba(255,255,255,0.06)";
  ctx.beginPath(); ctx.arc(40,H-120,220,0,Math.PI*2); ctx.fill();
  const font=(w:number,s:number)=>`${w} ${s}px Arial, Helvetica, sans-serif`;
  ctx.textBaseline="alphabetic";
  ctx.fillStyle="#ffd166"; ctx.font=font(800,44); ctx.fillText("TECH GENIUS",120,150);
  ctx.fillStyle="rgba(255,255,255,0.9)"; ctx.font=font(400,34); ctx.fillText("JAMB Practice",120,205);
  let textX=120;
  if(data.photoDataUrl){
    try{
      const img=await new Promise<HTMLImageElement>((res,rej)=>{const i=new Image();i.onload=()=>res(i);i.onerror=rej;i.src=data.photoDataUrl!;});
      ctx.save(); ctx.beginPath(); ctx.arc(180,300,60,0,Math.PI*2); ctx.clip();
      const side=Math.min(img.width,img.height);
      ctx.drawImage(img,(img.width-side)/2,(img.height-side)/2,side,side,120,240,120,120); ctx.restore();
      ctx.strokeStyle="#ffd166"; ctx.lineWidth=6; ctx.beginPath(); ctx.arc(180,300,60,0,Math.PI*2); ctx.stroke();
      textX=270;
    }catch{ /* photo optional on card */ }
  }
  if(data.username){ ctx.fillStyle="#ffffff"; ctx.font=font(800,46); ctx.fillText(data.username,textX,292); }
  ctx.fillStyle="rgba(255,255,255,0.9)"; ctx.font=font(400,42); ctx.fillText(data.title,textX,data.username?345:320);
  const score=Math.min(data.totalPossible,Math.max(0,Math.round(data.totalScore)));
  ctx.fillStyle="#ffffff"; ctx.font=font(800,230);
  const scoreText=String(score); ctx.fillText(scoreText,120,560);
  const sw=ctx.measureText(scoreText).width;
  ctx.fillStyle="rgba(255,255,255,0.7)"; ctx.font=font(800,90);
  ctx.fillText(` / ${Math.round(data.totalPossible)}`,120+sw,560);
  ctx.fillStyle="#ffd166"; ctx.font=font(700,42);
  ctx.fillText(scoreBandLine(data.totalScore,data.totalPossible),120,645);
  data.subjects.slice(0,4).forEach((s,i)=>{
    const y=760+i*92; const pct=Math.min(100,Math.max(0,Math.round(s.score)));
    ctx.fillStyle="#ffffff"; ctx.font=font(700,40); ctx.textAlign="left";
    ctx.fillText(s.name,120,y);
    ctx.textAlign="right"; ctx.fillText(`${Math.round(s.score)}/100`,W-120,y); ctx.textAlign="left";
    ctx.fillStyle="rgba(255,255,255,0.25)"; roundRect(ctx,120,y+18,W-240,16,8); ctx.fill();
    if(pct>0){ ctx.fillStyle="#ffd166"; roundRect(ctx,120,y+18,Math.max(16,(W-240)*pct/100),16,8); ctx.fill(); }
  });
  ctx.fillStyle="rgba(255,255,255,0.85)"; ctx.font=font(400,34);
  ctx.fillText(formatCardDate(data.date),120,H-150);
  ctx.fillStyle="#ffffff"; ctx.font=font(700,38);
  ctx.fillText(url.replace(/^https?:\/\//,"").split("?")[0],120,H-90);
  return await new Promise<Blob>((resolve,reject)=>{
    if(canvas.toBlob){
      canvas.toBlob(b=>b?resolve(b):reject(new Error("PNG failed")),"image/png");
    } else {
      // Very old browsers: data URL fallback.
      try{
        const bin=atob(canvas.toDataURL("image/png").split(",")[1]);
        const bytes=new Uint8Array(bin.length);
        for(let i=0;i<bin.length;i++) bytes[i]=bin.charCodeAt(i);
        resolve(new Blob([bytes],{type:"image/png"}));
      }catch(e){ reject(e instanceof Error?e:new Error("PNG failed")); }
    }
  });
}

export default function ScoreCard({ data: baseData }: { data: ScoreCardData }) {
  const [identity, setIdentity] = useState<{username?:string;photoDataUrl?:string}>({});
  const data = useMemo(()=>({ ...baseData, ...identity }),[baseData,identity]);
  useEffect(()=>{
    let live=true;
    (async()=>{
      try{
        const res=await fetch("/api/profile"); if(!res.ok) return;
        const profile=await res.json();
        let photoDataUrl:string|undefined;
        if(profile.hasPicture){
          const pic=await fetch(`/api/profile/picture?v=${encodeURIComponent(profile.pictureUpdatedAt||"")}`);
          if(pic.ok){
            const blob=await pic.blob();
            photoDataUrl=await new Promise<string>((res,rej)=>{const r=new FileReader();r.onload=()=>res(String(r.result));r.onerror=rej;r.readAsDataURL(blob);});
          }
        }
        if(live) setIdentity({username:profile.name||undefined,photoDataUrl});
      }catch{ /* card still works without identity */ }
    })();
    return ()=>{live=false;};
  },[]);
  const [notice, setNotice] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const pngRef = useRef<Blob | null>(null);

  const url = useMemo(() => buildScoreCardUrl(), []);
  const text = useMemo(() => buildShareText(data, url), [data, url]);
  const svg = useMemo(() => buildScoreCardSvg(data, url), [data, url]);
  const previewSrc = useMemo(
    () => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`,
    [svg],
  );

  // Pre-render so taps act immediately (gesture preserved).
  useEffect(() => {
    let live = true;
    renderPng(data, url)
      .then((blob) => { if (live) { pngRef.current = blob; setReady(true); } })
      .catch(() => { if (live) setReady(false); });
    return () => { live = false; };
  }, [data, url]);

  async function ensurePng(): Promise<Blob> {
    if (pngRef.current) return pngRef.current;
    const blob = await renderPng(data, url);
    pngRef.current = blob; setReady(true);
    return blob;
  }

  function share() {
    setNotice(null);
    const png = pngRef.current;
    // Call share synchronously inside the tap when possible.
    try {
      if (png) {
        const file = new File([png], scoreCardFileName(data), { type: "image/png" });
        if (navigator.canShare?.({ files: [file] })) {
          void navigator.share({ files: [file], text, title: "My Tech Genius score" })
            .catch((err) => {
              if (err instanceof DOMException && err.name === "AbortError") return;
              setNotice("Sharing did not work just now — try Download and post the image yourself.");
            });
          return;
        }
      }
      if (navigator.share) {
        void navigator.share({ text, url, title: "My Tech Genius score" })
          .catch((err) => {
            if (err instanceof DOMException && err.name === "AbortError") return;
            setNotice("Sharing did not work just now — use WhatsApp or Download below.");
          });
        return;
      }
      setNotice("Sharing is not supported on this device — use WhatsApp, Facebook or Download below.");
    } catch {
      setNotice("Sharing did not work just now — use WhatsApp or Download below.");
    }
  }

  async function download() {
    setNotice(null);
    try {
      const png = await ensurePng();
      const href = URL.createObjectURL(png);
      const a = document.createElement("a");
      a.href = href;
      a.download = scoreCardFileName(data);
      a.rel = "noopener";
      document.body.appendChild(a);
      a.click();
      a.remove();
      // Revoking immediately can cancel the download on Android.
      window.setTimeout(() => URL.revokeObjectURL(href), 4000);
      setNotice("Image downloading — check your downloads / gallery.");
    } catch {
      setNotice("The image could not be made just now — try again, or screenshot the card.");
    }
  }

  async function copyLink() {
    setNotice(null);
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        throw new Error("no clipboard");
      }
      setNotice("Copied — paste it anywhere to share your score.");
    } catch {
      // Fallback for browsers without Clipboard API permission.
      try {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed"; ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.focus(); ta.select();
        const ok = document.execCommand("copy");
        ta.remove();
        setNotice(ok ? "Copied — paste it anywhere to share your score."
                     : "Copy did not work on this device — use the WhatsApp button.");
      } catch {
        setNotice("Copy did not work on this device — use the WhatsApp button.");
      }
    }
  }

  return (
    <div className="card mt-6">
      <h2 className="section-title">Share your score</h2>
      <p className="mt-2 text-sm text-slate-600">
        Proud of this result? Post your score card on WhatsApp status or Facebook and
        challenge your friends to beat it.
      </p>
      {/* eslint-disable-next-line @next/next/no-img-element -- generated SVG preview */}
      <img
        src={previewSrc}
        alt={`Score card: ${data.totalScore} out of ${data.totalPossible}`}
        className="mx-auto mt-4 w-full max-w-xs rounded-2xl shadow-md"
        width={1080}
        height={1350}
      />
      <div className="mt-4 flex flex-wrap justify-center gap-3">
        <button type="button" className="btn btn-accent" onClick={share}>
          Share card
        </button>
        <a className="btn btn-primary" href={buildWhatsAppShareUrl(text)}>
          WhatsApp
        </a>
        <a
          className="btn btn-secondary"
          href={buildFacebookShareUrl(url, text)}
          target="_blank"
          rel="noopener noreferrer"
        >
          Facebook
        </a>
        <button type="button" className="btn btn-secondary" onClick={copyLink}>
          Copy link
        </button>
        <button type="button" className="btn btn-secondary" onClick={download}>
          Download image
        </button>
      </div>
      {!ready && (
        <p className="mt-3 text-center text-sm text-slate-600" role="status">
          Preparing your card image…
        </p>
      )}
      {notice && (
        <p className="mt-3 text-center text-sm text-slate-600" role="status">
          {notice}
        </p>
      )}
    </div>
  );
}
