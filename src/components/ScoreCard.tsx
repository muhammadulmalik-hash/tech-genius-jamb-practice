"use client";

import { useMemo, useState } from "react";
import {
  buildFacebookShareUrl,
  buildScoreCardSvg,
  buildScoreCardUrl,
  buildShareText,
  buildWhatsAppShareUrl,
  scoreCardFileName,
  type ScoreCardData,
} from "@/lib/scoreCard";

/**
 * Shareable score card (Phase 1, spec §2.11) on the results
 * page: a designed card of the student's own result with
 * WhatsApp / Facebook / copy-link sharing and a PNG download.
 * The image is generated in the browser from SVG — nothing is
 * uploaded, and the card carries no name or email.
 */

/** Rasterise the card SVG to a PNG blob, entirely client-side. */
async function renderPng(svg: string): Promise<Blob> {
  const img = new Image();
  const svgUrl = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  try {
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("Card image failed to load."));
      img.src = svgUrl;
    });
    const canvas = document.createElement("canvas");
    canvas.width = 1080;
    canvas.height = 1350;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas is not available.");
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error("PNG failed."))),
        "image/png",
      ),
    );
  } finally {
    URL.revokeObjectURL(svgUrl);
  }
}

export default function ScoreCard({ data }: { data: ScoreCardData }) {
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const url = useMemo(() => buildScoreCardUrl(), []);
  const text = useMemo(() => buildShareText(data, url), [data, url]);
  const svg = useMemo(() => buildScoreCardSvg(data, url), [data, url]);
  const previewSrc = useMemo(
    () => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`,
    [svg],
  );

  async function share() {
    setNotice(null);
    // Prefer sharing the card image itself where the device
    // supports it (WhatsApp status etc.); fall back to text.
    try {
      setBusy(true);
      const png = await renderPng(svg);
      const file = new File([png], scoreCardFileName(data), { type: "image/png" });
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], text, title: "My Tech Genius score" });
        return;
      }
      if (navigator.share) {
        await navigator.share({ text, url, title: "My Tech Genius score" });
        return;
      }
      setNotice("Sharing is not supported on this device — use WhatsApp, Facebook or Download below.");
    } catch (err) {
      // A cancelled share sheet is not an error worth showing.
      if (err instanceof DOMException && err.name === "AbortError") return;
      setNotice("Sharing did not work just now — try Download and post the image yourself.");
    } finally {
      setBusy(false);
    }
  }

  async function download() {
    setNotice(null);
    try {
      setBusy(true);
      const png = await renderPng(svg);
      const href = URL.createObjectURL(png);
      const a = document.createElement("a");
      a.href = href;
      a.download = scoreCardFileName(data);
      a.click();
      URL.revokeObjectURL(href);
    } catch {
      setNotice("The image could not be made just now — try again, or screenshot the card.");
    } finally {
      setBusy(false);
    }
  }

  async function copyLink() {
    setNotice(null);
    try {
      await navigator.clipboard.writeText(text);
      setNotice("Copied — paste it anywhere to share your score.");
    } catch {
      setNotice("Copy did not work on this device — use the WhatsApp or Facebook button.");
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
        <button type="button" className="btn btn-accent" onClick={share} disabled={busy}>
          Share card
        </button>
        <a
          className="btn btn-primary"
          href={buildWhatsAppShareUrl(text)}
          target="_blank"
          rel="noopener noreferrer"
        >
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
        <button type="button" className="btn btn-secondary" onClick={download} disabled={busy}>
          Download image
        </button>
      </div>
      {notice && (
        <p className="mt-3 text-center text-sm text-slate-600" role="status">
          {notice}
        </p>
      )}
    </div>
  );
}
