import type { Metadata } from "next";

/**
 * Privacy Policy for Tech Genius JAMB Practice.
 *
 * A public legal page: no sign-in is needed, so Google can fetch
 * it for the OAuth consent screen. It is deliberately not in the
 * sitemap (see lib/seo PUBLIC_PAGES) and carries robots noindex —
 * it is a legal page, not a page anyone should find by searching.
 */
export const metadata: Metadata = {
  title: "Privacy Policy | Tech Genius JAMB Practice",
  description:
    "How Tech Genius JAMB Practice collects, uses and protects your information — your account, exam attempts, subscriptions and payments.",
  robots: { index: false, follow: false },
};

export default function PrivacyPage() {
  return (
    <div>
      <div className="page-heading-panel">
        <p className="eyebrow">Tech Genius JAMB Practice</p>
        <h1 className="page-title mt-1">Privacy Policy</h1>
      </div>

      <p className="mt-4 max-w-2xl text-sm leading-relaxed text-slate-600">
        Last updated: 5 December 2026
      </p>

      <div className="card mt-6">
        <h2 className="section-title">Introduction</h2>
        <p className="mt-2 text-sm leading-relaxed text-slate-700">
          Tech Genius (&ldquo;we&rdquo;, &ldquo;our&rdquo;, or
          &ldquo;us&rdquo;) operates Tech Genius JAMB Practice at
          https://tech-genius-jamb-practice.vercel.app — a website for
          practising for the JAMB UTME. This Privacy Policy explains how
          we collect, use, disclose and safeguard your information when
          you create an account or use the practice platform.
        </p>
      </div>

      <div className="card mt-6">
        <h2 className="section-title">Information We Collect</h2>

        <h3 className="mt-4 text-sm font-bold text-tg-blue-deep">
          Account information
        </h3>
        <p className="mt-2 text-sm leading-relaxed text-slate-700">
          When you create an account, we collect your name and email
          address, your chosen course and JAMB subjects, and a password.
          Your password is stored as a secure hash — we never store it
          in plain text and we cannot read it. If you sign in with
          Google instead, we receive your name and email address from
          your Google profile.
        </p>

        <h3 className="mt-4 text-sm font-bold text-tg-blue-deep">
          Exam attempts and results
        </h3>
        <p className="mt-2 text-sm leading-relaxed text-slate-700">
          When you take a mock exam or practise by subject, we store
          your answers, scores and results so you can review them on
          your account page and retry the questions you got wrong.
        </p>

        <h3 className="mt-4 text-sm font-bold text-tg-blue-deep">
          Subscription and payment information
        </h3>
        <p className="mt-2 text-sm leading-relaxed text-slate-700">
          Subscriptions are paid through Paystack. Card details are
          entered on Paystack&rsquo;s own checkout page and never touch
          our servers. We keep the payment reference, the amount paid
          and your subscription period, so we can turn your subscription
          on and send you a receipt.
        </p>

        <h3 className="mt-4 text-sm font-bold text-tg-blue-deep">
          Usage data
        </h3>
        <p className="mt-2 text-sm leading-relaxed text-slate-700">
          When you use the platform, we may automatically collect
          technical information including your IP address, browser type
          and device information, and how you use the service, to keep
          it working and improve it.
        </p>
      </div>

      <div className="card mt-6">
        <h2 className="section-title">How We Use Your Information</h2>
        <p className="mt-2 text-sm leading-relaxed text-slate-700">
          We use the information we collect to:
        </p>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm leading-relaxed text-slate-700">
          <li>Create and manage your account and sign you in</li>
          <li>Run your exam sessions and show your results</li>
          <li>Manage your subscription and send receipts</li>
          <li>
            Send service emails — verification codes, password resets
            and receipts
          </li>
          <li>Keep the platform secure and improve its features</li>
        </ul>
        <p className="mt-2 text-sm leading-relaxed text-slate-700">
          We do not send marketing emails. The only emails we send are
          the ones the service itself needs.
        </p>
      </div>

      <div className="card mt-6">
        <h2 className="section-title">Information Sharing</h2>
        <p className="mt-2 text-sm leading-relaxed text-slate-700">
          We do not sell your personal information. We share it only
          with the services that run the platform:
        </p>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm leading-relaxed text-slate-700">
          <li>Vercel — hosting the website</li>
          <li>Prisma — the database that stores your account and results</li>
          <li>Paystack — processing subscription payments</li>
          <li>Gmail — delivering service emails</li>
        </ul>
        <p className="mt-2 text-sm leading-relaxed text-slate-700">
          We may also share information when required by law or to
          protect our rights.
        </p>
      </div>

      <div className="card mt-6">
        <h2 className="section-title">Data Security</h2>
        <p className="mt-2 text-sm leading-relaxed text-slate-700">
          We take reasonable steps to protect your personal
          information: passwords are stored as secure hashes, sign-in
          sessions are tied to your account, and only you can see your
          own attempts and results. However, no internet transmission
          is completely secure, and we cannot guarantee absolute
          security.
        </p>
      </div>

      <div className="card mt-6">
        <h2 className="section-title">Data Retention and Deletion</h2>
        <p className="mt-2 text-sm leading-relaxed text-slate-700">
          We keep your information for as long as your account is
          active and as long as needed to provide the service. You can
          clear your exam history at any time from your account page,
          using &ldquo;Clear history&rdquo; — that deletes your own
          attempts. To have your whole account and personal information
          deleted, contact us at techgenius872@gmail.com.
        </p>
      </div>

      <div className="card mt-6">
        <h2 className="section-title">Your Rights</h2>
        <p className="mt-2 text-sm leading-relaxed text-slate-700">
          You have the right to:
        </p>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm leading-relaxed text-slate-700">
          <li>Access the personal information we hold about you</li>
          <li>Request correction of inaccurate information</li>
          <li>Request deletion of your personal information</li>
        </ul>
        <p className="mt-2 text-sm leading-relaxed text-slate-700">
          Contact us at techgenius872@gmail.com to exercise any of
          these rights.
        </p>
      </div>

      <div className="card mt-6">
        <h2 className="section-title">Children&rsquo;s Privacy</h2>
        <p className="mt-2 text-sm leading-relaxed text-slate-700">
          This service is for JAMB candidates, who are typically aged
          16 and above. We do not knowingly collect personal
          information from children under 13. If you believe a child
          under 13 has given us personal information, contact us at
          techgenius872@gmail.com and we will delete it.
        </p>
      </div>

      <div className="card mt-6">
        <h2 className="section-title">Changes to This Policy</h2>
        <p className="mt-2 text-sm leading-relaxed text-slate-700">
          We may update this Privacy Policy from time to time. Changes
          will be posted on this page with an updated revision date.
        </p>
      </div>

      <div className="card mt-6">
        <h2 className="section-title">Contact Us</h2>
        <p className="mt-2 text-sm leading-relaxed text-slate-700">
          If you have questions about this Privacy Policy or wish to
          exercise your rights, contact us at:
        </p>
        <p className="mt-2 text-sm leading-relaxed text-slate-700">
          <strong>Tech Genius</strong>
          <br />
          Email: techgenius872@gmail.com
          <br />
          Phone: +234 913 471 1463
        </p>
      </div>
    </div>
  );
}
