import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth";
import { isAdminEmail, verifyAdminKey } from "@/lib/admin";
import { prisma } from "@/lib/prisma";
import { loadAllBanks } from "@/lib/questions";
import { syncAllContactsToResend } from "@/lib/resendAudience";
import { listWaecPapers } from "@/lib/waec";
import { PRACTICE_SUBJECTS } from "@/lib/jamb";
import { getBotStatus, setWelcomeEnabled } from "@/lib/chatBot.server";
import styles from "./page.module.css";

export const metadata: Metadata = { title: "Control", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

const fmtDate = (d: Date) => d.toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short" });
const fmtNaira = (kobo: number) => `₦${(kobo / 100).toLocaleString("en-NG")}`;

export default async function AdminPage({ params, searchParams }: { params: Promise<{ key: string }>; searchParams: Promise<{ sync?: string }> }) {
  const { key } = await params;
  const syncNotice = (await searchParams).sync;
  // Wrong secret address: plain 404, reveals nothing.
  if (!verifyAdminKey(key)) notFound();
  const user = await getCurrentUser();
  if (!user) redirect(`/signin?next=${encodeURIComponent(`/control/${key}`)}`);
  // Right address, wrong account: also 404.
  if (!isAdminEmail(user.email)) notFound();
  if (!prisma) return <main className={styles.wrap}><p>Database not set up.</p></main>;
  const db = prisma;
  const now = new Date();
  const since7 = new Date(now.getTime() - 7 * 864e5);

  async function setReportStatus(formData: FormData) {
    "use server";
    const me = await getCurrentUser();
    if (!me || !isAdminEmail(me.email) || !prisma) return;
    const id = String(formData.get("id") ?? "");
    const status = String(formData.get("status") ?? "");
    if (!id || !["open", "reviewed", "dismissed"].includes(status)) return;
    await prisma.questionReport.update({ where: { id }, data: { status, reviewedAt: status === "open" ? null : new Date() } });
    revalidatePath(`/control/${key}`);
  }

  async function moderateChat(formData: FormData) {
    "use server";
    const me = await getCurrentUser();
    if (!me || !isAdminEmail(me.email) || !prisma) return;
    const messageId = String(formData.get("messageId") ?? "");
    const action = String(formData.get("action") ?? "");
    if (!messageId) return;
    if (action === "delete") {
      await prisma.chatMessage.update({ where: { id: messageId }, data: { deletedAt: new Date() } });
      // A deleted message cannot stay pinned.
      await prisma.chatPin.deleteMany({ where: { messageId } }).catch(() => {});
      await prisma.chatReport.updateMany({ where: { messageId, status: "open" }, data: { status: "reviewed" } });
    } else if (action === "dismiss") {
      await prisma.chatReport.updateMany({ where: { messageId, status: "open" }, data: { status: "dismissed" } });
    }
    revalidatePath(`/control/${key}`);
  }

  async function banChat(formData: FormData) {
    "use server";
    const me = await getCurrentUser();
    if (!me || !isAdminEmail(me.email) || !prisma) return;
    const userId = String(formData.get("userId") ?? "");
    const action = String(formData.get("action") ?? "");
    if (!userId) return;
    if (action === "unban") {
      await prisma.chatBan.deleteMany({ where: { userId } });
    } else if (action === "ban") {
      const target = await prisma.user.findUnique({ where: { id: userId }, select: { email: true } });
      // Admin accounts cannot be banned, and never ban yourself.
      if (!target || target.email === me.email || isAdminEmail(target.email) || target.email === "bot@techgeniusjambpractice.com") return;
      const reason = String(formData.get("reason") ?? "").replace(/\s+/g, " ").trim().slice(0, 300) || null;
      await prisma.chatBan.upsert({
        where: { userId },
        create: { userId, reason, bannedById: me.id },
        update: { reason, bannedById: me.id },
      });
    }
    revalidatePath(`/control/${key}`);
  }

  async function saveAnnouncement(formData: FormData) {
    "use server";
    const me = await getCurrentUser();
    if (!me || !isAdminEmail(me.email) || !prisma) return;
    const action = String(formData.get("action") ?? "");
    if (action === "remove") {
      await prisma.chatAnnouncement.deleteMany({ where: { id: "chatroom" } });
    } else {
      const body = String(formData.get("body") ?? "").replace(/\s+/g, " ").trim().slice(0, 500);
      if (!body) return;
      await prisma.chatAnnouncement.upsert({
        where: { id: "chatroom" },
        create: { id: "chatroom", body, updatedById: me.id },
        update: { body, updatedById: me.id },
      });
    }
    revalidatePath(`/control/${key}`);
  }

  async function controlBot(formData: FormData) {
    "use server";
    const me = await getCurrentUser();
    if (!me || !isAdminEmail(me.email) || !prisma) return;
    const action = String(formData.get("action") ?? "");
    if (action === "on") await setWelcomeEnabled(true);
    else if (action === "off") await setWelcomeEnabled(false);
    revalidatePath(`/control/${key}`);
  }

  async function syncAllToResend() {
    "use server";
    const me = await getCurrentUser();
    if (!me || !isAdminEmail(me.email) || !prisma) return;
    const all = await prisma.user.findMany({
      where: { emailVerified: true },
      select: { email: true, name: true },
      orderBy: { createdAt: "asc" },
    });
    const r = await syncAllContactsToResend(all);
    redirect(`/control/${key}?sync=${encodeURIComponent(`${r.synced} added, ${r.exists} already in Resend, ${r.failed} failed, of ${r.total} verified users`)}#users`);
  }

  const [userCount, newUsers7, activeSubs, paidAgg, openFlags, attemptCount,
    users, payments, subscriptions, flags, chatReports, chatMessages, chatAnnouncement, chatBans, botStatus, banks1, banks2, waecPapers] = await Promise.all([
    db.user.count(),
    db.user.count({ where: { createdAt: { gte: since7 } } }),
    db.subscription.count({ where: { endsAt: { gt: now } } }),
    db.payment.aggregate({ where: { status: "success" }, _sum: { amountKobo: true }, _count: true }),
    db.questionReport.count({ where: { status: "open" } }),
    db.attempt.count(),
    db.user.findMany({ orderBy: { createdAt: "desc" }, take: 50, select: { id: true, name: true, email: true, course: true, emailVerified: true, utmSource: true, utmCampaign: true, createdAt: true, subscriptions: { select: { endsAt: true }, orderBy: { endsAt: "desc" }, take: 1 } } }),
    db.payment.findMany({ orderBy: { createdAt: "desc" }, take: 50, select: { id: true, amountKobo: true, status: true, reference: true, paidAt: true, createdAt: true, user: { select: { name: true, email: true } } } }),
    db.subscription.findMany({ orderBy: { endsAt: "desc" }, take: 50, include: { user: { select: { name: true, email: true } } } }),
    db.questionReport.findMany({ orderBy: [{ status: "asc" }, { createdAt: "desc" }], take: 100, include: { user: { select: { name: true, email: true } } } }),
    db.chatReport.findMany({ where: { status: "open" }, orderBy: { createdAt: "desc" }, take: 100, select: { id: true, messageId: true, createdAt: true, reporter: { select: { name: true, email: true } }, message: { select: { body: true, imageType: true, fileName: true, createdAt: true, room: { select: { name: true, kind: true } }, user: { select: { id: true, name: true, email: true } } } } } }).catch(() => []),
    db.chatMessage.findMany({ where: { deletedAt: null }, orderBy: { createdAt: "desc" }, take: 50, select: { id: true, body: true, imageType: true, fileName: true, isBot: true, createdAt: true, room: { select: { name: true, kind: true } }, user: { select: { id: true, name: true, email: true } } } }).catch(() => []),
    db.chatAnnouncement.findUnique({ where: { id: "chatroom" } }).catch(() => null),
    db.chatBan.findMany({ orderBy: { createdAt: "desc" }, take: 100, select: { userId: true, reason: true, createdAt: true, user: { select: { name: true, email: true } } } }).catch(() => []),
    getBotStatus(),
    loadAllBanks(1).catch(() => null),
    loadAllBanks(2).catch(() => null),
    listWaecPapers().catch(() => []),
  ]);
  const jambCount = (banks: Record<string, unknown[]> | null) =>
    banks ? Object.values(banks).reduce((n, qs) => n + qs.length, 0) : 0;
  const waecSubjects = new Set(waecPapers.map((p) => p.subjectSlug)).size;

  const stats: [string, string][] = [
    ["Registered users", String(userCount)],
    ["New users (7 days)", String(newUsers7)],
    ["Active subscriptions", String(activeSubs)],
    ["Successful payments", String(paidAgg._count)],
    ["Revenue (successful)", fmtNaira(paidAgg._sum.amountKobo ?? 0)],
    ["Open flagged questions", String(openFlags)],
    ["Finished attempts", String(attemptCount)],
  ];
  const sections = ["Overview", "Flagged", "Chat", "Users", "Payments", "Subscriptions", "Content"];

  return (
    <main className={styles.wrap}>
      <header className={styles.hero}>
        <p className={styles.eyebrow}>Tech Genius · Private control</p>
        <h1>Site admin</h1>
        <p>Signed in as {user.email}. This page is hidden: no public links, not indexed, admin account only.</p>
        <nav className={styles.nav}>{sections.map((s) => <a key={s} href={`#${s.toLowerCase()}`}>{s}{s === "Flagged" && openFlags ? ` (${openFlags})` : ""}{s === "Chat" && chatReports.length ? ` (${chatReports.length})` : ""}</a>)}</nav>
      </header>

      <section id="overview" className={styles.card}>
        <h2>Overview</h2>
        <div className={styles.stats}>{stats.map(([k, v]) => <div key={k} className={styles.stat}><span>{k}</span><strong>{v}</strong></div>)}</div>
      </section>

      <section id="flagged" className={styles.card}>
        <h2>Flagged questions {openFlags ? `· ${openFlags} open` : ""}</h2>
        <p className={styles.muted}>You also get an email alert for every new flag. Marking reviewed/dismissed here only updates this queue — it never hides a question by itself.</p>
        {flags.length === 0 ? <p className={styles.muted}>No flagged questions yet.</p> : flags.map((f) => (
          <article key={f.id} className={styles.row}>
            <div>
              <strong>{f.subject} · {f.questionId}{f.batch ? ` · set ${f.batch}` : ""}</strong>
              <span className={f.status === "open" ? styles.badgeOpen : styles.badge}>{f.status}</span>
              <p>{f.reason}{f.note ? ` — “${f.note}”` : ""}</p>
              {f.stemSnapshot && <p className={styles.muted}>{f.stemSnapshot}</p>}
              <p className={styles.muted}>{f.user.name} ({f.user.email}) · {fmtDate(f.createdAt)}</p>
            </div>
            <form action={setReportStatus} className={styles.actions}>
              <input type="hidden" name="id" value={f.id} />
              {f.status === "open" ? <>
                <button name="status" value="reviewed">Mark reviewed</button>
                <button name="status" value="dismissed">Dismiss</button>
              </> : <button name="status" value="open">Reopen</button>}
            </form>
          </article>
        ))}
      </section>

      <section id="chat" className={styles.card}>
        <h2>Chatroom {chatReports.length ? `· ${chatReports.length} open report${chatReports.length === 1 ? "" : "s"}` : ""}</h2>
        <p className={styles.muted}>Reported messages first. Delete removes a message for every student; dismiss keeps it and closes the reports.</p>
        <h3>Chatroom announcement</h3>
        {chatAnnouncement ? <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}><strong>Announcement:</strong> {chatAnnouncement.body}</p> : <p className={styles.muted}>No announcement is showing at the top of the chatroom.</p>}
        <form action={saveAnnouncement} className={styles.actions}>
          <textarea name="body" maxLength={5000} rows={4} placeholder="Write a chatroom announcement… (lengthy is fine, up to 5,000 characters)" style={{ minWidth: 280, width: "100%" }} />
          <button name="action" value="save">Publish announcement</button>
          {chatAnnouncement && <button name="action" value="remove">Remove announcement</button>}
        </form>
        <h3>Tech Genius Bot</h3>
        <p className={styles.muted}>
          Welcome-only bot: it welcomes a member who drops their first-ever
          chatroom message, once per user. Status: {botStatus.welcomeEnabled ? "On" : "Off"}.
        </p>
        <form action={controlBot} className={styles.actions}>
          {botStatus.welcomeEnabled
            ? <button name="action" value="off">Turn off</button>
            : <button name="action" value="on">Turn on</button>}
        </form>
        <h3>Banned from posting ({chatBans.length})</h3>
        <p className={styles.muted}>Banned students can still read the chatroom and report messages, but cannot post or upload images. Banning does not delete their past messages.</p>
        {chatBans.length === 0 ? <p className={styles.muted}>No students are banned from posting.</p> : chatBans.map((b) => (
          <article key={b.userId} className={styles.row}>
            <div>
              <strong>{b.user.name}</strong><span className={styles.badgeOpen}>banned</span>
              <p className={styles.muted}>{b.user.email} · banned {fmtDate(b.createdAt)}{b.reason ? ` · Reason: ${b.reason}` : ""}</p>
            </div>
            <form action={banChat} className={styles.actions}>
              <input type="hidden" name="userId" value={b.userId} />
              <button name="action" value="unban">Unban</button>
            </form>
          </article>
        ))}
        {chatReports.length === 0 ? <p className={styles.muted}>No open chat reports.</p> : chatReports.map((r) => (
          <article key={r.id} className={styles.row}>
            <div>
              <strong>{r.message.user.name}</strong><span className={styles.badgeOpen}>reported</span>
              <span className={styles.badgeOpen}>{r.message.room ? (r.message.room.kind === "dm" ? "Direct message" : `Private room: ${r.message.room.name}`) : "Public chatroom"}</span>
              {r.message.fileName && <p>File: {r.message.fileName}</p>}
              {r.message.body && <p>“{r.message.body}”</p>}
              {r.message.imageType && <p><a href={`/api/chat/${r.messageId}/image`} target="_blank" rel="noreferrer"><img src={`/api/chat/${r.messageId}/image`} alt="Reported chat image" style={{ maxWidth: 220, borderRadius: 12 }} /></a></p>}
              <p className={styles.muted}>By {r.message.user.email} · {fmtDate(r.message.createdAt)} · reported by {r.reporter.name} ({r.reporter.email})</p>
            </div>
            <form action={moderateChat} className={styles.actions}>
              <input type="hidden" name="messageId" value={r.messageId} />
              <button name="action" value="delete">Delete message</button>
              <button name="action" value="dismiss">Dismiss report</button>
            </form>
            {!isAdminEmail(r.message.user.email) && r.message.user.email !== "bot@techgeniusjambpractice.com" && (
              <form action={banChat} className={styles.actions}>
                <input type="hidden" name="userId" value={r.message.user.id} />
                <input name="reason" maxLength={300} placeholder="Ban reason (optional)" />
                <button name="action" value="ban">Ban from posting</button>
              </form>
            )}
          </article>
        ))}
        <h3>Latest messages</h3>
        {chatMessages.length === 0 ? <p className={styles.muted}>No chat messages yet.</p> : chatMessages.map((m) => (
          <article key={m.id} className={styles.row}>
            <div>
              <strong>{m.user.name}</strong>{m.isBot && <span className={styles.badgeOpen}>BOT</span>}
              <span className={styles.badgeOpen}>{m.room ? (m.room.kind === "dm" ? "Direct message" : `Private room: ${m.room.name}`) : "Public"}</span>
              {m.fileName && <p>File: {m.fileName}</p>}
              {m.body && <p>“{m.body}”</p>}
              {m.imageType && <p><a href={`/api/chat/${m.id}/image`} target="_blank" rel="noreferrer"><img src={`/api/chat/${m.id}/image`} alt="Chat image" style={{ maxWidth: 220, borderRadius: 12 }} /></a></p>}
              <p className={styles.muted}>{m.user.email} · {fmtDate(m.createdAt)}</p>
            </div>
            <form action={moderateChat} className={styles.actions}>
              <input type="hidden" name="messageId" value={m.id} />
              <button name="action" value="delete">Delete</button>
            </form>
            {!isAdminEmail(m.user.email) && !m.isBot && (
              <form action={banChat} className={styles.actions}>
                <input type="hidden" name="userId" value={m.user.id} />
                <input name="reason" maxLength={300} placeholder="Ban reason (optional)" />
                <button name="action" value="ban">Ban from posting</button>
              </form>
            )}
          </article>
        ))}
      </section>

      <section id="users" className={styles.card}>
        <h2>Users <span className={styles.muted}>(latest 50 of {userCount})</span></h2>
        <p className={styles.muted}>Every verified registration is added to the Resend audience automatically. Use these to reconcile older accounts: download every registered email, or sync all verified users into Resend in one tap.</p>
        {syncNotice && <p className={styles.muted}><strong>Resend sync:</strong> {syncNotice}.</p>}
        <div className={styles.actions}>
          <a href={`/control/${key}/export`}><button type="button">Download all emails (CSV)</button></a>
          <form action={syncAllToResend}><button type="submit">Sync all verified users to Resend</button></form>
        </div>
        {users.map((u) => {
          const ends = u.subscriptions[0]?.endsAt;
          const active = ends && ends > now;
          return <article key={u.id} className={styles.row}><div>
            <strong>{u.name}</strong><span className={active ? styles.badgeOpen : styles.badge}>{active ? "subscribed" : "free"}</span>
            <p className={styles.muted}>{u.email} · {u.course?.trim() ? u.course : "Not set"} · {u.emailVerified ? "email verified" : "email not verified"}</p>
            <p className={styles.muted}>Joined {fmtDate(u.createdAt)}{u.utmSource ? ` · via ${u.utmSource}${u.utmCampaign ? ` / ${u.utmCampaign}` : ""}` : ""}{ends ? ` · subscription ends ${fmtDate(ends)}` : ""}</p>
          </div></article>;
        })}
      </section>

      <section id="payments" className={styles.card}>
        <h2>Payments <span className={styles.muted}>(latest 50)</span></h2>
        {payments.length === 0 ? <p className={styles.muted}>No payments yet.</p> : payments.map((p) => (
          <article key={p.id} className={styles.row}><div>
            <strong>{fmtNaira(p.amountKobo)}</strong><span className={p.status === "success" ? styles.badgeOpen : styles.badge}>{p.status}</span>
            <p className={styles.muted}>{p.user.name} ({p.user.email}) · {fmtDate(p.paidAt ?? p.createdAt)} · ref {p.reference}</p>
          </div></article>
        ))}
      </section>

      <section id="subscriptions" className={styles.card}>
        <h2>Subscriptions <span className={styles.muted}>({activeSubs} active)</span></h2>
        {subscriptions.length === 0 ? <p className={styles.muted}>No subscriptions yet.</p> : subscriptions.map((s) => (
          <article key={s.id} className={styles.row}><div>
            <strong>{s.user.name}</strong><span className={s.endsAt > now ? styles.badgeOpen : styles.badge}>{s.endsAt > now ? "active" : "expired"}</span>
            <p className={styles.muted}>{s.user.email} · {fmtDate(s.startsAt)} → {fmtDate(s.endsAt)}</p>
          </div></article>
        ))}
      </section>

      <section id="content" className={styles.card}>
        <h2>Content</h2>
        <div className={styles.stats}>
          <div className={styles.stat}><span>JAMB subjects</span><strong>{PRACTICE_SUBJECTS.length}</strong></div>
          <div className={styles.stat}><span>JAMB questions (set 1)</span><strong>{jambCount(banks1)}</strong></div>
          <div className={styles.stat}><span>JAMB questions (set 2)</span><strong>{jambCount(banks2)}</strong></div>
          <div className={styles.stat}><span>WAEC/GCE papers</span><strong>{waecPapers.length}</strong></div>
          <div className={styles.stat}><span>WAEC/GCE subjects</span><strong>{waecSubjects}</strong></div>
          <div className={styles.stat}><span>WAEC/GCE questions</span><strong>{waecPapers.reduce((n, p) => n + p.totalQuestions, 0)}</strong></div>
        </div>
      </section>
    </main>
  );
}
