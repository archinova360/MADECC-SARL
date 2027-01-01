import nodemailer from 'nodemailer';
import { getSmtpDbCredentials, type SmtpConfigRecord } from '../db/ensureSiteSettings.ts';

export const SMTP_CANONICAL_USER = 'kreboya603@gmail.com';

export interface ResolvedSmtpSettings {
  source: 'database' | 'env' | 'unconfigured';
  enabled: boolean;
  host: string;
  port: number;
  encryption: 'ssl' | 'starttls' | 'none';
  user: string;
  pass: string;
  fromEmail: string;
  fromName: string;
  replyTo: string;
  adminNotifyEmail: string;
  decryptionFailed?: boolean;
}

export interface MailDispatchResult {
  ok: boolean;
  configured: boolean;
  source: 'database' | 'env' | 'unconfigured';
  messageId?: string;
  error?: string;
  code?: string;
}

let cachedTransporter: nodemailer.Transporter | null = null;
let cachedSignature = '';

/**
 * Forces the cached SMTP transporter to rebuild on the next mail send
 * (called immediately whenever an admin saves updated SMTP settings).
 */
export function invalidateMailTransporter(): void {
  if (cachedTransporter && typeof cachedTransporter.close === 'function') {
    try {
      cachedTransporter.close();
    } catch {
      // Ignore close errors
    }
  }
  cachedTransporter = null;
  cachedSignature = '';
}

function buildConfigSignature(cfg: ResolvedSmtpSettings): string {
  return [
    cfg.source,
    cfg.host,
    cfg.port,
    cfg.encryption,
    cfg.user,
    cfg.pass.length,
    cfg.pass.slice(-4),
  ].join('|');
}

function inferEncryption(port: number, raw?: string): 'ssl' | 'starttls' | 'none' {
  const norm = String(raw || '').trim().toLowerCase();
  if (norm === 'ssl' || norm === 'tls_implicit' || norm === 'smtps') return 'ssl';
  if (norm === 'none' || norm === 'plain') return 'none';
  if (norm === 'starttls' || norm === 'tls') return 'starttls';
  return port === 465 ? 'ssl' : 'starttls';
}

/**
 * Resolves live SMTP settings from Neon PostgreSQL first, falling back to
 * server environment variables (`SMTP_*`). Never exposes passwords in APIs.
 */
export async function resolveSmtpSettings(): Promise<ResolvedSmtpSettings> {
  try {
    const dbCreds = await getSmtpDbCredentials();
    const cfg: SmtpConfigRecord = dbCreds.config || {};
    if (cfg.host && cfg.username && dbCreds.password && cfg.enabled !== false) {
      const port = Number(cfg.port) || 587;
      return {
        source: 'database',
        enabled: true,
        host: cfg.host.trim(),
        port,
        encryption: inferEncryption(port, cfg.encryption),
        user: cfg.username.trim(),
        pass: dbCreds.password,
        fromEmail: (cfg.fromEmail || cfg.username).trim(),
        fromName: (cfg.fromName || 'MADECC GROUP').trim(),
        replyTo: (cfg.replyTo || cfg.fromEmail || cfg.username).trim(),
        adminNotifyEmail: (cfg.adminNotifyEmail || cfg.username || SMTP_CANONICAL_USER).trim(),
        decryptionFailed: dbCreds.decryptionFailed,
      };
    }
    if (dbCreds.decryptionFailed) {
      console.warn('[SMTP] Encrypted DB password could not be decrypted. Check INTEGRATION_ENCRYPTION_KEY.');
    }
  } catch (err: any) {
    console.warn('[SMTP] DB SMTP lookup skipped, checking environment variables:', err?.message || err);
  }

  const envHost = String(process.env.SMTP_HOST || '').trim();
  const envPort = parseInt(String(process.env.SMTP_PORT || '587'), 10) || 587;
  const envUser = String(process.env.SMTP_USER || '').trim();
  const envPass = String(process.env.SMTP_PASS || process.env.SMTP_PASSWORD || '').trim();
  const envFrom = String(process.env.SMTP_FROM || envUser || SMTP_CANONICAL_USER).trim();
  const envAdmin = String(process.env.ADMIN_EMAIL || envUser || SMTP_CANONICAL_USER).trim();

  if (envHost && envUser && envPass) {
    return {
      source: 'env',
      enabled: true,
      host: envHost,
      port: envPort,
      encryption: inferEncryption(envPort, process.env.SMTP_ENCRYPTION),
      user: envUser,
      pass: envPass,
      fromEmail: envFrom,
      fromName: String(process.env.SMTP_FROM_NAME || 'MADECC GROUP').trim(),
      replyTo: String(process.env.SMTP_REPLY_TO || envUser).trim(),
      adminNotifyEmail: envAdmin,
    };
  }

  // Legacy Gmail convenience fallback if SMTP_PASS is set without SMTP_HOST
  if (envPass) {
    const fallbackUser = envUser || SMTP_CANONICAL_USER;
    return {
      source: 'env',
      enabled: true,
      host: 'smtp.gmail.com',
      port: 465,
      encryption: 'ssl',
      user: fallbackUser,
      pass: envPass,
      fromEmail: envFrom || fallbackUser,
      fromName: String(process.env.SMTP_FROM_NAME || 'MADECC GROUP').trim(),
      replyTo: String(process.env.SMTP_REPLY_TO || fallbackUser).trim(),
      adminNotifyEmail: envAdmin,
    };
  }

  return {
    source: 'unconfigured',
    enabled: false,
    host: envHost || 'smtp.gmail.com',
    port: envPort || 587,
    encryption: inferEncryption(envPort || 587, process.env.SMTP_ENCRYPTION),
    user: envUser || SMTP_CANONICAL_USER,
    pass: '',
    fromEmail: envFrom,
    fromName: 'MADECC GROUP',
    replyTo: envAdmin,
    adminNotifyEmail: envAdmin,
  };
}

function createTransportFromConfig(cfg: ResolvedSmtpSettings): nodemailer.Transporter {
  const isServerless = Boolean(
    process.env.NETLIFY === 'true' ||
      process.env.NETLIFY === '1' ||
      process.env.VERCEL === '1' ||
      process.env.VERCEL === 'true' ||
      process.env.AWS_LAMBDA_FUNCTION_NAME
  );
  const connectionTimeout = isServerless ? 5000 : 10000;
  const greetingTimeout = isServerless ? 4500 : 8000;
  const socketTimeout = isServerless ? 6000 : 12000;

  const isGmail = cfg.host.toLowerCase().includes('gmail') || cfg.user.toLowerCase().endsWith('@gmail.com');
  if (isGmail && cfg.port === 465) {
    return nodemailer.createTransport({
      service: 'gmail',
      auth: { user: cfg.user, pass: cfg.pass },
      connectionTimeout,
      greetingTimeout,
      socketTimeout,
    });
  }
  return nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.encryption === 'ssl',
    requireTLS: cfg.encryption === 'starttls',
    auth: { user: cfg.user, pass: cfg.pass },
    connectionTimeout,
    greetingTimeout,
    socketTimeout,
  });
}

export async function getActiveTransporter(): Promise<{
  transporter: nodemailer.Transporter | null;
  config: ResolvedSmtpSettings;
}> {
  const config = await resolveSmtpSettings();
  if (!config.enabled || !config.pass || !config.host || !config.user) {
    return { transporter: null, config };
  }
  const sig = buildConfigSignature(config);
  if (cachedTransporter && cachedSignature === sig) {
    return { transporter: cachedTransporter, config };
  }
  invalidateMailTransporter();
  cachedTransporter = createTransportFromConfig(config);
  cachedSignature = sig;
  return { transporter: cachedTransporter, config };
}

/**
 * Legacy synchronous accessor kept for compatibility; prefers env vars only.
 * New code should always use `getActiveTransporter()` so DB settings are honored.
 */
export function getTransporter(): nodemailer.Transporter | null {
  const envPass = String(process.env.SMTP_PASS || process.env.SMTP_PASSWORD || '').trim();
  if (!envPass) return null;
  const envHost = String(process.env.SMTP_HOST || 'smtp.gmail.com').trim();
  const envPort = parseInt(String(process.env.SMTP_PORT || '587'), 10) || 587;
  const envUser = String(process.env.SMTP_USER || SMTP_CANONICAL_USER).trim();
  return createTransportFromConfig({
    source: 'env',
    enabled: true,
    host: envHost,
    port: envPort,
    encryption: inferEncryption(envPort, process.env.SMTP_ENCRYPTION),
    user: envUser,
    pass: envPass,
    fromEmail: envUser,
    fromName: 'MADECC GROUP',
    replyTo: envUser,
    adminNotifyEmail: envUser,
  });
}

export async function testSmtpConnection(override?: Partial<ResolvedSmtpSettings>): Promise<{
  ok: boolean;
  source: string;
  host: string;
  port: number;
  encryption: string;
  message: string;
  error?: string;
}> {
  const base = await resolveSmtpSettings();
  const merged: ResolvedSmtpSettings = {
    ...base,
    ...(override?.host ? { host: override.host.trim() } : {}),
    ...(override?.port ? { port: Number(override.port) } : {}),
    ...(override?.encryption ? { encryption: inferEncryption(Number(override.port || base.port), override.encryption) } : {}),
    ...(override?.user ? { user: override.user.trim() } : {}),
    ...(override?.pass ? { pass: override.pass.trim() } : {}),
    ...(override?.fromEmail ? { fromEmail: override.fromEmail.trim() } : {}),
    ...(override?.fromName ? { fromName: override.fromName.trim() } : {}),
    enabled: true,
  };

  if (!merged.host || !merged.user || !merged.pass) {
    return {
      ok: false,
      source: merged.source,
      host: merged.host,
      port: merged.port,
      encryption: merged.encryption,
      message: 'SMTP is incomplete. Enter host, username, and password/app-password first.',
      error: 'SMTP_INCOMPLETE',
    };
  }

  const tempTransporter = createTransportFromConfig(merged);
  try {
    await tempTransporter.verify();
    return {
      ok: true,
      source: merged.source,
      host: merged.host,
      port: merged.port,
      encryption: merged.encryption,
      message: `Verified SMTP connection to ${merged.host}:${merged.port} (${merged.encryption.toUpperCase()}).`,
    };
  } catch (err: any) {
    return {
      ok: false,
      source: merged.source,
      host: merged.host,
      port: merged.port,
      encryption: merged.encryption,
      message: `SMTP connection failed: ${err?.message || 'Unable to authenticate or connect.'} Check host, port, encryption mode, and app password.`,
      error: err?.code || err?.message || 'SMTP_VERIFY_FAILED',
    };
  } finally {
    try {
      tempTransporter.close();
    } catch {
      // ignore
    }
  }
}

export interface SendMailOptions {
  to?: string | string[];
  replyTo?: string;
  cc?: string | string[];
  bcc?: string | string[];
  attachments?: any[];
  skipDeliveryLog?: boolean;
}

async function recordMailLog(entry: {
  category: string;
  recipient: string;
  subject: string;
  result: MailDispatchResult;
  text: string;
  html: string;
}): Promise<void> {
  if (!process.env.DATABASE_URL) return;
  try {
    const { pool, getOrInitPool } = await import('../db/index.ts');
    const activePool = pool || getOrInitPool();
    if (!activePool) return;
    const status = entry.result.ok
      ? 'SENT'
      : entry.result.configured
        ? 'RETRY_QUEUED'
        : 'FAILED';
    await activePool.query(
      `INSERT INTO email_delivery_logs (
         category, recipient, subject, status, provider_source,
         message_id, attempts, error_message, payload_text, payload_html, last_attempt_at
       ) VALUES ($1,$2,$3,$4,$5,$6,1,$7,$8,$9,NOW())`,
      [
        entry.category,
        String(entry.recipient || '').slice(0, 320),
        String(entry.subject || '').slice(0, 300),
        status,
        entry.result.source || 'unconfigured',
        entry.result.messageId || null,
        entry.result.error ? String(entry.result.error).slice(0, 1000) : null,
        entry.result.ok ? null : String(entry.text || '').slice(0, 4000),
        entry.result.ok ? null : String(entry.html || '').slice(0, 12000),
      ]
    );
  } catch {
    // Non-blocking audit log
  }
}

export async function sendNotificationEmail(
  subject: string,
  text: string,
  html: string,
  options?: SendMailOptions
): Promise<MailDispatchResult> {
  const { transporter, config } = await getActiveTransporter();
  const recipient = options?.to || config.adminNotifyEmail || process.env.ADMIN_EMAIL || SMTP_CANONICAL_USER;
  const recipientStr = Array.isArray(recipient) ? recipient.join(', ') : recipient;

  if (!transporter) {
    console.warn(`[SMTP_NOT_CONFIGURED] Notification email not dispatched to ${recipientStr} — Subject: ${subject}`);
    const uncfgRes: MailDispatchResult = {
      ok: false,
      configured: false,
      source: config.source,
      code: 'SMTP_NOT_CONFIGURED',
      error: 'Email delivery is not configured yet. Configure SMTP settings in Admin → Website Settings → Email & SMTP, or set SMTP_HOST/SMTP_USER/SMTP_PASS in your hosting environment.',
    };
    if (!options?.skipDeliveryLog) recordMailLog({ category: 'FORM_ADMIN_NOTIFICATION', recipient: recipientStr, subject, result: uncfgRes, text, html }).catch(() => {});
    return uncfgRes;
  }

  try {
    const mailOpts: any = {
      from: `"${config.fromName || 'MADECC GROUP'}" <${config.fromEmail || config.user}>`,
      to: recipientStr,
      subject,
      text,
      html,
    };
    if (options?.replyTo) mailOpts.replyTo = options.replyTo;
    if (options?.cc) mailOpts.cc = Array.isArray(options.cc) ? options.cc.join(', ') : options.cc;
    if (options?.bcc) mailOpts.bcc = Array.isArray(options.bcc) ? options.bcc.join(', ') : options.bcc;
    if (options?.attachments) mailOpts.attachments = options.attachments;

    const info = await transporter.sendMail(mailOpts);
    console.log(`[SMTP] Notification email sent to ${recipientStr} via ${config.source}:`, info.messageId);
    const okRes: MailDispatchResult = {
      ok: true,
      configured: true,
      source: config.source,
      messageId: info.messageId,
    };
    if (!options?.skipDeliveryLog) recordMailLog({ category: 'FORM_ADMIN_NOTIFICATION', recipient: recipientStr, subject, result: okRes, text, html }).catch(() => {});
    return okRes;
  } catch (err: any) {
    console.error(`[SMTP_ERROR] Failed to send notification email to ${recipientStr}:`, err?.message || err);
    const failRes: MailDispatchResult = {
      ok: false,
      configured: true,
      source: config.source,
      code: err?.code || 'SMTP_SEND_FAILED',
      error: err?.message || 'Failed to send email notification.',
    };
    if (!options?.skipDeliveryLog) recordMailLog({ category: 'FORM_ADMIN_NOTIFICATION', recipient: recipientStr, subject, result: failRes, text, html }).catch(() => {});
    return failRes;
  }
}

export async function sendEmail(
  recipient: string,
  subject: string,
  text: string,
  html: string,
  options?: SendMailOptions
): Promise<MailDispatchResult> {
  const { transporter, config } = await getActiveTransporter();

  if (!transporter) {
    console.warn(`[SMTP_NOT_CONFIGURED] Client email not dispatched to ${recipient} — Subject: ${subject}`);
    const uncfgRes: MailDispatchResult = {
      ok: false,
      configured: false,
      source: config.source,
      code: 'SMTP_NOT_CONFIGURED',
      error: 'Email delivery is not configured yet. Configure SMTP settings in Admin → Website Settings → Email & SMTP, or set SMTP_HOST/SMTP_USER/SMTP_PASS in your hosting environment.',
    };
    if (!options?.skipDeliveryLog) recordMailLog({ category: 'SYSTEM_EMAIL', recipient, subject, result: uncfgRes, text, html }).catch(() => {});
    return uncfgRes;
  }

  try {
    const mailOpts: any = {
      from: `"${config.fromName || 'MADECC GROUP'}" <${config.fromEmail || config.user}>`,
      to: recipient,
      subject,
      text,
      html,
      replyTo: options?.replyTo || config.replyTo || config.user,
    };
    if (options?.cc) mailOpts.cc = Array.isArray(options.cc) ? options.cc.join(', ') : options.cc;
    if (options?.bcc) mailOpts.bcc = Array.isArray(options.bcc) ? options.bcc.join(', ') : options.bcc;
    if (options?.attachments) mailOpts.attachments = options.attachments;

    const info = await transporter.sendMail(mailOpts);
    console.log(`[SMTP] Client email sent to ${recipient} via ${config.source}:`, info.messageId);
    const okRes: MailDispatchResult = {
      ok: true,
      configured: true,
      source: config.source,
      messageId: info.messageId,
    };
    if (!options?.skipDeliveryLog) recordMailLog({ category: 'SYSTEM_EMAIL', recipient, subject, result: okRes, text, html }).catch(() => {});
    return okRes;
  } catch (err: any) {
    console.error(`[SMTP_ERROR] Failed to send client email to ${recipient}:`, err?.message || err);
    const failRes: MailDispatchResult = {
      ok: false,
      configured: true,
      source: config.source,
      code: err?.code || 'SMTP_SEND_FAILED',
      error: err?.message || 'Failed to send email.',
    };
    if (!options?.skipDeliveryLog) recordMailLog({ category: 'SYSTEM_EMAIL', recipient, subject, result: failRes, text, html }).catch(() => {});
    return failRes;
  }
}

export async function sendTestSmtpEmail(to: string): Promise<MailDispatchResult> {
  const html = buildBrandedHtmlTemplate({
    title: 'SMTP Email Delivery Test',
    badge: 'Configuration Verification',
    leadParagraph: 'This message confirms that MADECC GROUP outbound email delivery is properly configured and working.',
    sectionsHtml: `
      <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:16px;font-size:13px;color:#334155;">
        <p style="margin:0 0 6px 0;"><strong>Timestamp (UTC):</strong> ${new Date().toISOString()}</p>
        <p style="margin:0;"><strong>Status:</strong> Authenticated outbound mail transport verified.</p>
      </div>
    `,
    footerNote: 'Sent from the MADECC GROUP Administration Email & SMTP Configuration screen.',
  });
  return sendEmail(
    to,
    'MADECC GROUP — SMTP Configuration Test Email',
    `MADECC GROUP SMTP email test sent successfully at ${new Date().toISOString()}.`,
    html
  );
}

/**
 * Standard branded email template wrapper for MADECC GROUP
 * (uses accurate legal status — never asserts pending entity forms as completed).
 */
export function buildBrandedHtmlTemplate(params: {
  title: string;
  badge?: string;
  recipientName?: string;
  leadParagraph?: string;
  sectionsHtml: string;
  actionButton?: { label: string; url: string };
  footerNote?: string;
}) {
  const supportEmail = process.env.SMTP_FROM || process.env.SMTP_USER || SMTP_CANONICAL_USER;
  return `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 620px; margin: 0 auto; background-color: #ffffff; border: 1px solid #e2e8f0; border-radius: 14px; overflow: hidden; color: #0f172a; box-shadow: 0 4px 12px rgba(0,0,0,0.06);">
      <div style="background: #0f172a; padding: 26px 30px; text-align: center; border-bottom: 4px solid #f59e0b;">
        <h1 style="color: #ffffff; margin: 0; font-size: 22px; font-weight: 800; letter-spacing: 0.05em; text-transform: uppercase;">MADECC GROUP</h1>
        <p style="color: #94a3b8; margin: 4px 0 0 0; font-size: 11px; font-family: monospace; letter-spacing: 0.15em; text-transform: uppercase;">
          ${params.badge || 'Civil Engineering &bull; Construction &bull; Project Management'}
        </p>
      </div>
      <div style="padding: 28px 30px;">
        <h2 style="color: #0f172a; margin: 0 0 16px 0; font-size: 19px; font-weight: 700;">
          ${params.title}
        </h2>
        ${params.recipientName ? `<p style="font-size: 15px; margin: 0 0 14px 0; line-height: 1.5;">Dear <strong>${params.recipientName}</strong>,</p>` : ''}
        ${params.leadParagraph ? `<p style="font-size: 14px; margin: 0 0 20px 0; line-height: 1.6; color: #334155;">${params.leadParagraph}</p>` : ''}
        ${params.sectionsHtml}
        ${params.actionButton ? `
          <div style="text-align: center; margin: 28px 0 16px 0;">
            <a href="${params.actionButton.url}" style="background-color: #f59e0b; color: #0f172a; font-weight: 700; font-size: 14px; text-decoration: none; padding: 12px 28px; border-radius: 8px; display: inline-block; box-shadow: 0 2px 6px rgba(245,158,11,0.3);">
              ${params.actionButton.label} &rarr;
            </a>
          </div>
        ` : ''}
        <hr style="border: 0; border-top: 1px solid #e2e8f0; margin: 28px 0 20px 0;" />
        <div style="font-size: 12px; color: #64748b; line-height: 1.6;">
          <p style="margin: 0 0 6px 0;">
            <strong>MADECC GROUP</strong> &bull; Mbankolo, Yaoundé, Cameroon (NIU: P030217852934P — Individual establishment registration pending)<br />
            Support: <a href="mailto:${supportEmail}" style="color: #d97706; text-decoration: none;">${supportEmail}</a> | Tel: +237 683 31 64 86
          </p>
          <p style="margin: 0; font-size: 11px; color: #94a3b8;">
            ${params.footerNote || 'This is an automated notification from MADECC GROUP. You are receiving this because of an interaction on madeccgroup.online.'}
          </p>
        </div>
      </div>
    </div>
  `;
}
