import { describe, expect, it } from "vitest";
import { buildFlagAlertEmail } from "./adminAlert";
import { buildPasswordResetEmail, buildSigninCodeEmail, buildVerificationEmail } from "./authEmail";
import { buildAnnouncementEmail, EMAIL_LOGO_URL, renderBrandedEmail } from "./emailTemplate";
import { buildSubscriptionReceipt } from "./subscriptionReceipt";
import { buildWelcomeEmail } from "./welcomeEmail";

describe("branded email design", () => {
  it("wraps every email type with logo, gradient header and footer", () => {
    const htmls = [
      buildVerificationEmail("123456", 20).html,
      buildSigninCodeEmail("123456", 20).html,
      buildPasswordResetEmail("https://techgeniusjambpractice.com/reset?token=x", 30).html,
      buildWelcomeEmail({ studentName: "Aisha Bello", studentEmail: "a@example.com" }).html,
      buildSubscriptionReceipt({
        studentName: "Aisha", studentEmail: "a@example.com", amountKobo: 314700,
        reference: "ref-1", startsAt: new Date("2026-12-12"), endsAt: new Date("2027-01-11"),
        date: new Date("2026-12-12"),
      }).html,
      buildFlagAlertEmail({
        subject: "Biology", batch: 1, questionId: "bio-1", reason: "wrong answer",
        note: null, stemSnapshot: "Q?", reporterName: "Aisha", reporterEmail: "a@example.com",
      }).html,
      buildAnnouncementEmail().html,
    ];
    for (const html of htmls) {
      expect(html).toContain(EMAIL_LOGO_URL);
      expect(html).toContain("linear-gradient(120deg,#0369a1");
      expect(html).toContain("TECHNOLOGY. INNOVATION. EXCELLENCE.");
      expect(html).toContain("techgenius872@gmail.com");
      expect(html).toContain("+234 913 471 1463");
    }
  });

  it("escapes heading, preheader and CTA", () => {
    const html = renderBrandedEmail({
      preheader: "<script>", heading: "<b>Hi</b>", bodyHtml: "<p>ok</p>",
      cta: { label: "<Go>", url: 'https://example.com/?a="b"' },
    });
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<b>Hi</b>");
    expect(html).toContain("&lt;Go&gt;");
  });

  it("announcement is features only with clickable check link", () => {
    const { subject, text, html } = buildAnnouncementEmail();
    expect(subject).toContain("check your JAMB level");
    expect(html).toContain("https://techgeniusjambpractice.com/check-your-level");
    expect(text).toContain("https://techgeniusjambpractice.com/check-your-level");
    expect(`${text} ${html}`).not.toMatch(/₦|free/i);
    for (const content of [text, html]) {
      expect(content).toContain("Centre room to track students");
      expect(content).toContain("join code");
      expect(content).toContain("Loved ones can subscribe for you");
      expect(content).toContain("parent progress link");
      expect(content).toContain("activate or extend your subscription");
    }
  });

  it("receipt links the custom domain, not vercel.app", () => {
    const { text, html } = buildSubscriptionReceipt({
      studentName: "Aisha", studentEmail: "a@example.com", amountKobo: 314700,
      reference: "ref-1", startsAt: new Date("2026-12-12"), endsAt: new Date("2027-01-11"),
      date: new Date("2026-12-12"),
    });
    expect(text).toContain("https://techgeniusjambpractice.com");
    expect(`${text} ${html}`).not.toContain("vercel.app");
  });
});
