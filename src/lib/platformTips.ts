/**
 * New-user platform tips: the guided steps that teach a new
 * student how Tech Genius JAMB Practice works.
 *
 * Plain language, features only — no prices and no cost claims
 * anywhere in the tips. Seen/dismissed state is remembered on
 * the device, per account, so the tips show once and never nag;
 * the student can reopen them any time from My Account.
 */

export type PlatformTip = {
  id: string;
  title: string;
  body: string;
  href: string;
  linkLabel: string;
};

export const PLATFORM_TIPS: PlatformTip[] = [
  {
    id: "welcome",
    title: "Welcome — start with your course",
    body: "Pick the course you want to study and we set your JAMB subjects for you: Use of English plus the 3 subjects for that course. You can change your course and subjects later in My Account.",
    href: "/onboarding",
    linkLabel: "Check my course",
  },
  {
    id: "mock",
    title: "Mock exam — sit JAMB before JAMB",
    body: "A full mock is Use of English plus your 3 subjects: 180 questions in 2 hours, scored out of 400, just like the real exam. Submit when you finish and review every answer with explanations.",
    href: "/mock",
    linkLabel: "Open mock exam",
  },
  {
    id: "practice",
    title: "Practice by subject and topic",
    body: "When you want to work on one area, practise a single subject or a single topic. You see the correct answer and explanation as you learn, and your weak topics become clear.",
    href: "/practice",
    linkLabel: "Practise by subject",
  },
  {
    id: "waec",
    title: "WAEC / GCE past questions",
    body: "Preparing for WAEC or GCE too? Pick a subject and a year, take the real past paper timed or untimed, then review your result question by question.",
    href: "/waec",
    linkLabel: "Open WAEC / GCE",
  },
  {
    id: "flashcards",
    title: "Flashcards for quick revision",
    body: "Short on time? Open flashcards by subject and topic, think of your answer, then flip the card to check yourself. Good for bus rides and short breaks.",
    href: "/flashcards",
    linkLabel: "Open flashcards",
  },
  {
    id: "offline",
    title: "Offline packs — practise with no data",
    body: "Download a pack while you are online, then practise anywhere, even with no data. When you come back online, your answers sync to your account by themselves.",
    href: "/offline-packs",
    linkLabel: "Open offline packs",
  },
  {
    id: "chatroom",
    title: "Chatroom and Inbox — study with others",
    body: "Talk with other students in the public chatroom, join a private room with a room code, or use Inbox to add friends and message them directly. Be kind — no spam.",
    href: "/chatroom",
    linkLabel: "Open chatroom",
  },
  {
    id: "parent-centre",
    title: "Parent link, centre and My Account",
    body: "In My Account you can share a parent link so your parent or guardian can follow your progress, join your tutorial centre with its join code, and see your scores and study streak.",
    href: "/account",
    linkLabel: "Open My Account",
  },
];

/** Storage key: one per account, so a new account on the same
 * phone still gets its own first-time tips. */
export function platformTipsStorageKey(userId: string): string {
  return `tg-platform-tips-v1:${userId}`;
}

export type PlatformTipsState = {
  /** True once the student finished or dismissed the tips. */
  done: boolean;
  /** Step to resume on if they left halfway. */
  step: number;
};

export const PLATFORM_TIPS_FRESH: PlatformTipsState = { done: false, step: 0 };

/** Parse the stored value; anything unreadable means fresh. */
export function parsePlatformTipsState(raw: string | null): PlatformTipsState {
  if (!raw) return { ...PLATFORM_TIPS_FRESH };
  try {
    const parsed = JSON.parse(raw) as Partial<PlatformTipsState>;
    const step =
      typeof parsed.step === "number" && Number.isFinite(parsed.step)
        ? Math.min(Math.max(Math.trunc(parsed.step), 0), PLATFORM_TIPS.length - 1)
        : 0;
    return { done: parsed.done === true, step };
  } catch {
    return { ...PLATFORM_TIPS_FRESH };
  }
}

export function serializePlatformTipsState(state: PlatformTipsState): string {
  return JSON.stringify({
    done: state.done === true,
    step: Math.min(Math.max(Math.trunc(state.step) || 0, 0), PLATFORM_TIPS.length - 1),
  });
}
