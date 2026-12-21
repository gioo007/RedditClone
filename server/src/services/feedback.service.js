import { env } from '../config/env.js';
import { Feedback } from '../models/Feedback.js';
import { sendMail } from './mail.service.js';

let customWebhookSender = null;

export function setFeedbackWebhookSender(fn) {
  customWebhookSender = fn;
}

export function resetFeedbackWebhookSender() {
  customWebhookSender = null;
}

function escapeHtml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function categoryLabel(category) {
  if (category === 'bug') return 'Bug Report';
  if (category === 'feature') return 'Feature Request';
  return 'Other Feedback';
}

async function sendWebhookAlert(url, payload) {
  if (customWebhookSender) {
    await customWebhookSender(url, payload);
    return;
  }

  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) {
    throw new Error(`Webhook responded with HTTP ${response.status}`);
  }
}

async function dispatchFeedbackAlerts(doc, username) {
  const notifyEmail =
    env.feedbackNotifyEmail || (env.smtpHost && env.smtpUser ? env.smtpUser.trim() : '');
  const webhookUrl = env.feedbackWebhookUrl;
  if (!notifyEmail && !webhookUrl) return;

  const label = categoryLabel(doc.category);
  const reporter = username
    ? `u/${username}`
    : doc.contactEmail
      ? `Guest (${doc.contactEmail})`
      : 'Anonymous guest';

  const tasks = [];

  if (notifyEmail) {
    const emailSubject = `[HivePost ${label}] ${doc.subject}`.replace(/[\r\n]+/g, ' ');
    const text = [
      `Category: ${label}`,
      `From: ${reporter}`,
      doc.contactEmail ? `Contact Email: ${doc.contactEmail}` : null,
      doc.pageUrl ? `Page: ${doc.pageUrl}` : null,
      doc.userAgent ? `User-Agent: ${doc.userAgent}` : null,
      `Feedback ID: ${String(doc._id)}`,
      '',
      doc.message,
    ]
      .filter(Boolean)
      .join('\n');

    const html = `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 560px; margin: 0 auto; padding: 20px; color: #1f170e; background: #fffdf8; border: 1px solid #e7dbc5; border-radius: 14px;">
        <h2 style="margin: 0 0 8px; font-size: 18px;">Hive<span style="color: #e07a00;">Post</span> · ${escapeHtml(label)}</h2>
        <p style="margin: 0 0 12px; font-size: 15px; font-weight: 700;">${escapeHtml(doc.subject)}</p>
        <p style="margin: 0 0 14px; font-size: 12px; color: #5c4b37;">
          <strong>From:</strong> ${escapeHtml(reporter)}
          ${doc.pageUrl ? `<br/><strong>Page:</strong> ${escapeHtml(doc.pageUrl)}` : ''}
        </p>
        <div style="padding: 14px; background: #f8f3e8; border: 1px solid #e7dbc5; border-radius: 10px; white-space: pre-wrap; font-size: 14px; line-height: 1.5;">${escapeHtml(doc.message)}</div>
      </div>
    `.trim();

    tasks.push(
      sendMail({ to: notifyEmail, subject: emailSubject, text, html }).catch((err) => {
        console.warn('[feedback] Failed to send email alert:', err?.message || err);
      })
    );
  }

  if (webhookUrl) {
    const summaryLine = `**[HivePost ${label}]** ${doc.subject}\nFrom: ${reporter}${
      doc.pageUrl ? `\nPage: ${doc.pageUrl}` : ''
    }\n\n${doc.message.slice(0, 1200)}`;
    const webhookPayload = {
      content: summaryLine,
      text: summaryLine,
      allowed_mentions: { parse: [] },
      feedback: {
        id: String(doc._id),
        category: doc.category,
        subject: doc.subject,
        message: doc.message,
        pageUrl: doc.pageUrl,
        contactEmail: doc.contactEmail,
        username: username || null,
        createdAt: doc.createdAt,
      },
    };
    tasks.push(
      sendWebhookAlert(webhookUrl, webhookPayload).catch((err) => {
        console.warn('[feedback] Failed to send webhook alert:', err?.message || err);
      })
    );
  }

  await Promise.allSettled(tasks);
}

export async function createFeedbackEntry({
  category,
  subject,
  message,
  pageUrl = '',
  contactEmail = '',
  userAgent = '',
  user = null,
}) {
  const doc = await Feedback.create({
    category,
    subject,
    message,
    pageUrl: String(pageUrl || '').slice(0, 500),
    userAgent: String(userAgent || '').slice(0, 500),
    contactEmail: String(contactEmail || '')
      .trim()
      .toLowerCase()
      .slice(0, 254),
    user: user?._id || null,
    status: 'open',
  });

  // Fire-and-forget alert delivery so user submissions are never delayed or failed by alert channels.
  void dispatchFeedbackAlerts(doc, user?.username || null);

  return {
    _id: String(doc._id),
    category: doc.category,
    subject: doc.subject,
    message: doc.message,
    pageUrl: doc.pageUrl,
    contactEmail: doc.contactEmail,
    user: doc.user ? String(doc.user) : null,
    status: doc.status,
    createdAt: doc.createdAt,
  };
}
