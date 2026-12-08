import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMailTransport, RESEND_FROM } from "./mailTransport";

const mocks = vi.hoisted(() => ({
  sendMail: vi.fn(),
  createTransport: vi.fn(),
}));

vi.mock("nodemailer", () => ({
  default: { createTransport: mocks.createTransport },
}));

const GMAIL_FROM = "Tech Genius JAMB Practice <techgenius872@gmail.com>";
/** A fake key: it proves the transport reads the value from the
 * environment — no real key is written anywhere in code or tests. */
const FAKE_RESEND_KEY = "re_test_fake_key_12345";

const savedEnv = {
  resend: process.env.RESEND_API_KEY,
  user: process.env.GMAIL_USER,
  pass: process.env.GMAIL_APP_PASSWORD,
};

function clearMailEnv() {
  delete process.env.RESEND_API_KEY;
  delete process.env.GMAIL_USER;
  delete process.env.GMAIL_APP_PASSWORD;
}

describe("createMailTransport", () => {
  beforeEach(() => {
    clearMailEnv();
    mocks.sendMail.mockReset();
    mocks.sendMail.mockResolvedValue({});
    mocks.createTransport.mockReset();
    mocks.createTransport.mockImplementation(() => ({ sendMail: mocks.sendMail }));
  });

  afterEach(() => {
    clearMailEnv();
    if (savedEnv.resend !== undefined) process.env.RESEND_API_KEY = savedEnv.resend;
    if (savedEnv.user !== undefined) process.env.GMAIL_USER = savedEnv.user;
    if (savedEnv.pass !== undefined) process.env.GMAIL_APP_PASSWORD = savedEnv.pass;
  });

  it("uses Resend SMTP from the brand domain when RESEND_API_KEY is set", () => {
    process.env.RESEND_API_KEY = FAKE_RESEND_KEY;
    const mail = createMailTransport(GMAIL_FROM);
    expect(mail).not.toBeNull();
    expect(mocks.createTransport).toHaveBeenCalledOnce();
    const config = mocks.createTransport.mock.calls[0][0] as Record<string, unknown>;
    expect(config.host).toBe("smtp.resend.com");
    expect(config.port).toBe(465);
    expect(config.secure).toBe(true);
    // The key comes from the environment, never from code: the
    // transport is given exactly the value that was set.
    expect(config.auth).toEqual({ user: "resend", pass: FAKE_RESEND_KEY });
    expect(mail?.from).toBe(RESEND_FROM);
    expect(mail?.from).toBe(
      "Tech Genius JAMB Practice <no-reply@techgeniusjambpractice.com>",
    );
  });

  it("prefers Resend over Gmail when both are configured", () => {
    process.env.RESEND_API_KEY = FAKE_RESEND_KEY;
    process.env.GMAIL_USER = "techgenius872@gmail.com";
    process.env.GMAIL_APP_PASSWORD = "gmail-app-password";
    const mail = createMailTransport(GMAIL_FROM);
    expect(mail?.from).toBe(RESEND_FROM);
    const config = mocks.createTransport.mock.calls[0][0] as Record<string, unknown>;
    expect(config.host).toBe("smtp.resend.com");
  });

  it("falls back to Gmail from the Gmail address when no Resend key is set", () => {
    process.env.GMAIL_USER = "techgenius872@gmail.com";
    process.env.GMAIL_APP_PASSWORD = "gmail-app-password";
    const mail = createMailTransport(GMAIL_FROM);
    expect(mail).not.toBeNull();
    const config = mocks.createTransport.mock.calls[0][0] as Record<string, unknown>;
    expect(config.host).toBe("smtp.gmail.com");
    expect(config.port).toBe(465);
    expect(config.secure).toBe(true);
    expect(config.auth).toEqual({
      user: "techgenius872@gmail.com",
      pass: "gmail-app-password",
    });
    expect(mail?.from).toBe(GMAIL_FROM);
  });

  it("returns null when neither Resend nor Gmail is configured", () => {
    expect(createMailTransport(GMAIL_FROM)).toBeNull();
    expect(mocks.createTransport).not.toHaveBeenCalled();
  });

  it("returns null when only one Gmail credential is set", () => {
    process.env.GMAIL_USER = "techgenius872@gmail.com";
    expect(createMailTransport(GMAIL_FROM)).toBeNull();
  });
});
