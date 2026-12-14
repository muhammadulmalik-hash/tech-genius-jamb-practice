/**
 * Tech Genius Bot: clearly-labelled chatroom bot logic.
 * Pure rules + grounded platform knowledge. The bot is never
 * a fake student: every message carries the BOT label, prompts
 * are features-only (no prices, no "free" claims), plan prices
 * are given only when a student asks, and anything outside
 * this knowledge base gets an honest "not sure" + support.
 */
export const BOT_NAME = "Tech Genius Bot";
export const BOT_USER_ID = "tech-genius-bot";
export const BOT_EMAIL = "bot@techgeniusjambpractice.com";
export const BOT_SESSION_ID = "chatroom";
export const BOT_PROMPT_INTERVAL_MS = 5 * 60_000;
export const BOT_REPLY_DELAY_MS = 4_000;
export const BOT_MAX_PROMPTS_PER_SESSION = 12;
/** Pause prompts after this many with no student message since. */
export const BOT_MAX_UNANSWERED_PROMPTS = 2;
export const BOT_DURATIONS_MINUTES = [30, 60, 120] as const;
export const SUPPORT_EMAIL = "techgenius872@gmail.com";

/** Duration picker: 30/60/120 minutes, or null = until stopped. */
export function validateBotDuration(raw: unknown):
  { ok: true; minutes: number | null } | { ok: false; error: string } {
  if (raw === null || raw === undefined || raw === "until-stopped") return { ok: true, minutes: null };
  const minutes = typeof raw === "string" ? Number(raw) : raw;
  if (typeof minutes !== "number" || !(BOT_DURATIONS_MINUTES as readonly number[]).includes(minutes))
    return { ok: false, error: "Choose 30 minutes, 1 hour, 2 hours, or until stopped." };
  return { ok: true, minutes };
}

export const BOT_OPENING =
  "Hello everyone, I am the Tech Genius Bot — clearly a bot, not a student. " +
  "I will share discussion prompts about practising smarter here. " +
  "Reply to any of my messages, or mention me, to ask anything about the platform.";

export const BOT_CLOSING =
  "That is all for this bot session. Keep practising, help each other, " +
  "and an admin can start another session when needed. — Tech Genius Bot";

export const BOT_PROMPTS: string[] = [
  "Discussion: which subject is giving you the hardest time right now, and what topic inside it? Naming the exact topic is the first step to fixing it.",
  "Mock check: have you sat a full timed mock yet — 180 questions, 2 hours, scored /400? What did the timing teach you about your speed?",
  "Weak-topic talk: check your JAMB level shows your projected score and weakest topic. Which weak topic are you attacking this week?",
  "WAEC/GCE corner: over 200 past papers across 24 subjects are here, timed or untimed. Which subject and year did you practise last?",
  "Offline practice: you can download a practice pack while you have data, then practise without data and sync later. Who has tried an offline pack?",
  "Course choice: typing your aspiring course now brings up suggestions from 281 courses, and your subjects auto-select. Is your course set correctly?",
  "Flashcards: quick flip-and-check revision by subject and topic. Which topic would you turn into flashcards first?",
  "Novel practice: Wounds to Wings has chapter-by-chapter practice here. Which chapter are you on?",
  "Practice by topic: instead of a full subject, you can drill one topic until it clicks. Which topic needs that treatment for you?",
  "Syllabus tracker: seeing which topics you have covered — and which you have not touched — keeps revision honest. What is still untouched for you?",
  "Streaks: small daily practice beats one long cram. How many days in a row have you practised?",
  "Chatroom reminder: be kind, no links, no phone numbers, no spam. Slide a message to reply to it, and report anything wrong so an admin can review it.",
  "Parent link: you can share a read-only progress link so a parent or loved one sees your level and can even activate your subscription for you. Who has shared theirs?",
  "Score card: after a mock you can share your score card. What score are you working towards in your next mock?",
];

/** Next prompt in rotation; never repeats until the list cycles. */
export function botPromptAt(index: number): string {
  return BOT_PROMPTS[((index % BOT_PROMPTS.length) + BOT_PROMPTS.length) % BOT_PROMPTS.length];
}

export type BotSessionState = {
  active: boolean;
  endsAt: Date | null;
  nextPromptAt: Date | null;
  /** A queued reply/welcome is due (welcomes run always). */
  hasDueQueue: boolean;
  lastBotMessageAt: Date | null;
  promptsPosted: number;
  unansweredPrompts: number;
};

/**
 * What the bot should do on this chatroom poll, if anything.
 * Expiry first, then a due helpful reply, then a due prompt.
 * The bot posts at most one message every 10 seconds, prompts
 * cap per session, and prompts pause when students are not
 * responding so they never pile up in an empty room.
 */
export function decideBotAction(
  s: BotSessionState,
  now: Date = new Date(),
): "expire" | "reply" | "prompt" | null {
  const rateOk = !s.lastBotMessageAt ||
    now.getTime() - s.lastBotMessageAt.getTime() >= 10_000;
  if (!s.active) {
    // Welcomes (and replies already queued) still post outside
    // a discussion session; prompts never do.
    return rateOk && s.hasDueQueue ? "reply" : null;
  }
  if (s.endsAt && s.endsAt.getTime() <= now.getTime()) return "expire";
  if (!rateOk) return null;
  if (s.hasDueQueue) return "reply";
  if (
    s.nextPromptAt && s.nextPromptAt.getTime() <= now.getTime() &&
    s.promptsPosted < BOT_MAX_PROMPTS_PER_SESSION &&
    s.unansweredPrompts < BOT_MAX_UNANSWERED_PROMPTS
  ) return "prompt";
  return null;
}

/** A student triggers the bot by replying to it or mentioning it. */
export function mentionsBot(body: string): boolean {
  return /@?tech\s*genius\s*bot\b|@bot\b|\bbot\s*[,?:]/i.test(body) || /^\s*bot\b/i.test(body);
}

/** First-message welcome, once per student ever. */
export function botWelcome(name: string): string {
  const first = name.replace(/\s+/g, " ").trim().split(" ")[0]?.slice(0, 40) || "there";
  return `Welcome to the chatroom, ${first}! I am the Tech Genius Bot. ` +
    "Be kind — no links or phone numbers. Reply to me or tag @TechGeniusBot " +
    "to ask anything about the platform, and check your JAMB level to see " +
    "your projected score and weakest topic.";
}

type Intent = { keys: string[]; answer: string };

const PLANS_ANSWER =
  "The plans are: ₦500 for 7 days, ₦1,500 for 30 days, ₦3,000 for 90 days, " +
  "and ₦10,000 for 365 days. Every plan gives the same full access; only the " +
  "duration differs, and extending stacks the new days onto your remaining time.";

const INTENTS: Intent[] = [
  { keys: ["neco"], answer: "NECO past questions are not available here yet. Papers are being collected, and the NECO section will only launch when there is enough to serve properly. For now, WAEC/GCE past papers (over 200 papers, 24 subjects) and JAMB practice are live." },
  { keys: ["jupeb", "ijmb"], answer: "JUPEB and IJMB are not available here yet. The direction is more exams over time — NECO is being collected first — but I will not claim a date. JAMB and WAEC/GCE practice are live now." },
  { keys: ["play store", "playstore", "download the app", "app store"], answer: "There is no Play Store listing yet. The way to install is from your browser: open the site, then use Install app (Chrome menu) or Add to Home Screen (Safari share menu). The installed app opens your account and downloaded offline packs." },
  { keys: ["centre seat", "center seat", "seats cost", "seat price"], answer: "Centre seats are ₦2,000 per seat for 3 months, minimum 10 seats, in multiples of 10. They are bought only inside the centre dashboard, never in the student plan picker. A student claims a seat with the centre join code." },
  { keys: ["price", "prices", "how much", "cost", "plan", "plans", "subscription fee", "pay"], answer: PLANS_ANSWER },
  { keys: ["gift", "loved one", "someone pay", "pay for me"], answer: "A parent or loved one can activate or extend your subscription for you from your parent progress link — they choose a plan and pay there, no account needed for them, and the access lands on your account." },
  { keys: ["parent"], answer: "Your parent progress link is a read-only summary you choose to share: projected score, weak topics and activity, never your answers. You can revoke it any time, and a loved one can activate or extend your subscription from that same link." },
  { keys: ["centre", "center", "tutorial", "leaderboard"], answer: "Tutorial centres get a dashboard with a join code, paid seats for students, and a leaderboard ranked by latest projected mock score. The owner can lock seat claiming and revoke a seat if the wrong person claims it." },
  { keys: ["free limit", "free start", "how many free", "question 11", "11th", "limit"], answer: "Without a subscription you get 5 free test starts, and in each test you can view and answer up to 10 questions. Viewing an 11th question brings up the subscribe prompt; after subscribing you resume at question 11 with your answers kept. WAEC/GCE has its own separate 5 starts." },
  { keys: ["mock"], answer: "The mock copies the real JAMB format: Use of English plus your 3 subjects, 180 questions, 2 hours, scored /400, with real JAMB past questions. Subjects open one at a time, and leaving the mock auto-submits it, so sit it like the real exam." },
  { keys: ["waec", "gce", "wassce"], answer: "WAEC/GCE past papers here cover over 200 papers across 24 subjects, 2016–2025. Pick a subject and year, choose timed or untimed, answer the whole paper, then review your result. Real past questions only." },
  { keys: ["offline", "without data", "no data"], answer: "Offline packs: while you have data, download a topic or mock pack in the installed app, then practise without data. Your answers sync automatically when data returns. Subscribers can download a full 180-question offline mock. The first download always needs data once." },
  { keys: ["flashcard"], answer: "Flashcards work by subject, then topic: flip a card to reveal the answer and explanation, then mark whether you knew it or are still learning. They are good for quick revision between longer practice sessions." },
  { keys: ["wounds", "novel", "literature text", "reading text"], answer: "Wounds to Wings, the prescribed novel, has a full retelling and chapter-by-chapter practice questions here. It is practice-only — novel questions also appear in the English mock structure." },
  { keys: ["course", "aspiring", "subjects for"], answer: "When you type your aspiring course, suggestions pop up from 281 courses — tap one to pick the exact name, and your JAMB subjects auto-select from that course. You can still type a course that is not listed." },
  { keys: ["weak", "projected", "check your level", "check my level", "my level", "forecast"], answer: "Check your JAMB level gives you a projected score and names your weakest topic, based on your practice. The idea is simple: know your level, then drill the weak topic until it stops costing you marks." },
  { keys: ["syllabus"], answer: "The syllabus tracker shows topics covered against the syllabus, so you can see what you have practised and what you have not touched yet. It helps you revise by coverage, not by guessing." },
  { keys: ["streak"], answer: "Your streak counts consecutive days of practice. Small daily practice beats one long cram — even a short topic drill or flashcards session keeps the habit alive." },
  { keys: ["bookmark", "search question", "report question", "flag"], answer: "You can search questions, bookmark ones to revisit, and report a question that looks wrong — reports go to the admin for review. Bookmarks make a personal revision list from your mistakes." },
  { keys: ["score card", "share my score"], answer: "After a mock, your score card shows your result with your picture and username, ready to download or share. It is a good way to show progress to a parent or your centre." },
  { keys: ["notification", "push", "badge", "red dot"], answer: "The red badge on the Chatroom button counts unread chatroom messages and clears when you open the chatroom. On the installed app, allowing notifications when the phone asks enables study reminders and chatroom message alerts together." },
  { keys: ["chatroom rule", "chat rule", "ban", "report message", "delete message"], answer: "Chatroom rules: be kind, no links, no phone numbers, no spam, one message every 10 seconds. You can delete only your own message; on another student's message you report it, and only an admin can delete it or ban a user from posting." },
  { keys: ["image", "upload", "file", "video", "send document"], answer: "In the chatroom you can upload images only — JPG, PNG or WebP, one per message, up to 2 MB, with an optional caption. Files, documents and video are not allowed." },
  { keys: ["tutor", "teacher", "live class", "lesson", "teach me"], answer: "There are no live human tutors or classes here. This is a practice and coaching platform: real past questions, timed mocks, weak-topic guidance and explanations in practice, so you can prepare at your own pace." },
  { keys: ["guarantee", "admission sure", "pass for sure", "will i pass"], answer: "No platform can honestly guarantee admission or a score. What practice does is show your real level early, fix weak topics, and make the exam format familiar so exam day holds no surprises. The work still decides the result." },
  { keys: ["answer key", "answers only", "correct answers"], answer: "Practice shows correct answers with explanations when you review, so you learn why. There is no separate answer-key download — the learning is in reviewing each question after attempting it." },
  { keys: ["install", "pwa", "home screen"], answer: "To install: open the site in your browser and choose Install app (Chrome menu on Android) or Add to Home Screen (Safari share menu on iPhone). Your account works on phone and computer, and the installed app holds your offline packs." },
  { keys: ["past question", "real question", "subjects", "how many subject"], answer: "Practice uses real JAMB past questions across 26 subjects, in the real format: English plus 3 subjects, 180 questions, 2 hours, scored /400. WAEC/GCE past papers are here too, over 200 papers across 24 subjects." },
  { keys: ["goal", "vision", "benefit", "why tech genius", "about tech genius", "long term", "future"], answer: "The goal is an account-anywhere coaching platform: know your level, fix your weak topics, and practise the real exam format before exam day — on any phone or computer. The direction is more exams over time and schools and centres tracking their students, at a cost students can manage." },
  { keys: ["who are you", "are you a bot", "are you human", "are you a student"], answer: "I am the Tech Genius Bot — clearly a bot, not a student and not a human. An admin starts and stops my sessions, I share discussion prompts, and I answer questions about the platform from what it actually offers." },
  { keys: ["support", "contact", "help me", "complain"], answer: `For anything I cannot answer, contact support at ${SUPPORT_EMAIL}. An admin also reviews reported chatroom messages and flagged questions.` },
  { keys: ["hello", "hi bot", "good morning", "good afternoon", "good evening"], answer: "Hello! I am the Tech Genius Bot. Ask me about mocks, WAEC/GCE papers, offline packs, flashcards, your projected score, courses, or anything else about the platform." },
  { keys: ["thank"], answer: "You are welcome. Keep practising — small daily sessions, weak topics first." },
];

/**
 * Helpful rule-based reply. Returns null when nothing in the
 * knowledge base matches, so the caller can use the honest
 * fallback instead of inventing an answer.
 */
export function botAnswer(question: string): string | null {
  const q = ` ${question.toLowerCase().replace(/\s+/g, " ")} `;
  const matches = (k: string) =>
    k.includes(" ") || k.length > 5 ? q.includes(k) : new RegExp(`\\b${k}`).test(q);
  for (const intent of INTENTS) {
    if (intent.keys.some(matches)) return intent.answer;
  }
  return null;
}

export const BOT_FALLBACK =
  "I am not sure about that, and I will not guess. Ask me about mocks, " +
  "WAEC/GCE papers, offline packs, flashcards, projected score, courses, " +
  `chatroom rules or plans — or contact support at ${SUPPORT_EMAIL}.`;
