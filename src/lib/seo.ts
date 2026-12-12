/**
 * Shared SEO facts for Tech Genius JAMB Practice.
 *
 * One place for the site's identity, per-page titles/descriptions,
 * FAQ content and JSON-LD, so the visible page, the meta tags and
 * the structured data can never drift apart. Every claim here is a
 * fact already true of the site — no testimonials, partnerships,
 * certifications or statistics are invented.
 */

import type { Metadata } from "next";
import { SUBJECTS, type Subject } from "./jamb";

export const SITE_URL = "https://techgeniusjambpractice.com";
export const SITE_NAME = "Tech Genius JAMB Practice";
export const SITE_TAGLINE = "Technology. Innovation. Excellence.";
export const CONTACT_EMAIL = "techgenius872@gmail.com";
/** Images are served from the Tech Genius CBT site: the logo and lab
 * photo could not be uploaded to this repo (GitHub's web upload hangs
 * on "Processing your files…"). Once the files land in public/images/,
 * point these back at local paths and drop the remotePatterns entry
 * in next.config.ts. */
export const CBT_SITE_URL = "https://tech-genius-cbt.vercel.app";
export const LOGO_URL = `${CBT_SITE_URL}/images/tech-genius-logo.jpg`;
/** The official JAMB logo (Joint Admissions and Matriculation Board),
 * served from Wikimedia Commons via the Wikipedia file page — the
 * same remote-image approach as the Tech Genius logo above, since
 * binary files cannot be pushed to this repo. Shown in the header
 * beside the Tech Genius logo. */
export const JAMB_LOGO_URL =
  "https://upload.wikimedia.org/wikipedia/en/2/2e/Official_JAMB_logo.png";

export type SeoPage = {
  /** Full page title, about 50-60 characters, primary keyword near the front. */
  title: string;
  /** Meta description, about 150-160 characters. */
  description: string;
  /** Canonical path, e.g. "/practice". */
  path: string;
};

export const HOME_SEO: SeoPage = {
  title: "JAMB CBT Practice — Free Mock Exams & Questions | Tech Genius",
  description:
    "JAMB CBT practice with real past questions: sit a full 180-question mock exam in 2 hours, or practise one subject at a time. Scored out of 400.",
  path: "/",
};

export const MOCK_SEO: SeoPage = {
  title: "JAMB Mock Exam — 180 Questions, 2 Hours | Tech Genius",
  description:
    "Take a JAMB mock exam: Use of English plus any 3 subjects, 180 questions in 2 hours, scored out of 400 like the real JAMB, with your progress saved.",
  path: "/mock",
};

export const PRACTICE_SEO: SeoPage = {
  title: "JAMB Practice Questions by Subject | Tech Genius",
  description:
    "Practise JAMB questions by subject — Use of English, Mathematics, Physics, Chemistry, Biology, Economics, Government, Literature, Geography, Principles of Accounts or Statistics — with answers and explanations.",
  path: "/practice",
};

/** The /subjects index: every JAMB subject on one page. */
export const SUBJECT_INDEX_SEO: SeoPage = {
  title: "JAMB Past Questions by Subject — Practise Online | Tech Genius",
  description:
    "JAMB past questions by subject — every JAMB subject, to practise online, timed and scored like the real exam.",
  path: "/subjects",
};

export const WAEC_SEO: SeoPage = {
  title: "WAEC / GCE Past Questions — Practise Online | Tech Genius",
  description:
    "WAEC / GCE past questions online: over 200 real past papers across 24 subjects, 2016 to 2025. Pick a subject and year, practise timed or untimed, review answers.",
  path: "/waec-past-questions",
};

/**
 * One landing page per JAMB subject: the subject's own title,
 * description and canonical path, built from the single SUBJECTS
 * list in ./jamb so a subject can never exist in the mock system
 * without a page, or a page without a subject. Wounds to Wings
 * is practice-only and is not in SUBJECTS, so it gets no page
 * here — its story page already exists. The descriptions carry
 * no prices and no subscription mentions: nothing about
 * subscription appears on the public site.
 */
export function subjectSeo(subject: Subject): SeoPage {
  return {
    title: `JAMB ${subject.name} Past Questions — Practise Online | Tech Genius`,
    description: `Real JAMB past questions for ${subject.name} — practise ${subject.mockCount} questions per mock, timed like the real exam and scored out of 100.`,
    path: `/subjects/${subject.slug}`,
  };
}

/** The SeoPage for every subject landing page, in SUBJECTS order. */
export const SUBJECT_PAGE_SEOS: SeoPage[] = SUBJECTS.map(subjectSeo);

/** Every public, indexable page on the site. Account pages, the
 * subscribe page and the results page are deliberately not here:
 * the subscribe page is reached only from the dashboard and the
 * mid-test paywall, and account and results pages only show one
 * student's own data — none of them has anything a search engine
 * should index. */
export const PUBLIC_PAGES: SeoPage[] = [
  HOME_SEO,
  MOCK_SEO,
  PRACTICE_SEO,
  SUBJECT_INDEX_SEO,
  WAEC_SEO,
  ...SUBJECT_PAGE_SEOS,
];

/**
 * Build the full Next.js metadata for a public page: title, description,
 * self-referencing canonical, Open Graph and Twitter cards. The logo is
 * the shared social image (512x512).
 */
export function pageMetadata(page: SeoPage): Metadata {
  const url = `${SITE_URL}${page.path}`;
  return {
    title: page.title,
    description: page.description,
    alternates: { canonical: page.path },
    openGraph: {
      type: "website",
      locale: "en_US",
      url,
      siteName: SITE_NAME,
      title: page.title,
      description: page.description,
      images: [
        {
          url: LOGO_URL,
          width: 512,
          height: 512,
          alt: "Tech Genius logo",
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: page.title,
      description: page.description,
      images: [LOGO_URL],
    },
  };
}

/**
 * The homepage FAQ. These are the same questions and answers shown on
 * the page and in the FAQPage JSON-LD below, so the two can never
 * disagree. Every answer is a fact already true of the platform.
 */
export const FAQ_ITEMS: { question: string; answer: string }[] = [
  {
    question: "Are the questions real JAMB past questions?",
    answer:
      "Yes — the practice questions are real JAMB past questions, taken from actual UTME papers, with answers and explanations.",
  },
  {
    question: "What is Tech Genius JAMB Practice?",
    answer:
      "Tech Genius JAMB Practice is a website for practising for the JAMB UTME. You create an account, pick your course, and then sit full mock exams — Use of English plus any 3 subjects, 180 questions in 2 hours, scored out of 400 like the real JAMB — or practise one subject at a time with answers and explanations.",
  },
  {
    question: "How does the JAMB mock exam work?",
    answer:
      "Your JAMB subjects are auto-selected from your course — Use of English plus the 3 subjects in your course's JAMB combination. You get 60 Use of English questions and 40 questions in each of your 3 subjects — 180 questions in total — and 2 hours on the clock. The questions can be shuffled, the timer submits your exam when time runs out, and leaving the page submits it too. Your score shows at once, out of 400, with a breakdown per subject.",
  },
  {
    question: "How is the mock exam scored?",
    answer:
      "Each subject is scored out of 100, exactly like the real JAMB: Use of English has 60 questions and each other subject has 40, so one correct answer is worth about 1.67 marks in Use of English and 2.5 marks in every other subject. The four subject scores add up to a total out of 400.",
  },
  {
    question: "How do I pick my JAMB subjects?",
    answer:
      "Pick your aspiring course when you register and your JAMB subjects are auto-selected from the course's JAMB combination — Use of English plus the 3 subjects for that course. We also show you the compulsory O-level subjects for the course. If your course is not listed yet, you pick your subjects manually.",
  },
  {
    question: "What happens if I close the mock exam page?",
    answer:
      "The mock exam submits itself automatically if the page is closed, minimised, or left during the exam, with the answers you have given so far. Your result still shows, marked as submitted automatically, and it is saved to your account. Practice by subject is untimed and is never auto-submitted.",
  },
];

const ORGANIZATION_ID = `${SITE_URL}/#organization`;

/** Site identity: who runs the platform. Rendered on every page. */
export function organizationJsonLd(): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    "@id": ORGANIZATION_ID,
    name: "Tech Genius",
    alternateName: SITE_NAME,
    url: `${SITE_URL}/`,
    logo: LOGO_URL,
    slogan: SITE_TAGLINE,
    areaServed: "Worldwide",
    email: CONTACT_EMAIL,
    contactPoint: {
      "@type": "ContactPoint",
      contactType: "customer service",
      email: CONTACT_EMAIL,
    },
  };
}

/** Site identity: the website itself. Rendered on every page. */
export function webSiteJsonLd(): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    "@id": `${SITE_URL}/#website`,
    url: `${SITE_URL}/`,
    name: SITE_NAME,
    publisher: { "@id": ORGANIZATION_ID },
  };
}

/**
 * The product: a web-based educational application. Rendered on
 * the homepage. No price is listed here — the subscription is
 * never advertised publicly. No ratings or reviews are claimed —
 * none exist.
 */
export function softwareApplicationJsonLd(): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: SITE_NAME,
    applicationCategory: "EducationalApplication",
    operatingSystem: "Web",
    url: `${SITE_URL}/`,
    description: HOME_SEO.description,
  };
}

/**
 * The homepage FAQ as structured data, matching the visible FAQ
 * word for word. Google retired FAQ rich results in May 2026, so
 * this does not produce expandable results on Google — it is here
 * so AI search engines and other consumers can parse the Q&A.
 */
export function faqJsonLd(): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: FAQ_ITEMS.map((item) => ({
      "@type": "Question",
      name: item.question,
      acceptedAnswer: { "@type": "Answer", text: item.answer },
    })),
  };
}

/**
 * Serialize JSON-LD for embedding in a <script> tag. Escaping every
 * `<` as \u003c stops a `</script>` inside a string from closing the
 * element; parsing the JSON recovers the original text.
 */
export function serializeJsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}
