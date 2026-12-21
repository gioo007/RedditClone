import nodemailer from 'nodemailer';
import { env } from '../config/env.js';
import { ApiError } from '../utils/ApiError.js';

let customMailSender = null;
let cachedTransport = null;
let cachedTransportKey = '';

export function setMailSender(fn) {
  customMailSender = fn;
}

export function resetMailSender() {
  customMailSender = null;
}

function escapeHtml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getTransporter() {
  const key = `${env.smtpHost}:${env.smtpPort}:${env.smtpSecure}:${env.smtpUser}:${env.smtpPass}`;
  if (cachedTransport && cachedTransportKey === key) {
    return cachedTransport;
  }

  cachedTransport = nodemailer.createTransport({
    host: env.smtpHost,
    port: env.smtpPort,
    secure: env.smtpSecure,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
    ...(env.smtpUser
      ? {
          auth: {
            user: env.smtpUser,
            pass: env.smtpPass,
          },
        }
      : {}),
  });
  cachedTransportKey = key;
  return cachedTransport;
}

export async function sendMail({ to, subject, text, html }) {
  if (customMailSender) {
    await customMailSender({ to, subject, text, html });
    return { delivered: true, transport: 'custom' };
  }

  if (env.smtpHost) {
    const transporter = getTransporter();
    await transporter.sendMail({
      from: env.mailFrom,
      to,
      subject,
      text,
      html,
    });
    return { delivered: true, transport: 'smtp' };
  }

  if (env.nodeEnv !== 'production') {
    console.info(`[mail:dev] To: ${to} | Subject: ${subject}\n${text}`);
    return { delivered: true, transport: 'console' };
  }

  throw ApiError.internal('Email delivery is not configured on the server');
}

export async function sendPasswordCodeEmail({ to, username, code, purpose }) {
  const isForgot = purpose === 'forgot';
  const isSignup = purpose === 'signup';
  const subject = isSignup
    ? 'Verify your HivePost email'
    : isForgot
      ? 'Your HivePost password reset code'
      : 'Your HivePost password change code';
  const spacedCode = `${code.slice(0, 3)} ${code.slice(3)}`;
  const actionLabel = isSignup
    ? 'verify your email and finish creating your account'
    : isForgot
      ? 'reset your password'
      : 'change your password';

  const text = [
    `Hi u/${username},`,
    '',
    `Use this 6-digit verification code to ${actionLabel} on HivePost:`,
    '',
    `    ${spacedCode}`,
    '',
    'This code expires in 15 minutes. If you did not request this, you can safely ignore this email.',
  ].join('\n');

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 480px; margin: 0 auto; padding: 24px; color: #1f170e; background: #fffdf8; border: 1px solid #e7dbc5; border-radius: 16px;">
      <h2 style="margin: 0 0 12px; font-size: 20px; color: #1f170e;">Hive<span style="color: #e07a00;">Post</span></h2>
      <p style="margin: 0 0 16px; font-size: 14px; line-height: 1.5; color: #5c4b37;">
        Hi <strong>u/${escapeHtml(username)}</strong>, use the 6-digit verification code below to ${actionLabel}:
      </p>
      <div style="margin: 20px 0; padding: 16px; text-align: center; background: #fff3d6; border: 1px solid #f59e0b; border-radius: 12px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 28px; font-weight: 800; letter-spacing: 6px; color: #1f170e;">
        ${spacedCode}
      </div>
      <p style="margin: 0; font-size: 12px; line-height: 1.5; color: #7c6952;">
        This code expires in 15 minutes. If you didn&rsquo;t request this, you can safely ignore this email.
      </p>
    </div>
  `.trim();

  return sendMail({ to, subject, text, html });
}
