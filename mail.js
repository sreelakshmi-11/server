import nodemailer from "nodemailer";

const MAIL_HOST = process.env.MAIL_HOST;
const MAIL_PORT = parseInt(process.env.MAIL_PORT || "587", 10);
const MAIL_USER = process.env.MAIL_USER;
const MAIL_PASSWORD = process.env.MAIL_PASSWORD;
const MAIL_FROM = process.env.MAIL_FROM || MAIL_USER || "noreply@example.com";

let transporter = null;

function getTransporter() {
  if (transporter) return transporter;
  if (!MAIL_HOST || !MAIL_USER || !MAIL_PASSWORD) return null;
  transporter = nodemailer.createTransport({
    host: MAIL_HOST,
    port: MAIL_PORT,
    secure: MAIL_PORT === 465,
    auth: {
      user: MAIL_USER,
      pass: MAIL_PASSWORD,
    },
  });
  return transporter;
}

export function isMailConfigured() {
  return !!(MAIL_HOST && MAIL_USER && MAIL_PASSWORD);
}

/**
 * Send an email. Returns true if sent, false if mail not configured.
 */
export async function sendMail({ to, subject, text, html }) {
  const trans = getTransporter();
  if (!trans) return false;
  await trans.sendMail({
    from: MAIL_FROM,
    to,
    subject,
    text: text || undefined,
    html: html || undefined,
  });
  return true;
}

const OTP_SUBJECT = "Your Ctruh verification code";
const OTP_TEXT_TEMPLATE = (code) =>
  `Your verification code is: ${code}\n\nIt expires in 10 minutes. If you didn't request this, you can ignore this email.`;

const OTP_HTML_TEMPLATE = (code) =>
  `<!DOCTYPE html><html><body style="font-family:sans-serif;"><p>Your verification code is: <strong>${code}</strong></p><p>It expires in 10 minutes.</p><p>If you didn't request this, you can ignore this email.</p></body></html>`;

export async function sendOtpEmail(to, otp) {
  return sendMail({
    to,
    subject: OTP_SUBJECT,
    text: OTP_TEXT_TEMPLATE(otp),
    html: OTP_HTML_TEMPLATE(otp),
  });
}
