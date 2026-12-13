const nodemailer = require("nodemailer");

const MAX_TEST_OUTBOX_SIZE = 500;
const testOutbox = [];
let gmailTransporter = null;

function getGmailTransporter(user, pass) {
  if (!gmailTransporter) {
    gmailTransporter = nodemailer.createTransport({
      service: "gmail",
      auth: { user, pass },
    });
  }
  return gmailTransporter;
}

function getClientBaseUrl() {
  return (process.env.CLIENT_URL || "http://localhost:3000").replace(
    /\/+$/,
    ""
  );
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function maskEmail(email) {
  if (typeof email !== "string" || !email.includes("@")) {
    return "***";
  }
  const [local, domain] = email.split("@");
  const prefix = local.slice(0, Math.min(2, local.length));
  return `${prefix}***@${domain}`;
}

function __getTestOutbox() {
  return [...testOutbox];
}

function __clearTestOutbox() {
  testOutbox.length = 0;
}

async function deliverEmail({ to, subject, type, token = null, link = null, html, text }) {
  const sentAt = new Date().toISOString();

  if (process.env.NODE_ENV === "test") {
    if (testOutbox.length >= MAX_TEST_OUTBOX_SIZE) {
      testOutbox.shift();
    }
    testOutbox.push({
      to,
      subject,
      type,
      token,
      link,
      html,
      text,
      sentAt,
    });
    return { delivered: true, provider: "test-outbox" };
  }

  const gmailUser =
    typeof process.env.GMAIL_USER === "string"
      ? process.env.GMAIL_USER.trim()
      : "";
  const gmailPass =
    typeof process.env.GMAIL_APP_PASSWORD === "string"
      ? process.env.GMAIL_APP_PASSWORD.trim()
      : "";

  if (gmailUser && gmailPass) {
    const emailFrom =
      process.env.EMAIL_FROM && !process.env.EMAIL_FROM.includes("resend.dev")
        ? process.env.EMAIL_FROM
        : `AI Assistant Security <${gmailUser}>`;
    try {
      const transporter = getGmailTransporter(gmailUser, gmailPass);
      await transporter.sendMail({
        from: emailFrom,
        to,
        subject,
        html,
        text,
      });
      return { delivered: true, provider: "gmail-smtp" };
    } catch (err) {
      console.warn(
        `[mailService] Gmail SMTP delivery failed for type=${type} to=${maskEmail(to)}: ${err.message}`
      );
      return { delivered: false, provider: "gmail-smtp" };
    }
  }

  const resendApiKey =
    typeof process.env.RESEND_API_KEY === "string"
      ? process.env.RESEND_API_KEY.trim()
      : "";

  if (resendApiKey) {
    const emailFrom =
      process.env.EMAIL_FROM || "AI Assistant Security <onboarding@resend.dev>";
    try {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: emailFrom,
          to: [to],
          subject,
          html,
          text,
        }),
        signal: AbortSignal.timeout(10000),
      });

      if (!response.ok) {
        console.warn(
          `[mailService] Resend API returned status ${response.status} for type=${type} to=${maskEmail(to)}`
        );
      }

      return {
        delivered: response.ok,
        provider: "resend",
        status: response.status,
      };
    } catch (err) {
      console.warn(
        `[mailService] Resend delivery failed for type=${type} to=${maskEmail(to)}: ${err.message}`
      );
      return { delivered: false, provider: "resend" };
    }
  }

  const webhookUrl =
    typeof process.env.MAIL_WEBHOOK_URL === "string"
      ? process.env.MAIL_WEBHOOK_URL.trim()
      : "";

  if (webhookUrl) {
    try {
      const headers = { "Content-Type": "application/json" };
      if (process.env.MAIL_WEBHOOK_SECRET) {
        headers["x-mail-webhook-secret"] = process.env.MAIL_WEBHOOK_SECRET;
      }

      const response = await fetch(webhookUrl, {
        method: "POST",
        headers,
        body: JSON.stringify({
          to,
          subject,
          type,
          link,
          html,
          text,
          sentAt,
        }),
        signal: AbortSignal.timeout(10000),
      });

      if (!response.ok) {
        console.warn(
          `[mailService] Webhook returned status ${response.status} for type=${type} to=${maskEmail(to)}`
        );
      }

      return {
        delivered: response.ok,
        provider: "webhook",
        status: response.status,
      };
    } catch (err) {
      console.warn(
        `[mailService] Webhook delivery failed for type=${type} to=${maskEmail(to)}: ${err.message}`
      );
      return { delivered: false, provider: "webhook" };
    }
  }

  console.info(
    `[mailService] No external mail provider configured; skipped delivery for type=${type} to=${maskEmail(to)}`
  );
  return { delivered: false, provider: "none" };
}

async function sendVerificationEmail({ to, name, token }) {
  const link = `${getClientBaseUrl()}/verify-email?token=${encodeURIComponent(
    token
  )}`;
  const safeName = escapeHtml(name || "there");
  const safeLink = escapeHtml(link);

  const subject = "Verify your email address";
  const text = `Hi ${name || "there"},\n\nPlease verify your email address by visiting the link below (valid for 24 hours):\n${link}\n\nIf you did not create this account, you can safely ignore this email.`;
  const html = `
    <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #111827;">
      <h2>Verify your email address</h2>
      <p>Hi ${safeName},</p>
      <p>Thanks for registering. Click the button below to verify your email address (this link expires in 24 hours):</p>
      <p><a href="${safeLink}" style="display:inline-block;padding:10px 18px;background:#2563eb;color:#ffffff;text-decoration:none;border-radius:6px;">Verify Email</a></p>
      <p>Or copy and paste this URL into your browser:<br /><span>${safeLink}</span></p>
      <p>If you did not create this account, you can safely ignore this message.</p>
    </div>
  `.trim();

  return deliverEmail({
    to,
    subject,
    type: "email_verification",
    token,
    link,
    html,
    text,
  });
}

async function sendPasswordResetEmail({ to, name, token }) {
  const link = `${getClientBaseUrl()}/reset-password?token=${encodeURIComponent(
    token
  )}`;
  const safeName = escapeHtml(name || "there");
  const safeLink = escapeHtml(link);

  const subject = "Reset your password";
  const text = `Hi ${name || "there"},\n\nWe received a request to reset your password. Use the link below within 15 minutes:\n${link}\n\nIf you did not request a password reset, you can safely ignore this email.`;
  const html = `
    <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #111827;">
      <h2>Reset your password</h2>
      <p>Hi ${safeName},</p>
      <p>We received a request to reset your password. This link is single-use and expires in 15 minutes:</p>
      <p><a href="${safeLink}" style="display:inline-block;padding:10px 18px;background:#2563eb;color:#ffffff;text-decoration:none;border-radius:6px;">Reset Password</a></p>
      <p>Or copy and paste this URL into your browser:<br /><span>${safeLink}</span></p>
      <p>If you did not request this, you can safely ignore this email.</p>
    </div>
  `.trim();

  return deliverEmail({
    to,
    subject,
    type: "password_reset",
    token,
    link,
    html,
    text,
  });
}

async function sendSecurityAlertEmail({ to, name, alert }) {
  const link = `${getClientBaseUrl()}/security`;
  const title = alert && alert.title ? alert.title : "Account Security Notice";
  const message =
    alert && alert.message
      ? alert.message
      : "New security activity was detected on your account.";
  const safeName = escapeHtml(name || "there");
  const safeTitle = escapeHtml(title);
  const safeMessage = escapeHtml(message);
  const safeLink = escapeHtml(link);

  const subject = `[Security Alert] ${title}`;
  const text = `Hi ${name || "there"},\n\n${title}\n${message}\n\nReview your account security activity at: ${link}`;
  const html = `
    <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #111827;">
      <h2>${safeTitle}</h2>
      <p>Hi ${safeName},</p>
      <p>${safeMessage}</p>
      <p><a href="${safeLink}" style="display:inline-block;padding:10px 18px;background:#dc2626;color:#ffffff;text-decoration:none;border-radius:6px;">Open Security Center</a></p>
    </div>
  `.trim();

  return deliverEmail({
    to,
    subject,
    type: "security_alert",
    token: null,
    link,
    html,
    text,
  });
}

module.exports = {
  getClientBaseUrl,
  sendVerificationEmail,
  sendPasswordResetEmail,
  sendSecurityAlertEmail,
  __getTestOutbox,
  __clearTestOutbox,
};

