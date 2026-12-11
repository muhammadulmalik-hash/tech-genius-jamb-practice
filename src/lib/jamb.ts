/**
 * Tech Genius JAMB Practice — the exam engine.
 *
 * A free JAMB practice platform. No database, no accounts, no
 * payments: the question bank lives as JSON files
 * (data/questions/<subject>.json) and a mock or practice session
 * runs entirely in the student's browser, with results shown
 * instantly and kept only for that session.
 *
 * Real JAMB format: English (compulsory) + any 3 subjects,
 * 180 questions, 2 hours, scored out of 400 — each subject is
 * scored out of 100 (English 60 questions, each other subject
 * 40 questions), so one correct answer is worth 100/60 in
 * English and 100/40 (2.5) in every other subject.
 *
 * All questions are ORIGINAL practice questions written in JAMB
 * style, covering the NERDC syllabus. They are never presented
 * as real past JAMB papers — the site says so plainly.
 */

export type SubjectSlug =
  | "english"
  | "mathematics"
  | "physics"
  | "chemistry"
  | "biology"
  | "economics"
  | "government"
  | "literature"
  | "geography"
  | "principles-of-accounts"
  | "statistics"
  | "agricultural-science"
  | "arabic"
  | "art"
  | "commerce"
  | "computer-studies"
  | "crs"
  | "french"
  | "hausa"
  | "history"
  | "home-economics"
  | "igbo"
  | "islamic-studies"
  | "music"
  | "physical-and-health-education"
  | "yoruba"
  | "wounds-to-wings";

export interface Subject {
  slug: SubjectSlug;
  name: string;
  /** Questions in a full mock for this subject. */
  mockCount: number;
  /** Target size of the full question bank. */
  bankTarget: number;
}

export const SUBJECTS: Subject[] = [
  { slug: "english", name: "Use of English", mockCount: 60, bankTarget: 3000 },
  { slug: "mathematics", name: "Mathematics", mockCount: 40, bankTarget: 3000 },
  { slug: "physics", name: "Physics", mockCount: 40, bankTarget: 3000 },
  { slug: "chemistry", name: "Chemistry", mockCount: 40, bankTarget: 3000 },
  { slug: "biology", name: "Biology", mockCount: 40, bankTarget: 3000 },
  { slug: "economics", name: "Economics", mockCount: 40, bankTarget: 3000 },
  { slug: "government", name: "Government", mockCount: 40, bankTarget: 3000 },
  { slug: "literature", name: "Literature in English", mockCount: 40, bankTarget: 3000 },
  { slug: "geography", name: "Geography", mockCount: 40, bankTarget: 3000 },
  { slug: "principles-of-accounts", name: "Principles of Accounts", mockCount: 40, bankTarget: 3000 },
  { slug: "statistics", name: "Statistics", mockCount: 40, bankTarget: 3000 },
  { slug: "agricultural-science", name: "Agricultural Science", mockCount: 40, bankTarget: 3000 },
  { slug: "arabic", name: "Arabic", mockCount: 40, bankTarget: 3000 },
  { slug: "art", name: "Art", mockCount: 40, bankTarget: 3000 },
  { slug: "commerce", name: "Commerce", mockCount: 40, bankTarget: 3000 },
  { slug: "computer-studies", name: "Computer Studies", mockCount: 40, bankTarget: 3000 },
  { slug: "crs", name: "Christian Religious Studies", mockCount: 40, bankTarget: 3000 },
  { slug: "french", name: "French", mockCount: 40, bankTarget: 3000 },
  { slug: "hausa", name: "Hausa", mockCount: 40, bankTarget: 3000 },
  { slug: "history", name: "History", mockCount: 40, bankTarget: 3000 },
  { slug: "home-economics", name: "Home Economics", mockCount: 40, bankTarget: 3000 },
  { slug: "igbo", name: "Igbo", mockCount: 40, bankTarget: 3000 },
  { slug: "islamic-studies", name: "Islamic Studies", mockCount: 40, bankTarget: 3000 },
  { slug: "music", name: "Music", mockCount: 40, bankTarget: 3000 },
  { slug: "physical-and-health-education", name: "Physical and Health Education", mockCount: 40, bankTarget: 3000 },
  { slug: "yoruba", name: "Yoruba", mockCount: 40, bankTarget: 3000 },
];

export const ENGLISH: Subject = SUBJECTS[0];

export function subjectBySlug(slug: string): Subject | undefined {
  return SUBJECTS.find((s) => s.slug === slug);
}

/**
 * Subjects that exist for practice only — they never appear in a
 * mock exam or in any course's subject list, because the lookups
 * those flows use (subjectBySlug, hasQuestionBank, loadAllBanks)
 * only ever see SUBJECTS.
 *
 * "Wounds to Wings" is the JAMB Use of English novel ("Wounds
 * to Wings: A Journey of Reclamation and Rise" by Samuel
 * Adekoya): students practise it on its own, chapter by
 * chapter, but it is not a JAMB subject, so it must never be
 * picked for a mock or a course combination. mockCount 0 means
 * "never in a mock"; bankTarget 70 is the size of one set — the
 * novel has two sets of 70, and the rotation picks between
 * them. The novel slot in the English mock (10 per group) draws
 * from the English bank's own novel questions, not this bank.
 */
export const PRACTICE_ONLY_SUBJECTS: Subject[] = [
  { slug: "wounds-to-wings", name: "Wounds to Wings", mockCount: 0, bankTarget: 70 },
];

/** Every subject a student may practise, in picker order: Use of
 * English first, then the practice-only subjects (the novel sits
 * right after English), then the other JAMB subjects. */
export const PRACTICE_SUBJECTS: Subject[] = [
  SUBJECTS[0],
  ...PRACTICE_ONLY_SUBJECTS,
  ...SUBJECTS.slice(1),
];

/** Look a subject up for practice — includes practice-only subjects. */
export function practiceSubjectBySlug(slug: string): Subject | undefined {
  return PRACTICE_SUBJECTS.find((s) => s.slug === slug);
}

/** True when a slug is a practice-only subject that must never enter a mock. */
export function isPracticeOnlySubject(slug: string): boolean {
  return PRACTICE_ONLY_SUBJECTS.some((s) => s.slug === slug);
}

/** The story page for the Wounds to Wings novel: students read
 * the retelling there before answering its questions. Only the
 * novel has a story page — every other practice subject starts
 * its session straight from the picker. */
export const WOUNDS_STORY_PATH = "/practice/wounds-to-wings/story";

/** The story page for a subject, or null when the subject has
 * none. Kept explicit (not "every practice-only subject") so a
 * future practice-only subject does not silently gain a story
 * link it has no content for. */
export function storyPathForSubject(slug: string): string | null {
  return slug === "wounds-to-wings" ? WOUNDS_STORY_PATH : null;
}

/** A full JAMB mock: English + exactly 3 other subjects. */
export const MOCK_SUBJECT_COUNT = 3;
/** Questions in a full mock: 60 English + 3 x 40. */
export const MOCK_QUESTION_COUNT = 180;
/**
 * How many groups one question set is split into: 7 groups of 60
 * English / 40 per other subject — 420 English and 280 per other
 * subject per set. Each group covers every topic of its subject,
 * so one group is one complete mock's worth of questions. A
 * student's mocks cycle through the groups in order (see
 * groupForMockIndex), and the shuffle still happens inside the
 * group. Practice-by-subject ignores groups entirely — it still
 * shuffles the whole bank whenever it opens.
 */
export const MOCK_GROUP_COUNT = 7;
/** A full mock runs for 2 hours. */
export const MOCK_DURATION_MIN = 120;
/** Maximum JAMB score: 4 subjects x 100. */
export const MOCK_TOTAL_SCORE = 400;
/** A subject is scored out of 100. */
export const SUBJECT_TOTAL_SCORE = 100;
/**
 * Free answers per test attempt: anyone may answer the first 10
 * questions of a mock or practice session without a subscription.
 * On the 10th answer the test pauses and the subscription is
 * required to continue — see paywallReached. A subscriber is never
 * stopped. An expired subscriber starting a new test gets the same
 * 10 free answers, then must renew.
 */
export const FREE_ANSWERS = 10;

/** True when this student has used the free answers and must subscribe to continue. */
export function paywallReached(answeredCount: number, subscribed: boolean): boolean {
  return !subscribed && answeredCount >= FREE_ANSWERS;
}

/**
 * Whether leaving the page should auto-submit the attempt.
 * Only fires when the timed mock is set to auto-submit on leave,
 * the subscribe prompt is not showing (leaving to subscribe is
 * not leaving the test), and the student has answered at least
 * one question. Leaving a test with nothing answered must not
 * submit it: the pinned session stays and the student resumes
 * it instead, and no review of questions they never answered
 * is shown. The countdown timer is a separate path (it calls
 * finish() directly on timeout) and is not gated here.
 */
export function shouldAutoSubmitOnLeave(
  autoSubmitOnLeave: boolean,
  paywallShowing: boolean,
  answers: (number | null)[],
): boolean {
  return (
    autoSubmitOnLeave &&
    !paywallShowing &&
    answers.some((a) => a !== null)
  );
}

/**
 * Whether this page load is a refresh (reload) of the same
 * page, from the browser's navigation timing entries
 * (`performance.getEntriesByType("navigation")`). The old page
 * cannot tell a refresh from a close while it unloads — both
 * fire the leave handlers — but the new page can: a refresh
 * comes back as a "reload" navigation, so the exam room
 * resumes the saved session then, while a fresh visit (a link,
 * the back button, typing the address) is "navigate" or
 * "back_forward" and the saved session is checked against
 * whether the test was already submitted. Anything unreadable
 * (no entries, an old browser) counts as not a reload — the
 * saved session is then checked the careful way.
 */
export function isReloadNavigation(
  entries: readonly { readonly type: string }[] | null | undefined,
): boolean {
  return entries?.[0]?.type === "reload";
}

/**
 * One practice question, exactly as stored in
 * data/questions/<subject>.json:
 *
 *   [{"id":"eng-001","topic":"Comprehension",
 *     "question":"...","options":["...","...","...","..."],
 *     "answer":0,"explanation":"..."}]
 *
 * `answer` is the 0-based index of the correct option.
 * `explanation` is optional but encouraged — it is shown when the
 * student reviews their answers. `image` is optional too: a source
 * URL for a diagram, map or notation the question depends on
 * (real past questions often do — the bank has no image field of
 * its own, so the URL is served straight from its source for now).
 * A question without one renders exactly as before: no image, no
 * placeholder, nothing image-related at all (see
 * src/components/QuestionImage.tsx). `group` is optional too:
 * which of the set's 7 groups this question belongs to (1–7).
 * Each group covers every topic of its subject, so one group is
 * one mock's worth of questions (60 English, 40 per other
 * subject). A question without a group belongs to no group — a
 * bank with no groups at all behaves exactly as before, the mock
 * drawing from the whole set (see pickMockSectionQuestions).
 * `topic` must match a NERDC syllabus topic for the subject — or, for the practice-only
 * novel subject, a chapter title of "Wounds to Wings".
 */
export interface PracticeQuestion {
  id: string;
  topic: string;
  question: string;
  options: [string, string, string, string];
  answer: number;
  explanation?: string;
  /** Source URL of the diagram/map/notation for this question, when it has one. */
  image?: string;
  /** Which of the set's 7 groups this question belongs to (1–7), when the bank is grouped. */
  group?: number;
}

/** A question inside an assembled exam, tagged with its subject. */
export interface ExamQuestion extends PracticeQuestion {
  subject: SubjectSlug;
}

/** One subject's slice of an assembled exam. */
export interface ExamSection {
  subject: SubjectSlug;
  questions: ExamQuestion[];
}

/** An assembled mock or practice exam. */
export interface AssembledExam {
  /** "mock" = full 180-question JAMB format; "practice" = one subject. */
  mode: "mock" | "practice";
  title: string;
  durationMin: number | null;
  sections: ExamSection[];
  questions: ExamQuestion[];
}

/**
 * A question as the browser is allowed to see it: everything the
 * student needs to answer — id, topic, text, options, subject,
 * and the image when the question has one —
 * and NOTHING that gives the answer away. There is no `answer`
 * and no `explanation` here, on purpose: the full question (with
 * its correct option) is assembled server-side and the answer key
 * never leaves the server. A student who opens View Source or
 * DevTools finds the questions and their own answers, never the
 * correct ones. Anything that needs a correct answer — scoring,
 * the results review, the retry — asks the server. See
 * toClientExam and src/lib/scoring.ts.
 */
export interface ClientQuestion {
  id: string;
  topic: string;
  question: string;
  options: [string, string, string, string];
  subject: SubjectSlug;
  /** Source URL of the diagram/map/notation for this question, when it has one. */
  image?: string;
}

/** One subject's slice of a client-safe exam. */
export interface ClientExamSection {
  subject: SubjectSlug;
  questions: ClientQuestion[];
}

/** An assembled exam safe to send to the browser. */
export interface ClientExam {
  mode: "mock" | "practice";
  title: string;
  durationMin: number | null;
  sections: ClientExamSection[];
  questions: ClientQuestion[];
}

/**
 * Strip an assembled exam down to what the browser may see: the
 * same questions in the same order and sections, with the correct
 * option and the explanation removed from every one. The server
 * keeps the full exam; the exam room, the saved in-progress
 * session and the results review are all built from this shape
 * plus what the server sends back after scoring. The input may
 * already be client-safe (a saved session from after this fix) —
 * stripping it again is harmless, which is what makes old saves
 * safe to load (see src/lib/inProgress.ts).
 */
export function toClientExam(exam: AssembledExam | ClientExam): ClientExam {
  const strip = (q: ClientQuestion): ClientQuestion => ({
    id: q.id,
    topic: q.topic,
    question: q.question,
    options: q.options,
    subject: q.subject,
    // The image is part of the question stem, not the answer, so it
    // travels to the browser when the question has one — and is left
    // off entirely when it doesn't, so a question without an image
    // carries nothing image-related at all.
    ...(q.image !== undefined ? { image: q.image } : {}),
  });
  return {
    mode: exam.mode,
    title: exam.title,
    durationMin: exam.durationMin,
    sections: exam.sections.map((s) => ({ subject: s.subject, questions: s.questions.map(strip) })),
    questions: exam.questions.map(strip),
  };
}

/** One answer in a submission to the scoring route: the
 * question's id and the chosen option index, null when the
 * student left it unanswered. */
export interface SubmittedAnswer {
  id: string;
  chosen: number | null;
}

/**
 * What the exam room sends to POST /api/attempts when a test is
 * finished: question ids + chosen answers only. No scores, no
 * correct answers, no question text — the server looks every
 * question up by id in its own banks and computes the score, so
 * a tampered client cannot inflate it (there is no totalScore
 * field here to lie about). Small by design — a few KB for a
 * full mock, instead of ~140KB for the whole exam — so it also
 * fits the keepalive limit on a page-leaving submit.
 */
export interface ScoreSubmission {
  mode: "mock" | "practice";
  title: string;
  durationMin: number | null;
  /** Subject slugs, in section order — English first for a mock. */
  subjects: SubjectSlug[];
  /** One entry per question in the exam, in exam order. */
  answers: SubmittedAnswer[];
  /** Display order the student saw, for numbering the review. */
  order?: number[] | null;
  /** True when the attempt ended by auto-submit. */
  autoSubmitted?: boolean;
  /**
   * The session this result came from — the test's identity
   * (subjects, timing, shuffle, set, group). The same session
   * key comes round again for a later test with the same
   * identity (the mock group cycles 1..7, a practice subject
   * keeps its settings), so it names the test, never one
   * sitting of it. `startedAt` below is what tells sittings
   * apart.
   */
  sessionKey?: string;
  /**
   * When this sitting of the test started (ms since epoch),
   * fixed when the student taps Start and kept in the
   * in-progress save, so the leave auto-submit and the final
   * submit of the SAME sitting carry the same value — the
   * server replaces the auto-submit's saved attempt with the
   * final one instead of keeping both (see POST
   * /api/attempts). A new sitting of the same test starts at a
   * different time, so it is a different attempt and a
   * different saved row.
   */
  startedAt?: number;
  /** False means "score it, but do not save it to the account". */
  save?: boolean;
}

/**
 * One question in the results review, as the server sends it
 * back after scoring. Every entry returned is unlocked, with its
 * correct answer and explanation: for a subscriber the review
 * holds the whole exam; for anyone else it holds only the
 * free-review set (see src/lib/mistakes.ts) — the wrong ones
 * from their first 10 free answers — and every other question
 * is left out entirely, so the review can never be used to copy
 * the whole exam. `locked` stays on the type for results stored
 * before that change: a locked entry shows the question and the
 * student's own answer, but never which option was correct and
 * never the explanation, and it carries no `correctAnswer` and
 * no `explanation` at all.
 */
export interface ReviewItem {
  id: string;
  subject: SubjectSlug;
  topic: string;
  question: string;
  options: [string, string, string, string];
  /** The student's chosen option index, null when unanswered. */
  chosen: number | null;
  /** The number the student saw on this question (1..N inside its subject). */
  displayNumber: number;
  /** True when the correct answer is withheld (see above). */
  locked: boolean;
  /** Source URL of the diagram/map/notation for this question, when it has one. The image is part of the stem, so it is shown even when the entry is locked — it gives nothing away. */
  image?: string;
  /** Correct option index — present only when not locked. */
  correctAnswer?: number;
  /** Explanation — present only when not locked and the bank has one. */
  explanation?: string;
}

/** Validate one stored question. Throws with a plain message. */
export function validateQuestion(q: PracticeQuestion, file: string): void {
  if (!q || typeof q !== "object") throw new Error(`${file}: a question is not an object.`);
  if (!q.id || typeof q.id !== "string") throw new Error(`${file}: a question has no id.`);
  if (!q.topic || typeof q.topic !== "string" || !q.topic.trim()) {
    throw new Error(`${file} (${q.id}): a question has no NERDC topic.`);
  }
  if (!q.question || typeof q.question !== "string" || !q.question.trim()) {
    throw new Error(`${file} (${q.id}): a question has no text.`);
  }
  if (q.question.length > 2000) throw new Error(`${file} (${q.id}): a question is too long.`);
  if (
    !Array.isArray(q.options) ||
    q.options.length !== 4 ||
    q.options.some((o) => typeof o !== "string" || !o.trim() || o.length > 500)
  ) {
    throw new Error(`${file} (${q.id}): every question needs four options (A–D).`);
  }
  if (!Number.isInteger(q.answer) || q.answer < 0 || q.answer > 3) {
    throw new Error(`${file} (${q.id}): every question needs one correct option.`);
  }
  if (q.explanation !== undefined && typeof q.explanation !== "string") {
    throw new Error(`${file} (${q.id}): the explanation must be text.`);
  }
  if (q.image !== undefined && typeof q.image !== "string") {
    throw new Error(`${file} (${q.id}): the image must be a URL string.`);
  }
  if (
    q.group !== undefined &&
    (!Number.isInteger(q.group) || q.group < 1 || q.group > MOCK_GROUP_COUNT)
  ) {
    throw new Error(
      `${file} (${q.id}): the group must be a whole number from 1 to ${MOCK_GROUP_COUNT}.`,
    );
  }
}

/** Validate a whole subject file: every question, and no duplicate ids. */
export function validateQuestionBank(questions: PracticeQuestion[], file: string): void {
  if (!Array.isArray(questions) || questions.length === 0) {
    throw new Error(`${file}: the question bank is empty.`);
  }
  const seen = new Set<string>();
  for (const q of questions) {
    validateQuestion(q, file);
    if (seen.has(q.id)) throw new Error(`${file}: duplicate question id ${q.id}.`);
    seen.add(q.id);
  }
}

/**
 * Pick `count` questions from a bank, in bank order unless
 * `shuffle` is set — then a Fisher–Yates shuffle with an
 * injectable `random` so tests can use a fixed sequence.
 * Throws when the bank is too small.
 */
export function pickQuestions(
  bank: PracticeQuestion[],
  count: number,
  shuffle: boolean,
  random: () => number = Math.random,
): PracticeQuestion[] {
  if (bank.length < count) {
    throw new Error(`The question bank has ${bank.length} questions but ${count} are needed.`);
  }
  // Without shuffling, take the first `count` in bank order.
  if (!shuffle) return bank.slice(0, count);
  // With shuffling, draw a random sample from the WHOLE bank: shuffle
  // a copy of the bank (Fisher–Yates), then take the first `count`.
  // This is what makes a large bank useful — every mock draws a
  // different set of questions from anywhere in the bank, instead of
  // always the first `count` in a different order.
  const shuffled = [...bank];
  for (let i = shuffled.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled.slice(0, count);
}

/**
 * Pick `count` questions so every topic in the bank is covered
 * evenly — a mock or practice session samples the whole syllabus
 * instead of landing, by chance, with fifteen questions on one
 * topic and none on another.
 *
 * Each topic gets floor(count / T) questions, and the first
 * (count % T) topics get one more, so no topic is ever more than
 * one question ahead of another. A topic with fewer questions than
 * its share gives the shortfall back, and it is handed out one at a
 * time, round-robin, to the topics that still have questions to
 * spare, until all `count` are placed. When shuffling, each topic's
 * share is drawn from a shuffle of that topic (see pickQuestions),
 * and the final order is shuffled again so the topics are
 * interleaved instead of running in blocks. Without shuffling, each
 * topic's share is taken in bank order, topics in the order they
 * first appear — fully deterministic. Throws when the bank is too
 * small, exactly like pickQuestions.
 */
export function pickBalancedQuestions(
  bank: PracticeQuestion[],
  count: number,
  shuffle: boolean,
  random: () => number = Math.random,
): PracticeQuestion[] {
  if (bank.length < count) {
    throw new Error(`The question bank has ${bank.length} questions but ${count} are needed.`);
  }
  // Group by topic, keeping the order each topic first appears.
  const byTopic = new Map<string, PracticeQuestion[]>();
  for (const q of bank) {
    const list = byTopic.get(q.topic);
    if (list) list.push(q);
    else byTopic.set(q.topic, [q]);
  }
  const topics = [...byTopic.keys()];
  // Shuffle the topic order before allocating, so the topics that
  // get the extra question — and the topics that get nothing when
  // there are more topics than questions — change from mock to mock
  // instead of always being the same ones. Only when shuffling: the
  // unshuffled path stays in bank order, so its allocation is
  // deterministic.
  if (shuffle) {
    for (let i = topics.length - 1; i > 0; i -= 1) {
      const j = Math.floor(random() * (i + 1));
      [topics[i], topics[j]] = [topics[j], topics[i]];
    }
  }
  const topicCount = topics.length;
  // Even allocation: floor(count / T) each, one extra for the first
  // (count % T) topics.
  const base = Math.floor(count / topicCount);
  const extra = count % topicCount;
  const allocation = new Map<string, number>();
  topics.forEach((topic, i) => allocation.set(topic, base + (i < extra ? 1 : 0)));
  // A topic with fewer questions than its share gives the shortfall
  // back; hand it out one at a time to topics with spare questions.
  let shortfall = 0;
  for (const topic of topics) {
    const have = byTopic.get(topic)!.length;
    const want = allocation.get(topic)!;
    if (want > have) {
      shortfall += want - have;
      allocation.set(topic, have);
    }
  }
  while (shortfall > 0) {
    let placed = false;
    for (const topic of topics) {
      if (shortfall === 0) break;
      const have = byTopic.get(topic)!.length;
      const want = allocation.get(topic)!;
      if (want < have) {
        allocation.set(topic, want + 1);
        shortfall -= 1;
        placed = true;
      }
    }
    // The bank holds `count` questions in total, so there is always
    // spare capacity while a shortfall remains; this only guards
    // against an endless loop if that ever stops being true.
    if (!placed) break;
  }
  const picked = topics.flatMap((topic) =>
    pickQuestions(byTopic.get(topic)!, allocation.get(topic)!, shuffle, random),
  );
  if (!shuffle) return picked;
  // Shuffle the final order so the topics are interleaved.
  for (let i = picked.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [picked[i], picked[j]] = [picked[j], picked[i]];
  }
  return picked;
}

/**
 * Which group a student's next mock draws from, from how many
 * mocks they have already finished (0-based): the 1st mock uses
 * group 1, the 2nd group 2, … the 7th group 7, the 8th group 1
 * again, and so on — the groups cycle without end. Pure, so the
 * rule is testable without a database; see getMockGroup in
 * ./subscription for the count behind it (one finished mock per
 * Attempt row with mode "mock").
 */
export function groupForMockIndex(mockIndex: number): number {
  const index = Math.max(0, Math.floor(mockIndex));
  return (index % MOCK_GROUP_COUNT) + 1;
}

/**
 * The questions of one group from a set's bank. A question
 * belongs to a group only when its `group` field says so —
 * questions without one belong to no group. Returns an empty
 * list when the bank carries no groups at all (the bank predates
 * groups), which is what makes the fallback in
 * pickMockSectionQuestions work.
 */
export function questionsInGroup(bank: PracticeQuestion[], group: number): PracticeQuestion[] {
  return bank.filter((q) => q.group === group);
}

/**
 * Pick `count` questions for one subject of a mock, from the
 * student's group when the bank has it — otherwise from the whole
 * set, exactly as before. The draw inside the group is the same
 * topic-balanced draw with the topic-order shuffle as the
 * whole-set draw, so every topic is still covered in every group.
 *
 * A mock must never fail or come up short because a group is
 * missing: when the bank carries no groups at all, when the
 * student's group does not exist in it, or when the group holds
 * fewer questions than the mock needs, the whole-set draw is used
 * instead. A `group` outside 1..7 — or no group at all — is
 * treated the same way. Throws when the bank itself is too small,
 * exactly like pickBalancedQuestions.
 */
export function pickMockSectionQuestions(
  bank: PracticeQuestion[],
  count: number,
  group: number | undefined,
  shuffle: boolean,
  random: () => number = Math.random,
): PracticeQuestion[] {
  if (
    group !== undefined &&
    Number.isInteger(group) &&
    group >= 1 &&
    group <= MOCK_GROUP_COUNT
  ) {
    const grouped = questionsInGroup(bank, group);
    if (grouped.length >= count) {
      return pickBalancedQuestions(grouped, count, shuffle, random);
    }
  }
  return pickBalancedQuestions(bank, count, shuffle, random);
}

/**
 * Assemble a full mock: English (60) + each chosen subject (40),
 * 180 questions in subject order — English first, then the three
 * chosen subjects in the order picked. `banks` maps each subject
 * slug to its loaded question bank. `group` is the student's mock
 * group (see groupForMockIndex): each subject is drawn from that
 * group when the bank has it, falling back to the whole set when
 * it does not (see pickMockSectionQuestions). Throws when the choice is not
 * exactly 3 subjects other than English, or a bank is too small.
 */
export function assembleMock(
  chosen: SubjectSlug[],
  banks: Record<string, PracticeQuestion[]>,
  shuffle: boolean,
  random: () => number = Math.random,
  group?: number,
): AssembledExam {
  if (chosen.length !== MOCK_SUBJECT_COUNT) {
    throw new Error(`A JAMB mock needs exactly ${MOCK_SUBJECT_COUNT} subjects besides English.`);
  }
  if (new Set(chosen).size !== chosen.length) {
    throw new Error("Choose three different subjects.");
  }
  if (chosen.includes("english")) {
    throw new Error("Use of English is compulsory — pick three other subjects.");
  }
  const practiceOnly = chosen.filter(isPracticeOnlySubject);
  if (practiceOnly.length > 0) {
    throw new Error(
      `${practiceOnly.map((s) => practiceSubjectBySlug(s)?.name ?? s).join(", ")} is practice-only and cannot be in a mock.`,
    );
  }
  const slugs: SubjectSlug[] = ["english", ...chosen];
  const sections: ExamSection[] = slugs.map((slug) => {
    const subject = subjectBySlug(slug);
    const bank = banks[slug];
    if (!subject) throw new Error(`Unknown subject: ${slug}.`);
    if (!bank) throw new Error(`No question bank loaded for ${subject.name}.`);
    const questions = pickMockSectionQuestions(bank, subject.mockCount, group, shuffle, random).map(
      (q) => ({
        ...q,
        subject: slug,
      }),
    );
    return { subject: slug, questions };
  });
  return {
    mode: "mock",
    title: "JAMB Mock Exam",
    durationMin: MOCK_DURATION_MIN,
    sections,
    questions: sections.flatMap((s) => s.questions),
  };
}

/**
 * Assemble a mock from the questions available right now: English
 * up to 60, each chosen subject up to 40. While the bank is still
 * being filled this is a short mock, clearly labelled with its
 * question count; once every bank reaches its mock count it is the
 * full 180-question mock, with no code change — scoring scales per
 * subject whatever the count (see scoreSubject). `group` is the
 * student's mock group (see groupForMockIndex): each subject is
 * drawn from that group when the bank has it, falling back to the
 * whole set when it does not (see pickMockSectionQuestions).
 */
export function assembleMockAvailable(
  chosen: SubjectSlug[],
  banks: Record<string, PracticeQuestion[]>,
  shuffle: boolean,
  random: () => number = Math.random,
  group?: number,
): AssembledExam {
  if (chosen.length !== MOCK_SUBJECT_COUNT) {
    throw new Error(`A JAMB mock needs exactly ${MOCK_SUBJECT_COUNT} subjects besides English.`);
  }
  if (new Set(chosen).size !== chosen.length) {
    throw new Error("Choose three different subjects.");
  }
  if (chosen.includes("english")) {
    throw new Error("Use of English is compulsory — pick three other subjects.");
  }
  const practiceOnly = chosen.filter(isPracticeOnlySubject);
  if (practiceOnly.length > 0) {
    throw new Error(
      `${practiceOnly.map((s) => practiceSubjectBySlug(s)?.name ?? s).join(", ")} is practice-only and cannot be in a mock.`,
    );
  }
  const slugs: SubjectSlug[] = ["english", ...chosen];
  const sections: ExamSection[] = slugs.map((slug) => {
    const subject = subjectBySlug(slug);
    const bank = banks[slug];
    if (!subject) throw new Error(`Unknown subject: ${slug}.`);
    if (!bank || bank.length === 0) throw new Error(`No question bank loaded for ${subject.name}.`);
    const count = Math.min(subject.mockCount, bank.length);
    const questions = pickMockSectionQuestions(bank, count, group, shuffle, random).map((q) => ({
      ...q,
      subject: slug,
    }));
    return { subject: slug, questions };
  });
  return {
    mode: "mock",
    title: "JAMB Mock Exam",
    durationMin: MOCK_DURATION_MIN,
    sections,
    questions: sections.flatMap((s) => s.questions),
  };
}

/**
 * Timed practice runs 2 minutes for every 3 questions — two
 * minutes of time for three questions, the same 2:3 ratio as the
 * mock (180 questions in 120 minutes). So a 280-question session
 * runs 186 minutes and a 320-question English session 213
 * minutes, never the full question count in minutes. At least 1
 * minute, so a tiny session still gets a timer.
 */
export function practiceDurationMin(questionCount: number): number {
  return Math.max(1, Math.floor((questionCount * 2) / 3));
}

/**
 * Assemble a single-subject practice session: the whole bank by
 * default, or the count the student chose (see
 * components/PracticeCountPicker) — never more than the bank
 * holds, so there is always a fresh set for next time when the
 * student picks fewer. Timed practice runs 2 minutes for every 3
 * questions (see practiceDurationMin); untimed practice has no
 * timer. Practice is never auto-submitted for leaving the page.
 */
export function assemblePractice(
  slug: SubjectSlug,
  bank: PracticeQuestion[],
  options: { count?: number; timed?: boolean; shuffle?: boolean },
  random: () => number = Math.random,
): AssembledExam {
  const subject = practiceSubjectBySlug(slug);
  if (!subject) throw new Error(`Unknown subject: ${slug}.`);
  if (!bank || bank.length === 0) throw new Error(`No question bank loaded for ${subject.name}.`);
  const count = Math.min(Math.max(1, options.count ?? bank.length), bank.length);
  const questions = pickBalancedQuestions(bank, count, options.shuffle ?? false, random).map(
    (q) => ({
      ...q,
      subject: slug,
    }),
  );
  return {
    mode: "practice",
    title: `${subject.name} Practice`,
    durationMin: options.timed ? practiceDurationMin(count) : null,
    sections: [{ subject: slug, questions }],
    questions,
  };
}

/** Score one subject out of 100: 1 mark per correct answer, scaled. */
export function scoreSubject(correct: number, total: number): number {
  if (total <= 0) return 0;
  return Math.round((correct * SUBJECT_TOTAL_SCORE) / total);
}

/** Per-subject result, and the total out of 400 for a mock. */
export interface SubjectResult {
  subject: SubjectSlug;
  correct: number;
  total: number;
  score: number;
}

export interface ExamResult {
  mode: "mock" | "practice";
  title: string;
  /** Chosen option index per question, null when unanswered. */
  answers: (number | null)[];
  subjects: SubjectResult[];
  totalScore: number;
  totalPossible: number;
  /** True when the attempt ended by auto-submit (mock only). */
  autoSubmitted: boolean;
}

/**
 * Score an assembled exam: per-subject correct counts and scores
 * out of 100, plus the total out of 400 for a mock (or out of 100
 * for a single-subject practice).
 */
export function scoreExam(exam: AssembledExam, answers: (number | null)[]): ExamResult {
  let offset = 0;
  const subjects: SubjectResult[] = exam.sections.map((section) => {
    const start = offset;
    offset += section.questions.length;
    let correct = 0;
    section.questions.forEach((q, i) => {
      if (answers[start + i] === q.answer) correct += 1;
    });
    return {
      subject: section.subject,
      correct,
      total: section.questions.length,
      score: scoreSubject(correct, section.questions.length),
    };
  });
  const totalScore = subjects.reduce((sum, s) => sum + s.score, 0);
  return {
    mode: exam.mode,
    title: exam.title,
    answers: answers.slice(),
    subjects,
    totalScore,
    totalPossible: subjects.length * SUBJECT_TOTAL_SCORE,
    autoSubmitted: false,
  };
}

/**
 * The order a student sees the questions in, as original question
 * indexes: position `order[pos]` is the question shown at display
 * number `pos + 1`. `sectionLengths` is how many questions each
 * subject section holds, in the order the sections run — English
 * first, then the other subjects one after the other. When shuffling
 * is off, that is the assembled order, 0, 1, 2, … When it is on, each
 * section is Fisher–Yates shuffled on its own: the questions inside
 * one subject are mixed up, but a question never leaves its subject
 * — English questions stay in the English section, and so on.
 * Answers are tracked by the ORIGINAL question index, never by the
 * display position, so scoring and review always use the assembled
 * order. `random` is injectable so tests can use a fixed sequence.
 */
export function questionDisplayOrder(
  sectionLengths: number[],
  shuffle: boolean,
  random: () => number = Math.random,
): number[] {
  const total = sectionLengths.reduce((sum, n) => sum + Math.max(0, n), 0);
  const order = Array.from({ length: total }, (_, i) => i);
  if (!shuffle) return order;
  let start = 0;
  for (const length of sectionLengths) {
    const n = Math.max(0, length);
    for (let i = start + n - 1; i > start; i -= 1) {
      const j = start + Math.floor(random() * (i - start + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    start += n;
  }
  return order;
}

export type NavigatorQuestionState = "current" | "answered" | "unanswered";

export interface NavigatorEntry {
  /** Number shown on the button: 1..N in the order this student sees. */
  displayNumber: number;
  /** Display position (0-based) — the value to jump to. */
  displayPosition: number;
  /** Original question index, for looking up the student's answer. */
  originalIndex: number;
  state: NavigatorQuestionState;
}

/**
 * The numbered question navigator shown while a student takes a
 * mock or practice session. `order` is the display order for this
 * student (from `questionDisplayOrder`); `current` is the display
 * position they are on; `answers` is indexed by the ORIGINAL
 * question, so an answer marks the display number that question
 * appears at. The question the student is on reads "current" even
 * when answered.
 */
export function questionNavigator(
  order: number[],
  current: number,
  answers: (number | null)[],
): NavigatorEntry[] {
  return order.map((originalIndex, pos) => ({
    displayNumber: pos + 1,
    displayPosition: pos,
    originalIndex,
    state:
      pos === current
        ? "current"
        : answers[originalIndex] != null
          ? "answered"
          : "unanswered",
  }));
}

/** "125:00" style countdown text for a number of seconds left. */
export function formatDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r.toString().padStart(2, "0")}`;
}

/** A submit slot that can be claimed exactly once per attempt. */
export function createSubmitOnce(): { tryClaim(): boolean } {
  let claimed = false;
  return {
    tryClaim() {
      if (claimed) return false;
      claimed = true;
      return true;
    },
  };
}
