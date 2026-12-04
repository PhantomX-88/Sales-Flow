import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const {
  decryptEmailSecret,
  encryptEmailSecret,
  getStoredEmailSettings,
  publicEmailSettings,
} = require("../lib/server/email-config.ts");
const { sendOrganizationEmail } = require("../lib/server/email-dispatcher.ts");
const { sendInvitationEmail } = require("../lib/server/mailer.ts");

const emailInput = {
  to: ["customer@example.com"],
  cc: ["manager@example.com"],
  bcc: [],
  subject: "Deal update",
  text: "A quick update.",
  attachments: [{ filename: "quote.txt", content: Buffer.from("quote"), contentType: "text/plain" }],
};

test("email credentials are encrypted with randomized authenticated ciphertext", () => {
  const previousKey = process.env.EMAIL_CONFIG_ENCRYPTION_KEY;
  process.env.EMAIL_CONFIG_ENCRYPTION_KEY = "test-key-with-at-least-32-characters";
  try {
    const first = encryptEmailSecret("smtp-secret");
    const second = encryptEmailSecret("smtp-secret");
    assert.notEqual(first, second);
    assert.equal(decryptEmailSecret(first), "smtp-secret");
    assert.throws(() => decryptEmailSecret(`${first.slice(0, -2)}aa`));
  } finally {
    if (previousKey === undefined) delete process.env.EMAIL_CONFIG_ENCRYPTION_KEY;
    else process.env.EMAIL_CONFIG_ENCRYPTION_KEY = previousKey;
  }
});
test("email settings expose only whether credentials exist, never ciphertext", () => {
  const settings = getStoredEmailSettings({
    provider: "smtp",
    smtpHost: "mail.example.com",
    smtpPasswordCipher: "encrypted-password",
    resendApiKeyCipher: "encrypted-key",
  });
  const result = publicEmailSettings(settings);
  assert.equal(result.smtpPasswordSet, true);
  assert.equal(result.resendApiKeySet, true);
  assert.equal("smtpPasswordCipher" in result, false);
  assert.equal("resendApiKeyCipher" in result, false);
});

test("direct Resend delivery includes CC, BCC, reply-to, and encoded attachments", async () => {
  const previousFetch = global.fetch;
  let submitted;
  global.fetch = async (_url, init) => {
    submitted = JSON.parse(init.body);
    return Response.json({ id: "email-id" });
  };
  try {
    const result = await sendOrganizationEmail({
      provider: "resend",
      smtpHost: "",
      smtpPort: 587,
      smtpEncryption: "starttls",
      smtpUser: "",
      fromName: "Sales",
      fromEmail: "sales@example.com",
      replyTo: "reply@example.com",
      resendApiKey: "org-secret",
    }, emailInput);
    assert.deepEqual(result, { error: null });
    assert.deepEqual(submitted.cc, ["manager@example.com"]);
    assert.deepEqual(submitted.bcc, undefined);
    assert.equal(submitted.reply_to, "reply@example.com");
    assert.equal(submitted.attachments[0].content, Buffer.from("quote").toString("base64"));
  } finally {
    global.fetch = previousFetch;
  }
});

test("direct email without an organization provider fails with a setup prompt", async () => {
  const result = await sendOrganizationEmail(null, emailInput);
  assert.match(result.error, /provider in Settings/);
});

test("team invitations always use the platform Resend credential", async () => {
  const previousKey = process.env.RESEND_API_KEY;
  const previousFetch = global.fetch;
  let authorization;
  process.env.RESEND_API_KEY = "platform-key";
  global.fetch = async (_url, init) => {
    authorization = init.headers.Authorization;
    return Response.json({ id: "invite-email" });
  };
  try {
    const result = await sendInvitationEmail({
      to: "invitee@example.com",
      organizationName: "Acme",
      organizationTag: "acme",
      inviterName: "Owner",
      acceptUrl: "https://sales.example.com/accept-invite?token=token",
      expiresAt: new Date().toISOString(),
    });
    assert.deepEqual(result, { sent: true, error: null });
    assert.equal(authorization, "Bearer platform-key");
  } finally {
    global.fetch = previousFetch;
    if (previousKey === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = previousKey;
  }
});
