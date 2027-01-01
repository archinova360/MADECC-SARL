import { pool, getOrInitPool } from '../../db/index.ts';
import { ensureSaasTables } from '../../db/ensureSaasTables.ts';
import {
  sendEmail,
  sendNotificationEmail,
  resolveSmtpSettings,
  type MailDispatchResult,
} from '../mailService.ts';

function escapeHtml(val: unknown): string {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeHref(url: unknown): string {
  const s = String(url ?? '').trim();
  if (/^https?:\/\//i.test(s) || /^mailto:/i.test(s) || s.startsWith('/')) {
    return escapeHtml(s);
  }
  return '#';
}

export interface TenantEmailBrand {
  businessName: string;
  primaryColor?: string;
  secondaryColor?: string;
  contactEmail?: string;
  contactPhone?: string;
  address?: string;
  websiteUrl?: string;
}

/**
 * Generates an independently branded HTML email template for a tenant.
 * Never copies MADECC Group name, logo, or legal details into tenant communications.
 */
export function buildTenantBrandedEmailHtml(params: {
  brand: TenantEmailBrand;
  title: string;
  badge?: string;
  recipientName?: string;
  leadParagraph?: string;
  sectionsHtml: string;
  actionButton?: { label: string; url: string };
  footerNote?: string;
}): string {
  const name = escapeHtml(params.brand.businessName || 'Workspace Notification');
  const primary = /^#[0-9a-f]{3,8}$/i.test(params.brand.primaryColor || '') ? params.brand.primaryColor! : '#0f172a';
  const accent = /^#[0-9a-f]{3,8}$/i.test(params.brand.secondaryColor || '') ? params.brand.secondaryColor! : '#f59e0b';
  const email = params.brand.contactEmail ? escapeHtml(params.brand.contactEmail) : '';
  const phone = params.brand.contactPhone ? escapeHtml(params.brand.contactPhone) : '';
  const address = params.brand.address ? escapeHtml(params.brand.address) : '';

  return `
    <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;max-width:620px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:14px;overflow:hidden;color:#0f172a;">
      <div style="background:${primary};padding:24px 28px;text-align:center;border-bottom:4px solid ${accent};">
        <h1 style="color:#ffffff;margin:0;font-size:21px;font-weight:800;letter-spacing:0.04em;">${name}</h1>
        ${params.badge ? `<p style="color:#e2e8f0;margin:6px 0 0;font-size:11px;font-family:monospace;letter-spacing:0.12em;text-transform:uppercase;">${escapeHtml(params.badge)}</p>` : ''}
      </div>
      <div style="padding:26px 28px;">
        <h2 style="color:#0f172a;margin:0 0 14px;font-size:19px;font-weight:700;">${escapeHtml(params.title)}</h2>
        ${params.recipientName ? `<p style="font-size:15px;margin:0 0 12px;">Hello <strong>${escapeHtml(params.recipientName)}</strong>,</p>` : ''}
        ${params.leadParagraph ? `<p style="font-size:14px;margin:0 0 18px;line-height:1.6;color:#334155;">${escapeHtml(params.leadParagraph)}</p>` : ''}
        ${params.sectionsHtml}
        ${params.actionButton ? `
          <div style="text-align:center;margin:24px 0 14px;">
            <a href="${safeHref(params.actionButton.url)}" style="background:${accent};color:#0f172a;font-weight:700;font-size:14px;text-decoration:none;padding:12px 26px;border-radius:8px;display:inline-block;">${escapeHtml(params.actionButton.label)}</a>
          </div>
        ` : ''}
        <hr style="border:0;border-top:1px solid #e2e8f0;margin:24px 0 16px;" />
        <div style="font-size:12px;color:#64748b;line-height:1.6;">
          <p style="margin:0 0 4px;"><strong>${name}</strong>${address ? ` &bull; ${address}` : ''}</p>
          ${email || phone ? `<p style="margin:0 0 4px;">${email ? `Email: <a href="mailto:${email}" style="color:${primary};text-decoration:none;">${email}</a>` : ''}${email && phone ? ' &bull; ' : ''}${phone ? `Tel: ${phone}` : ''}</p>` : ''}
          <p style="margin:0;font-size:11px;color:#94a3b8;">${escapeHtml(params.footerNote || `Sent on behalf of ${params.brand.businessName}.`)}</p>
        </div>
      </div>
    </div>
  `;
}

async function logEmailDelivery(entry: {
  tenantId?: number | null;
  category: string;
  recipient: string;
  subject: string;
  result: MailDispatchResult;
  attempts: number;
  text: string;
  html: string;
}): Promise<void> {
  const activePool = pool || getOrInitPool();
  if (!activePool) return;
  try {
    await ensureSaasTables();
    const status = entry.result.ok
      ? 'SENT'
      : entry.result.configured
        ? 'RETRY_QUEUED'
        : 'FAILED';
    await activePool.query(
      `INSERT INTO email_delivery_logs (
         tenant_id, category, recipient, subject, status, provider_source,
         message_id, attempts, error_message, payload_text, payload_html, last_attempt_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,NOW())`,
      [
        entry.tenantId ?? null,
        entry.category,
        String(entry.recipient || '').slice(0, 320),
        String(entry.subject || '').slice(0, 300),
        status,
        entry.result.source || 'unconfigured',
        entry.result.messageId || null,
        entry.attempts,
        entry.result.error ? String(entry.result.error).slice(0, 1000) : null,
        entry.result.ok ? null : String(entry.text || '').slice(0, 4000),
        entry.result.ok ? null : String(entry.html || '').slice(0, 12000),
      ]
    );
  } catch (err) {
    console.warn('[EMAIL_LOG_WRITE_WARN]', err);
  }
}

/**
 * Sends an email via the existing configured SMTP service, with bounded retry
 * on transient failures and full Neon PostgreSQL delivery logging.
 * Never exposes SMTP credentials.
 */
export async function sendLoggedEmail(params: {
  tenantId?: number | null;
  category: string;
  to: string;
  subject: string;
  text: string;
  html: string;
  replyTo?: string;
  isAdminNotification?: boolean;
  maxAttempts?: number;
}): Promise<MailDispatchResult> {
  const maxAttempts = Math.max(1, Math.min(3, params.maxAttempts ?? 2));
  let lastRes: MailDispatchResult = {
    ok: false,
    configured: false,
    source: 'unconfigured',
    error: 'Not attempted',
  };

  let attempts = 0;
  for (let i = 0; i < maxAttempts; i++) {
    attempts = i + 1;
    lastRes = params.isAdminNotification
      ? await sendNotificationEmail(params.subject, params.text, params.html, {
          to: params.to,
          replyTo: params.replyTo,
          skipDeliveryLog: true,
        })
      : await sendEmail(params.to, params.subject, params.text, params.html, {
          replyTo: params.replyTo,
          skipDeliveryLog: true,
        });

    if (lastRes.ok || !lastRes.configured) break;
    const code = String(lastRes.code || '').toUpperCase();
    // Do not retry authentication errors
    if (code === 'EAUTH') break;
    await new Promise((r) => setTimeout(r, 300 * (i + 1)));
  }

  await logEmailDelivery({
    tenantId: params.tenantId ?? null,
    category: params.category,
    recipient: params.to,
    subject: params.subject,
    result: lastRes,
    attempts,
    text: params.text,
    html: params.html,
  });

  return lastRes;
}

/**
 * Retries queued/failed SMTP deliveries (up to 3 total attempts).
 */
export async function retryQueuedEmails(limit = 20): Promise<{
  attempted: number;
  succeeded: number;
  failed: number;
}> {
  const activePool = pool || getOrInitPool();
  if (!activePool) return { attempted: 0, succeeded: 0, failed: 0 };
  await ensureSaasTables();
  const cfg = await resolveSmtpSettings();
  if (!cfg.enabled || !cfg.pass) {
    return { attempted: 0, succeeded: 0, failed: 0 };
  }

  const rowsRes = await activePool.query(
    `SELECT id, recipient, subject, payload_text, payload_html, attempts
     FROM email_delivery_logs
     WHERE status = 'RETRY_QUEUED' AND attempts < 3 AND payload_html IS NOT NULL
     ORDER BY id ASC
     LIMIT $1`,
    [Math.max(1, Math.min(50, limit))]
  );

  let succeeded = 0;
  let failed = 0;
  for (const row of rowsRes.rows) {
    const res = await sendEmail(
      String(row.recipient),
      String(row.subject),
      String(row.payload_text || ''),
      String(row.payload_html || ''),
      { skipDeliveryLog: true }
    );
    const nextAttempts = Number(row.attempts || 1) + 1;
    if (res.ok) {
      succeeded++;
      await activePool.query(
        `UPDATE email_delivery_logs
         SET status = 'SENT', message_id = $1, attempts = $2, error_message = NULL,
             payload_text = NULL, payload_html = NULL, last_attempt_at = NOW()
         WHERE id = $3`,
        [res.messageId || null, nextAttempts, row.id]
      );
    } else {
      failed++;
      const nextStatus = nextAttempts >= 3 ? 'FAILED' : 'RETRY_QUEUED';
      await activePool.query(
        `UPDATE email_delivery_logs
         SET status = $1, attempts = $2, error_message = $3, last_attempt_at = NOW()
         WHERE id = $4`,
        [nextStatus, nextAttempts, String(res.error || 'SMTP retry failed').slice(0, 1000), row.id]
      );
    }
  }

  return { attempted: rowsRes.rows.length, succeeded, failed };
}
