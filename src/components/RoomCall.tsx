"use client";
import { useCallback, useEffect, useRef, useState } from "react";

/** Group audio/video call inside one private room.
 * WebRTC mesh: every participant connects directly to every
 * other (max 8 video / 12 audio). The server relays
 * signaling only; no recording. STUN only — no TURN server,
 * so a small share of strict networks may fail to connect;
 * the tile shows the connection state honestly. */

type Participant = {
  userId: string; name: string; mine: boolean;
  muted: boolean; cameraOn: boolean; joinedAt: string;
};
type CallState = {
  id: string; kind: string; startedById: string; startedByName: string;
  startedAt: string; participantCount: number;
  participants: Participant[]; joined: boolean;
};
type Signal = { id: number; fromUserId: string; kind: string; payload: string };

const ICE_SERVERS: RTCIceServer[] = [
  { urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] },
];

export default function RoomCall({ roomId, roomAdmin, roomLocked, banned, onNotice }: {
  roomId: string;
  roomAdmin: boolean;
  roomLocked: boolean;
  banned: boolean;
  onNotice: (text: string) => void;
}) {
  const [call, setCall] = useState<CallState | null>(null);
  const [inCall, setInCall] = useState(false);
  const [muted, setMuted] = useState(false);
  const [cameraOn, setCameraOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [speaking, setSpeaking] = useState<Record<string, boolean>>({});
  const [connState, setConnState] = useState<Record<string, string>>({});
  const localStreamRef = useRef<MediaStream | null>(null);
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const peersRef = useRef(new Map<string, RTCPeerConnection>());
  const remoteStreamsRef = useRef(new Map<string, MediaStream>());
  const [, setStreamTick] = useState(0);
  const signalCursorRef = useRef(0);
  const callRef = useRef<CallState | null>(null);
  callRef.current = call;
  const inCallRef = useRef(false);
  inCallRef.current = inCall;
  const myIdRef = useRef<string | null>(null);

  const api = useCallback(async (body: Record<string, unknown>) => {
    const res = await fetch(`/api/chat/rooms/${encodeURIComponent(roomId)}/call`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, data };
  }, [roomId]);

  const sendSignal = useCallback((toUserId: string, kind: string, payload: unknown) => {
    void api({ action: "signal", toUserId, kind, payload: JSON.stringify(payload) });
  }, [api]);

  const closePeer = useCallback((userId: string) => {
    peersRef.current.get(userId)?.close();
    peersRef.current.delete(userId);
    remoteStreamsRef.current.delete(userId);
    setStreamTick((t) => t + 1);
  }, []);

  const createPeer = useCallback((otherId: string, offer: boolean) => {
    const existing = peersRef.current.get(otherId);
    if (existing && existing.connectionState !== "closed") return existing;
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    peersRef.current.set(otherId, pc);
    const local = localStreamRef.current;
    if (local) for (const track of local.getTracks()) pc.addTrack(track, local);
    pc.ontrack = (event) => {
      const stream = event.streams[0] ?? new MediaStream([event.track]);
      remoteStreamsRef.current.set(otherId, stream);
      setStreamTick((t) => t + 1);
      watchSpeaking(otherId, stream);
    };
    pc.onicecandidate = (event) => {
      if (event.candidate) sendSignal(otherId, "ice", event.candidate.toJSON());
    };
    pc.onconnectionstatechange = () => {
      setConnState((prev) => ({ ...prev, [otherId]: pc.connectionState }));
      if (pc.connectionState === "failed") {
        // One ICE restart attempt from the offering side.
        if (offer) {
          pc.restartIce();
          void pc.createOffer({ iceRestart: true })
            .then((o) => pc.setLocalDescription(o).then(() => sendSignal(otherId, "offer", o)))
            .catch(() => {});
        }
      }
    };
    if (offer) {
      void pc.createOffer()
        .then((o) => pc.setLocalDescription(o).then(() => sendSignal(otherId, "offer", o)))
        .catch(() => {});
    }
    return pc;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sendSignal]);

  function watchSpeaking(userId: string, stream: MediaStream) {
    try {
      const ctx = new AudioContext();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      source.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      const tick = () => {
        if (!remoteStreamsRef.current.has(userId)) { void ctx.close().catch(() => {}); return; }
        analyser.getByteFrequencyData(data);
        const level = data.reduce((a, b) => a + b, 0) / data.length;
        setSpeaking((prev) => prev[userId] === level > 12 ? prev : { ...prev, [userId]: level > 12 });
        setTimeout(tick, 300);
      };
      tick();
    } catch { /* speaking ring is a nicety, never block the call */ }
  }

  const handleSignal = useCallback(async (signal: Signal) => {
    if (!inCallRef.current) return;
    const payload = JSON.parse(signal.payload) as RTCSessionDescriptionInit & RTCIceCandidateInit;
    if (signal.kind === "offer") {
      const pc = createPeer(signal.fromUserId, false);
      await pc.setRemoteDescription(payload).catch(() => {});
      const answer = await pc.createAnswer().catch(() => null);
      if (answer) {
        await pc.setLocalDescription(answer).catch(() => {});
        sendSignal(signal.fromUserId, "answer", answer);
      }
    } else if (signal.kind === "answer") {
      const pc = peersRef.current.get(signal.fromUserId);
      if (pc) await pc.setRemoteDescription(payload).catch(() => {});
    } else if (signal.kind === "ice") {
      const pc = peersRef.current.get(signal.fromUserId) ?? createPeer(signal.fromUserId, false);
      await pc.addIceCandidate(payload).catch(() => {});
    }
  }, [createPeer, sendSignal]);

  const poll = useCallback(async () => {
    try {
      const res = await fetch(
        `/api/chat/rooms/${encodeURIComponent(roomId)}/call?since=${signalCursorRef.current}`,
        { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return;
      const next: CallState | null = data.call ?? null;
      setCall(next);
      const me = next?.participants.find((p) => p.mine);
      if (me) myIdRef.current = me.userId;
      if (inCallRef.current) {
        if (!next || !next.joined) { teardown(); onNotice("The call has ended."); return; }
        // Offer to participants we have no peer for yet. The
        // later joiner offers, so exactly one side offers:
        // offer only to people who joined before me.
        const myJoinedAt = me?.joinedAt ?? "";
        for (const p of next.participants) {
          if (p.mine) continue;
          if (!peersRef.current.has(p.userId) && p.joinedAt < myJoinedAt)
            createPeer(p.userId, true);
        }
        for (const userId of [...peersRef.current.keys()]) {
          if (!next.participants.some((p) => p.userId === userId)) closePeer(userId);
        }
        for (const signal of (data.signals ?? []) as Signal[]) {
          signalCursorRef.current = Math.max(signalCursorRef.current, signal.id);
          void handleSignal(signal);
        }
      }
    } catch { /* next poll retries */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId, createPeer, closePeer, handleSignal]);

  useEffect(() => {
    void poll();
    const t = setInterval(() => { if (!document.hidden || inCallRef.current) void poll(); },
      inCall ? 1000 : 3000);
    return () => clearInterval(t);
  }, [poll, inCall]);

  useEffect(() => {
    if (!inCall) return;
    const t = setInterval(() => {
      void api({ action: "heartbeat", muted, cameraOn });
    }, 5000);
    void api({ action: "heartbeat", muted, cameraOn });
    return () => clearInterval(t);
  }, [inCall, muted, cameraOn, api]);

  function teardown() {
    for (const pc of peersRef.current.values()) pc.close();
    peersRef.current.clear();
    remoteStreamsRef.current.clear();
    localStreamRef.current?.getTracks().forEach((t) => t.stop());
    localStreamRef.current = null;
    setInCall(false); setMuted(false); setCameraOn(false);
    setSpeaking({}); setConnState({});
  }

  async function joinMedia(kind: string): Promise<boolean> {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: kind === "video" ? { width: { ideal: 640 }, height: { ideal: 480 } } : false,
      });
      localStreamRef.current = stream;
      setCameraOn(kind === "video");
      setMuted(false);
      if (localVideoRef.current) localVideoRef.current.srcObject = stream;
      return true;
    } catch {
      onNotice(kind === "video"
        ? "Camera/microphone permission was not given. Allow it in your browser settings, then join again."
        : "Microphone permission was not given. Allow it in your browser settings, then join again.");
      return false;
    }
  }

  async function start(kind: "audio" | "video") {
    if (busy) return;
    setBusy(true);
    const { ok, data } = await api({ action: "start", kind });
    if (!ok) { onNotice(data.error ?? "Could not start the call."); setBusy(false); return; }
    if (data.alreadyActive) {
      setCall(data.call);
      onNotice("A call is already running in this room — join it below.");
      setBusy(false);
      return;
    }
    setCall(data.call);
    if (await joinMedia(kind)) setInCall(true);
    else await api({ action: "leave" });
    setBusy(false);
    void poll();
  }

  async function join() {
    if (busy || !call) return;
    setBusy(true);
    const { ok, data } = await api({ action: "join" });
    if (!ok) { onNotice(data.error ?? "Could not join the call."); setBusy(false); return; }
    setCall(data.call);
    if (await joinMedia(call.kind)) setInCall(true);
    else await api({ action: "leave" });
    setBusy(false);
    void poll();
  }

  async function leave() {
    teardown();
    await api({ action: "leave" });
    void poll();
  }

  async function endForAll() {
    if (!window.confirm("End this call for everyone?")) return;
    teardown();
    const { ok, data } = await api({ action: "end" });
    if (!ok) onNotice(data.error ?? "Could not end the call.");
    else onNotice("Call ended for everyone.");
    void poll();
  }

  function toggleMute() {
    const next = !muted;
    localStreamRef.current?.getAudioTracks().forEach((t) => { t.enabled = !next; });
    setMuted(next);
  }

  async function toggleCamera() {
    const local = localStreamRef.current;
    if (!local) return;
    if (cameraOn) {
      local.getVideoTracks().forEach((t) => { t.enabled = false; });
      setCameraOn(false);
      return;
    }
    let track = local.getVideoTracks()[0];
    if (!track) {
      try {
        const cam = await navigator.mediaDevices.getUserMedia({ video: true });
        track = cam.getVideoTracks()[0];
        local.addTrack(track);
        for (const pc of peersRef.current.values()) pc.addTrack(track, local);
        // Renegotiate so peers receive the new camera track.
        for (const [userId, pc] of peersRef.current) {
          const offer = await pc.createOffer().catch(() => null);
          if (offer) {
            await pc.setLocalDescription(offer).catch(() => {});
            sendSignal(userId, "offer", offer);
          }
        }
      } catch {
        onNotice("Camera permission was not given. Allow it in your browser settings.");
        return;
      }
    }
    track.enabled = true;
    setCameraOn(true);
    if (localVideoRef.current) localVideoRef.current.srcObject = local;
  }

  const canStart = !banned && (!roomLocked || roomAdmin);
  const cap = call?.kind === "video" ? 8 : 12;

  if (!call && !inCall) {
    return (
      <div className="mt-2 flex flex-wrap gap-2">
        <button onClick={() => start("audio")} disabled={busy || !canStart}
          className="btn btn-sm bg-emerald-600 text-white disabled:opacity-50">
          Start audio call
        </button>
        <button onClick={() => start("video")} disabled={busy || !canStart}
          className="btn btn-sm bg-tg-blue text-white disabled:opacity-50">
          Start video call
        </button>
        {roomLocked && !roomAdmin && (
          <span className="text-[11px] font-semibold text-amber-700">
            Locked group: only admins can start a call.
          </span>
        )}
      </div>
    );
  }

  return (
    <div className="mt-2 rounded-2xl bg-slate-900 p-3 text-white">
      <div className="flex flex-wrap items-center gap-2">
        <span className="flex h-2.5 w-2.5 animate-pulse rounded-full bg-red-500" aria-hidden />
        <span className="min-w-0 flex-1 truncate text-sm font-extrabold">
          {call?.kind === "video" ? "Video call" : "Audio call"} · started by {call?.startedByName}
        </span>
        <span className="text-[11px] font-semibold text-white/70">
          {call?.participantCount ?? 0}/{cap} in call
        </span>
      </div>
      {!inCall && call && (
        <button onClick={join} disabled={busy || banned}
          className="btn btn-primary btn-sm mt-2 disabled:opacity-50">
          {busy ? "Joining…" : `Join ${call.kind} call`}
        </button>
      )}
      {inCall && call && (
        <>
          <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
            <div className={`relative overflow-hidden rounded-xl bg-slate-800 ${speaking.self ? "ring-2 ring-emerald-400" : ""}`}>
              <video ref={localVideoRef} autoPlay muted playsInline
                className={`aspect-video w-full object-cover ${cameraOn ? "" : "hidden"}`} />
              {!cameraOn && (
                <div className="flex aspect-video items-center justify-center text-2xl font-extrabold text-white/60">You</div>
              )}
              <span className="absolute bottom-1 left-1 rounded bg-black/60 px-1.5 py-0.5 text-[10px] font-bold">
                You{muted ? " · muted" : ""}
              </span>
            </div>
            {call.participants.filter((p) => !p.mine).map((p) => (
              <RemoteTile key={p.userId} participant={p}
                stream={remoteStreamsRef.current.get(p.userId)}
                speaking={Boolean(speaking[p.userId])}
                state={connState[p.userId]} />
            ))}
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <button onClick={toggleMute} className="btn btn-sm bg-white/15 text-white">
              {muted ? "Unmute" : "Mute"}
            </button>
            <button onClick={toggleCamera} className="btn btn-sm bg-white/15 text-white">
              {cameraOn ? "Camera off" : "Camera on"}
            </button>
            <button onClick={leave} className="btn btn-sm bg-red-600 text-white">Leave call</button>
            {(roomAdmin || call.participants.some((p) => p.mine && p.userId === call.startedById)) && (
              <button onClick={endForAll} className="btn btn-sm bg-red-800 text-white">
                End for everyone
              </button>
            )}
          </div>
          <p className="mt-2 text-[11px] text-white/60">
            Calls use your data — audio uses much less than video. No recording.
          </p>
        </>
      )}
    </div>
  );
}

function RemoteTile({ participant, stream, speaking, state }: {
  participant: Participant;
  stream?: MediaStream;
  speaking: boolean;
  state?: string;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (videoRef.current && stream) videoRef.current.srcObject = stream;
  }, [stream]);
  const hasVideo = participant.cameraOn && stream?.getVideoTracks().some((t) => t.enabled);
  return (
    <div className={`relative overflow-hidden rounded-xl bg-slate-800 ${speaking ? "ring-2 ring-emerald-400" : ""}`}>
      <video ref={videoRef} autoPlay playsInline
        className={`aspect-video w-full object-cover ${hasVideo ? "" : "hidden"}`} />
      {!hasVideo && (
        <div className="flex aspect-video items-center justify-center px-2 text-center text-sm font-extrabold text-white/70">
          {participant.name}
        </div>
      )}
      <span className="absolute bottom-1 left-1 max-w-[90%] truncate rounded bg-black/60 px-1.5 py-0.5 text-[10px] font-bold">
        {participant.name}{participant.muted ? " · muted" : ""}
        {state && state !== "connected" ? ` · ${state}` : ""}
      </span>
    </div>
  );
}
