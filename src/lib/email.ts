/**
 * Central email utility for MADECC GROUP
 * Uses live database-persisted SMTP settings (encrypted at rest) with environment variable fallback.
 * Returns false honestly when SMTP is not configured or delivery fails.
 */
import {
  sendEmail as smtpSendEmail,
  sendNotificationEmail as smtpSendNotificationEmail,
  getTransporter,
  getActiveTransporter,
  invalidateMailTransporter,
  SMTP_CANONICAL_USER,
  buildBrandedHtmlTemplate
} from '../server/mailService.ts';

export async function sendEmail(
  to: string,
  subject: string,
  text: string,
  html?: string,
  options?: any
): Promise<boolean> {
  try {
    const formattedHtml = html || `<div style="font-family: Arial, sans-serif; padding: 20px; color: #333;">${text.replace(/\n/g, '<br/>')}</div>`;
    const result = await smtpSendEmail(to, subject, text, formattedHtml, options);
    return Boolean(result?.ok);
  } catch (err) {
    console.error(`[EMAIL_DISPATCH_FAILED] To: ${to} | Subject: ${subject}:`, err);
    return false;
  }
}

export async function sendNotificationEmail(
  subject: string,
  text: string,
  html?: string,
  options?: any
): Promise<boolean> {
  try {
    const targetAdmin = options?.to || process.env.ADMIN_EMAIL || process.env.ADMIN_NOTIFICATION_EMAIL || undefined;
    const formattedHtml = html || `<div style="font-family: Arial, sans-serif; padding: 20px; color: #333;">${text.replace(/\n/g, '<br/>')}</div>`;
    const result = await smtpSendNotificationEmail(subject, text, formattedHtml, {
      ...options,
      ...(targetAdmin ? { to: targetAdmin } : {}),
    });
    return Boolean(result?.ok);
  } catch (err) {
    console.error(`[ADMIN_NOTIFICATION_FAILED] Subject: ${subject}:`, err);
    return false;
  }
}

export { getTransporter, getActiveTransporter, invalidateMailTransporter, SMTP_CANONICAL_USER, buildBrandedHtmlTemplate };
