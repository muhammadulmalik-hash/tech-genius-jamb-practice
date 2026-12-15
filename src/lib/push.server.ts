import {
  createCipheriv, createECDH, createHmac, createPrivateKey, generateKeyPairSync,
  randomBytes, sign as cryptoSign,
} from "node:crypto";
import { prisma } from "@/lib/prisma";
import { base64UrlToBuffer, bufferToBase64Url, isDue, reminderMessage, selectChatPushRecipients, type PushSubscriptionInput } from "@/lib/push";

/**
 * Web Push (RFC 8291 aes128gcm + VAPID) with no extra dependency.
 * The VAPID keypair is generated once and stored in the database
 * (PushConfig singleton), so no VAPID env vars are needed in Vercel.
 */

interface VapidKeys { publicKey: string; privateJwk: string }

export async function getVapidKeys(): Promise<VapidKeys | null> {
  if (!prisma) return null;
  const existing = await prisma.pushConfig.findUnique({ where: { id: 1 } });
  if (existing) return existing;
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const pubJwk = publicKey.export({ format: "jwk" }) as { x: string; y: string };
  const raw = Buffer.concat([
    Buffer.from([4]), base64UrlToBuffer(pubJwk.x), base64UrlToBuffer(pubJwk.y),
  ]);
  try {
    return await prisma.pushConfig.create({
      data: {
        id: 1,
        publicKey: bufferToBase64Url(raw),
        privateJwk: JSON.stringify(privateKey.export({ format: "jwk" })),
      },
    });
  } catch {
    return prisma.pushConfig.findUnique({ where: { id: 1 } });
  }
}

function hkdf(ikm: Buffer, salt: Buffer, info: Buffer, length: number): Buffer {
  const prk = createHmac("sha256", salt).update(ikm).digest();
  const out: Buffer[] = [];
  let t = Buffer.alloc(0);
  for (let i = 1; Buffer.concat(out).length < length; i++) {
    t = createHmac("sha256", prk).update(Buffer.concat([t, info, Buffer.from([i])])).digest();
    out.push(t);
  }
  return Buffer.concat(out).subarray(0, length);
}

function encryptPayload(sub: PushSubscriptionInput, payload: string): Buffer {
  const clientPub = base64UrlToBuffer(sub.keys.p256dh);
  const authSecret = base64UrlToBuffer(sub.keys.auth);
  const ecdh = createECDH("prime256v1");
  const serverPub = ecdh.generateKeys();
  const shared = ecdh.computeSecret(clientPub);
  const keyInfo = Buffer.concat([
    Buffer.from("WebPush: info\0"), clientPub, serverPub,
  ]);
  const ikm = hkdf(shared, authSecret, keyInfo, 32);
  const salt = randomBytes(16);
  const cek = hkdf(ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16);
  const nonce = hkdf(ikm, salt, Buffer.from("Content-Encoding: nonce\0"), 12);
  const cipher = createCipheriv("aes-128-gcm", cek, nonce);
  const ciphertext = Buffer.concat([
    cipher.update(Buffer.concat([Buffer.from(payload), Buffer.from([2])])),
    cipher.final(), cipher.getAuthTag(),
  ]);
  const header = Buffer.alloc(21);
  salt.copy(header, 0);
  header.writeUInt32BE(4096, 16);
  header[20] = serverPub.length;
  return Buffer.concat([header, serverPub, ciphertext]);
}

function vapidAuthorization(endpoint: string, keys: VapidKeys): string {
  const aud = new URL(endpoint).origin;
  const header = bufferToBase64Url(Buffer.from(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = bufferToBase64Url(Buffer.from(JSON.stringify({
    aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600,
    sub: "mailto:techgenius872@gmail.com",
  })));
  const unsigned = `${header}.${claims}`;
  const key = createPrivateKey({ key: JSON.parse(keys.privateJwk), format: "jwk" });
  const signature = cryptoSign("sha256", Buffer.from(unsigned), {
    key, dsaEncoding: "ieee-p1363",
  });
  return `vapid t=${unsigned}.${bufferToBase64Url(signature)}, k=${keys.publicKey}`;
}

/** Send one push. Returns "gone" when the subscription is dead (404/410). */
export async function sendPush(
  sub: PushSubscriptionInput, payload: object, keys: VapidKeys,
): Promise<"ok" | "gone" | "error"> {
  try {
    const res = await fetch(sub.endpoint, {
      method: "POST",
      headers: {
        Authorization: vapidAuthorization(sub.endpoint, keys),
        "Content-Encoding": "aes128gcm",
        "Content-Type": "application/octet-stream",
        TTL: "7200",
        Urgency: "normal",
      },
      body: new Uint8Array(encryptPayload(sub, JSON.stringify(payload))),
    });
    if (res.status === 404 || res.status === 410) return "gone";
    return res.ok || res.status === 201 ? "ok" : "error";
  } catch {
    return "error";
  }
}

/**
 * Send the 2-hourly reminder to every opted-in device that is due.
 * Safe to call often: per-device lastSentAt enforces the 2-hour gap
 * and sensible hours (7am–9pm WAT) are enforced here.
 */
export async function sendDueReminders(now = new Date()) {
  if (!prisma) return { sent: 0, removed: 0, skipped: 0 };
  const keys = await getVapidKeys();
  if (!keys) return { sent: 0, removed: 0, skipped: 0 };
  const subs = await prisma.pushSubscription.findMany({ take: 1000 });
  const message = reminderMessage(now);
  let sent = 0, removed = 0, skipped = 0;
  for (const sub of subs) {
    if (!isDue(sub.lastSentAt, now)) { skipped++; continue; }
    const result = await sendPush(
      { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
      message, keys,
    );
    if (result === "gone") {
      await prisma.pushSubscription.delete({ where: { id: sub.id } }).catch(() => {});
      removed++;
    } else if (result === "ok") {
      await prisma.pushSubscription.update({
        where: { id: sub.id }, data: { lastSentAt: now },
      }).catch(() => {});
      sent++;
    } else skipped++;
  }
  return { sent, removed, skipped };
}

/**
 * Push a chatroom message/announcement to opted-in devices of
 * everyone except the sender. One native Allow enables this
 * and study reminders together (same subscription). Throttled
 * to one chat push per device per 5 minutes unless bypassed
 * (announcements). Best-effort: callers fire this after the
 * message is saved and failures never block posting. Dead
 * subscriptions (404/410) are pruned.
 */
export async function sendChatPush(input: {
  senderId: string;
  payload: { title: string; body: string; url: string; tag: string };
  bypassThrottle?: boolean;
  now?: Date;
  /** Private room: only these members' devices are pushed. */
  recipientUserIds?: string[];
}) {
  if (!prisma) return { sent: 0, removed: 0, skipped: 0 };
  const db = prisma;
  const keys = await getVapidKeys();
  if (!keys) return { sent: 0, removed: 0, skipped: 0 };
  const now = input.now ?? new Date();
  const subs = await db.pushSubscription.findMany({
    where: input.recipientUserIds
      ? { userId: { in: input.recipientUserIds } }
      : { userId: { not: input.senderId } },
    take: 1000,
  }).catch(() => []);
  const recipients = selectChatPushRecipients(subs, input.senderId, now, input.bypassThrottle);
  let sent = 0, removed = 0;
  await Promise.all(recipients.map(async (sub) => {
    const result = await sendPush(
      { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
      input.payload, keys,
    );
    if (result === "gone") {
      await db.pushSubscription.delete({ where: { id: sub.id } }).catch(() => {});
      removed++;
    } else if (result === "ok") {
      await db.pushSubscription.update({
        where: { id: sub.id }, data: { lastChatPushAt: now },
      }).catch(() => {});
      sent++;
    }
  }));
  return { sent, removed, skipped: subs.length - recipients.length };
}
