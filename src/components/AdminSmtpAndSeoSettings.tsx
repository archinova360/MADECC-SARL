import React, { useEffect, useState } from 'react';
import {
  Mail,
  ShieldCheck,
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  Send,
  Lock,
  History,
  Trash2,
  Save,
  Eye,
  EyeOff,
} from 'lucide-react';
import { getAuthToken } from '../lib/firebase.ts';
import { getCsrfHeaders } from '../lib/csrf.ts';
import { parseSafeJsonResponse } from '../lib/safeApiFetch.ts';

interface SmtpFormState {
  enabled: boolean;
  host: string;
  port: number;
  encryption: 'ssl' | 'starttls' | 'none';
  username: string;
  password: string;
  fromEmail: string;
  fromName: string;
  replyTo: string;
  adminNotifyEmail: string;
}

interface HistoryEntry {
  id: number;
  section: string;
  changedKeys: string[];
  performedBy: string;
  summary: string;
  createdAt: string;
}

export default function AdminSmtpAndSeoSettings() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [sendingTest, setSendingTest] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  const [source, setSource] = useState<'database' | 'env' | 'unconfigured'>('unconfigured');
  const [configured, setConfigured] = useState(false);
  const [encryptionPersistent, setEncryptionPersistent] = useState(true);
  const [hasStoredPassword, setHasStoredPassword] = useState(false);
  const [passwordHint, setPasswordHint] = useState('');
  const [decryptionFailed, setDecryptionFailed] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<string | null>(null);
  const [lastUpdatedBy, setLastUpdatedBy] = useState<string | null>(null);

  const [form, setForm] = useState<SmtpFormState>({
    enabled: true,
    host: 'smtp.gmail.com',
    port: 587,
    encryption: 'starttls',
    username: '',
    password: '',
    fromEmail: '',
    fromName: 'MADECC GROUP',
    replyTo: '',
    adminNotifyEmail: '',
  });
  const [testRecipient, setTestRecipient] = useState('');
  const [statusMessage, setStatusMessage] = useState<{ type: 'success' | 'error' | 'warning'; text: string } | null>(null);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [confirmClearPwd, setConfirmClearPwd] = useState(false);
  const [confirmRotate, setConfirmRotate] = useState(false);
  const [rotating, setRotating] = useState(false);
  const [encStatus, setEncStatus] = useState<{
    persistentKeyConfigured: boolean;
    keySource: string;
    keyFingerprint: string;
    previousKeyCount: number;
    databaseConnected: boolean;
    stats: {
      smtpEncrypted: number;
      smtpDecryptable: number;
      smtpNeedsRotation: number;
      smtpFailed: number;
      integrationsEncrypted: number;
      integrationsDecryptable: number;
      integrationsNeedsRotation: number;
      integrationsFailed: number;
    };
  } | null>(null);

  const buildHeaders = async (includeJson = false) => {
    const token = await getAuthToken().catch(() => null);
    const csrf = includeJson ? await getCsrfHeaders() : {};
    return {
      ...(includeJson ? { 'Content-Type': 'application/json', ...csrf } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
  };

  const loadData = async () => {
    setLoading(true);
    try {
      const headers = await buildHeaders(false);
      const [smtpRes, histRes, encRes] = await Promise.all([
        fetch('/api/admin/smtp-settings', { headers, credentials: 'include' }),
        fetch('/api/admin/settings-history?limit=15', { headers, credentials: 'include' }),
        fetch('/api/admin/security/encryption-status', { headers, credentials: 'include' }),
      ]);
      const encParsed = await parseSafeJsonResponse<any>(encRes);
      if (encParsed.ok && encParsed.data?.success) {
        setEncStatus(encParsed.data);
      }
      const smtpParsed = await parseSafeJsonResponse<any>(smtpRes);
      if (smtpParsed.ok && smtpParsed.data) {
        const d = smtpParsed.data;
        setSource(d.source || 'unconfigured');
        setConfigured(Boolean(d.configured));
        setEncryptionPersistent(Boolean(d.encryptionKeyPersistent));
        setHasStoredPassword(Boolean(d.hasStoredPassword));
        setPasswordHint(d.passwordHint || '');
        setDecryptionFailed(Boolean(d.decryptionFailed));
        setLastUpdated(d.settings?.updatedAt || null);
        setLastUpdatedBy(d.settings?.updatedBy || null);
        setForm({
          enabled: d.settings?.enabled !== false,
          host: d.settings?.host || 'smtp.gmail.com',
          port: Number(d.settings?.port) || 587,
          encryption: d.settings?.encryption || 'starttls',
          username: d.settings?.username || '',
          password: '',
          fromEmail: d.settings?.fromEmail || '',
          fromName: d.settings?.fromName || 'MADECC GROUP',
          replyTo: d.settings?.replyTo || '',
          adminNotifyEmail: d.settings?.adminNotifyEmail || '',
        });
        if (!testRecipient && (d.settings?.adminNotifyEmail || d.settings?.username)) {
          setTestRecipient(d.settings.adminNotifyEmail || d.settings.username);
        }
      } else if (!smtpParsed.ok) {
        setStatusMessage({
          type: 'warning',
          text: smtpParsed.message || 'Could not load SMTP settings. Verify you are signed in as an administrator.',
        });
      }

      const histParsed = await parseSafeJsonResponse<any>(histRes);
      if (histParsed.ok && Array.isArray(histParsed.data?.history)) {
        setHistory(histParsed.data.history);
      }
    } catch (err: any) {
      setStatusMessage({
        type: 'error',
        text: err?.message || 'Unable to contact the server. Check your internet connection and try again.',
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setStatusMessage(null);
    try {
      const headers = await buildHeaders(true);
      const res = await fetch('/api/admin/smtp-settings', {
        method: 'PUT',
        credentials: 'include',
        headers,
        body: JSON.stringify(form),
      });
      const parsed = await parseSafeJsonResponse<any>(res);
      if (!parsed.ok) {
        throw new Error(parsed.message || 'Failed to save SMTP settings.');
      }
      setForm((prev) => ({ ...prev, password: '' }));
      setHasStoredPassword(Boolean(parsed.data?.hasStoredPassword));
      setPasswordHint(parsed.data?.passwordHint || '');
      setStatusMessage({
        type: parsed.data?.warning ? 'warning' : 'success',
        text: parsed.data?.warning
          ? `SMTP settings saved to Neon PostgreSQL. Warning: ${parsed.data.warning}`
          : 'SMTP settings saved permanently to Neon PostgreSQL and encrypted safely.',
      });
      await loadData();
    } catch (err: any) {
      setStatusMessage({
        type: 'error',
        text: err?.message || 'Could not save SMTP settings. Confirm DATABASE_URL is connected and try again.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleClearPassword = async () => {
    setConfirmClearPwd(false);
    setSaving(true);
    setStatusMessage(null);
    try {
      const headers = await buildHeaders(true);
      const res = await fetch('/api/admin/smtp-settings', {
        method: 'PUT',
        credentials: 'include',
        headers,
        body: JSON.stringify({ ...form, clearPassword: true }),
      });
      const parsed = await parseSafeJsonResponse<any>(res);
      if (!parsed.ok) throw new Error(parsed.message || 'Failed to clear password.');
      setHasStoredPassword(false);
      setPasswordHint('');
      setStatusMessage({ type: 'success', text: 'Stored SMTP password removed from database.' });
      await loadData();
    } catch (err: any) {
      setStatusMessage({ type: 'error', text: err?.message || 'Failed to clear password.' });
    } finally {
      setSaving(false);
    }
  };

  const handleRotateKeys = async () => {
    setConfirmRotate(false);
    setRotating(true);
    setStatusMessage(null);
    try {
      const headers = await buildHeaders(true);
      const res = await fetch('/api/admin/security/rotate-encryption-key', {
        method: 'POST',
        credentials: 'include',
        headers,
      });
      const parsed = await parseSafeJsonResponse<any>(res);
      if (!parsed.ok) throw new Error(parsed.message || parsed.data?.error || 'Key rotation failed.');
      setStatusMessage({
        type: (parsed.data?.smtpFailed || 0) + (parsed.data?.integrationsFailed || 0) > 0 ? 'warning' : 'success',
        text: parsed.data?.message || 'Stored secrets re-encrypted under the active key.',
      });
      await loadData();
    } catch (err: any) {
      setStatusMessage({ type: 'error', text: err?.message || 'Key rotation failed.' });
    } finally {
      setRotating(false);
    }
  };

  const handleTest = async (sendEmailNow: boolean) => {
    if (sendEmailNow) setSendingTest(true);
    else setTesting(true);
    setStatusMessage(null);
    try {
      const headers = await buildHeaders(true);
      const res = await fetch('/api/admin/smtp-settings/test', {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify({
          host: form.host,
          port: form.port,
          encryption: form.encryption,
          username: form.username,
          ...(form.password.trim() ? { password: form.password.trim() } : {}),
          fromEmail: form.fromEmail,
          fromName: form.fromName,
          ...(sendEmailNow ? { sendTestTo: testRecipient.trim() } : {}),
        }),
      });
      const parsed = await parseSafeJsonResponse<any>(res);
      if (!parsed.ok) {
        throw new Error(parsed.message || parsed.data?.message || 'SMTP verification failed.');
      }
      setStatusMessage({
        type: 'success',
        text: parsed.data?.message || 'SMTP connection verified successfully.',
      });
    } catch (err: any) {
      setStatusMessage({
        type: 'error',
        text: err?.message || 'Connection test failed. Double-check host, port, encryption, and app password.',
      });
    } finally {
      setTesting(false);
      setSendingTest(false);
    }
  };

  if (loading) {
    return (
      <div className="p-8 text-center text-slate-300 bg-slate-950/60 border border-slate-800 rounded-xl">
        <RefreshCw className="w-6 h-6 animate-spin mx-auto text-amber-400 mb-2" />
        <p className="text-base">Loading email server settings...</p>
      </div>
    );
  }

  return (
    <div className="space-y-6" id="admin-smtp-settings-panel">
      {/* Status Banner */}
      <div className="p-5 bg-slate-950 border border-slate-800 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <Mail className="w-5 h-5 text-amber-400" />
            <h3 className="text-lg font-bold text-white">Outgoing Email (SMTP) Settings</h3>
            <span
              className={`px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wide ${
                configured
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                  : 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
              }`}
            >
              {configured
                ? source === 'database'
                  ? 'Active (Saved in Database)'
                  : 'Active (Server Environment)'
                : 'Not Configured'}
            </span>
          </div>
          <p className="text-sm text-slate-300">
            Configure the email server used for contact replies, quotes, consultations, order receipts, and alerts.
            Passwords are encrypted with AES-256-GCM before being saved in Neon PostgreSQL and are never shown in full.
          </p>
          {lastUpdated && (
            <p className="text-xs text-slate-400">
              Last saved: {new Date(lastUpdated).toLocaleString()} {lastUpdatedBy ? `by ${lastUpdatedBy}` : ''}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={loadData}
          className="min-h-[44px] px-4 py-2 bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 rounded-lg text-sm font-semibold inline-flex items-center gap-2 cursor-pointer shrink-0"
        >
          <RefreshCw className="w-4 h-4" /> Refresh Status
        </button>
      </div>

      {/* Encryption Key Warning */}
      {!encryptionPersistent && (
        <div
          role="alert"
          className="p-4 bg-amber-500/10 border border-amber-500/40 rounded-xl text-sm text-amber-200 flex items-start gap-3"
        >
          <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
          <div>
            <strong className="block text-amber-300">Action Needed on Your Hosting Server</strong>
            <span>
              Set a permanent <code className="font-mono bg-slate-950 px-1.5 py-0.5 rounded">INTEGRATION_ENCRYPTION_KEY</code>{' '}
              (32+ random characters) in Vercel, Netlify, or your server environment variables so encrypted SMTP passwords survive restarts and redeployments.
            </span>
          </div>
        </div>
      )}

      {decryptionFailed && (
        <div role="alert" className="p-4 bg-rose-500/10 border border-rose-500/40 rounded-xl text-sm text-rose-200 flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
          <span>
            The previously saved password could not be decrypted (the server encryption key may have changed). Please re-enter your SMTP app password and click <strong>Save Email Settings</strong>.
          </span>
        </div>
      )}

      {statusMessage && (
        <div
          role="status"
          className={`p-4 rounded-xl text-sm border flex items-start gap-3 ${
            statusMessage.type === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-200'
              : statusMessage.type === 'warning'
              ? 'bg-amber-500/10 border-amber-500/40 text-amber-200'
              : 'bg-rose-500/10 border-rose-500/40 text-rose-200'
          }`}
        >
          {statusMessage.type === 'success' ? (
            <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
          ) : (
            <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
          )}
          <span>{statusMessage.text}</span>
        </div>
      )}

      {/* SMTP Form */}
      <form onSubmit={handleSave} className="p-6 bg-slate-950/80 border border-slate-800 rounded-xl space-y-5">
        <label className="flex items-center gap-3 cursor-pointer text-base font-semibold text-white min-h-[44px]">
          <input
            type="checkbox"
            checked={form.enabled}
            onChange={(e) => setForm({ ...form, enabled: e.target.checked })}
            className="w-5 h-5 accent-amber-500 rounded"
          />
          Enable Outgoing Email Sending from Database Settings
        </label>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="md:col-span-2">
            <label htmlFor="smtp-host" className="block text-sm font-semibold text-slate-200 mb-1.5">
              Mail Server Address (SMTP Host)
            </label>
            <input
              id="smtp-host"
              type="text"
              required
              value={form.host}
              onChange={(e) => setForm({ ...form, host: e.target.value })}
              placeholder="smtp.gmail.com"
              className="w-full min-h-[44px] bg-slate-900 border border-slate-700 rounded-lg px-3.5 py-2.5 text-base text-white focus:border-amber-500 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="smtp-port" className="block text-sm font-semibold text-slate-200 mb-1.5">
              Port Number
            </label>
            <input
              id="smtp-port"
              type="number"
              required
              min={1}
              max={65535}
              value={form.port}
              onChange={(e) => {
                const port = Number(e.target.value) || 587;
                setForm({ ...form, port, encryption: port === 465 ? 'ssl' : form.encryption });
              }}
              className="w-full min-h-[44px] bg-slate-900 border border-slate-700 rounded-lg px-3.5 py-2.5 text-base text-white focus:border-amber-500 focus:outline-none"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label htmlFor="smtp-encryption" className="block text-sm font-semibold text-slate-200 mb-1.5">
              Security / Encryption Mode
            </label>
            <select
              id="smtp-encryption"
              value={form.encryption}
              onChange={(e) => setForm({ ...form, encryption: e.target.value as 'ssl' | 'starttls' | 'none' })}
              className="w-full min-h-[44px] bg-slate-900 border border-slate-700 rounded-lg px-3.5 py-2.5 text-base text-white focus:border-amber-500 focus:outline-none"
            >
              <option value="starttls">STARTTLS (Recommended — Port 587)</option>
              <option value="ssl">SSL / TLS (Port 465)</option>
              <option value="none">None (Not Recommended)</option>
            </select>
          </div>

          <div>
            <label htmlFor="smtp-username" className="block text-sm font-semibold text-slate-200 mb-1.5">
              Email Username / Login
            </label>
            <input
              id="smtp-username"
              type="text"
              required
              value={form.username}
              onChange={(e) => setForm({ ...form, username: e.target.value })}
              placeholder="you@domain.com"
              className="w-full min-h-[44px] bg-slate-900 border border-slate-700 rounded-lg px-3.5 py-2.5 text-base text-white focus:border-amber-500 focus:outline-none"
            />
          </div>
        </div>

        <div>
          <label htmlFor="smtp-password" className="block text-sm font-semibold text-slate-200 mb-1.5 flex items-center gap-2">
            <Lock className="w-4 h-4 text-amber-400" />
            <span>SMTP Password or App Password</span>
            {hasStoredPassword && (
              <span className="text-xs font-mono text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 px-2 py-0.5 rounded">
                Saved: {passwordHint || 'Encrypted'}
              </span>
            )}
          </label>
          <div className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1">
              <input
                id="smtp-password"
                type={showPassword ? 'text' : 'password'}
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                placeholder={hasStoredPassword ? 'Leave blank to keep your saved encrypted password' : 'Enter 16-character app password or SMTP password'}
                autoComplete="new-password"
                className="w-full min-h-[44px] bg-slate-900 border border-slate-700 rounded-lg pl-3.5 pr-12 py-2.5 text-base text-white focus:border-amber-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-2 top-1/2 -translate-y-1/2 min-w-[36px] min-h-[36px] flex items-center justify-center text-slate-300 hover:text-white cursor-pointer"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            {hasStoredPassword && (
              <button
                type="button"
                onClick={() => setConfirmClearPwd(true)}
                className="min-h-[44px] px-4 py-2 bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border border-rose-500/30 rounded-lg text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Trash2 className="w-4 h-4" /> Remove Saved Password
              </button>
            )}
          </div>
          <p className="text-xs text-slate-400 mt-1.5">
            For Gmail accounts, turn on 2-Step Verification and generate an App Password instead of using your normal Google login password.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label htmlFor="smtp-from-name" className="block text-sm font-semibold text-slate-200 mb-1.5">
              Sender Display Name
            </label>
            <input
              id="smtp-from-name"
              type="text"
              value={form.fromName}
              onChange={(e) => setForm({ ...form, fromName: e.target.value })}
              placeholder="MADECC GROUP"
              className="w-full min-h-[44px] bg-slate-900 border border-slate-700 rounded-lg px-3.5 py-2.5 text-base text-white focus:border-amber-500 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="smtp-from-email" className="block text-sm font-semibold text-slate-200 mb-1.5">
              Sender Email Address (From)
            </label>
            <input
              id="smtp-from-email"
              type="email"
              value={form.fromEmail}
              onChange={(e) => setForm({ ...form, fromEmail: e.target.value })}
              placeholder="no-reply@madeccgroup.online"
              className="w-full min-h-[44px] bg-slate-900 border border-slate-700 rounded-lg px-3.5 py-2.5 text-base text-white focus:border-amber-500 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="smtp-reply-to" className="block text-sm font-semibold text-slate-200 mb-1.5">
              Reply-To Email Address
            </label>
            <input
              id="smtp-reply-to"
              type="email"
              value={form.replyTo}
              onChange={(e) => setForm({ ...form, replyTo: e.target.value })}
              placeholder="contact@madeccgroup.online"
              className="w-full min-h-[44px] bg-slate-900 border border-slate-700 rounded-lg px-3.5 py-2.5 text-base text-white focus:border-amber-500 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="smtp-admin-notify" className="block text-sm font-semibold text-slate-200 mb-1.5">
              Admin Alerts Recipient Email
            </label>
            <input
              id="smtp-admin-notify"
              type="email"
              value={form.adminNotifyEmail}
              onChange={(e) => setForm({ ...form, adminNotifyEmail: e.target.value })}
              placeholder="kreboya603@gmail.com"
              className="w-full min-h-[44px] bg-slate-900 border border-slate-700 rounded-lg px-3.5 py-2.5 text-base text-white focus:border-amber-500 focus:outline-none"
            />
          </div>
        </div>

        <div className="pt-3 border-t border-slate-800 flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={saving}
            className="min-h-[44px] px-5 py-2.5 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold rounded-lg text-base inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
          >
            {saving ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            {saving ? 'Saving...' : 'Save Email Settings'}
          </button>

          <button
            type="button"
            onClick={() => handleTest(false)}
            disabled={testing || sendingTest}
            className="min-h-[44px] px-5 py-2.5 bg-slate-800 hover:bg-slate-700 text-white font-semibold border border-slate-700 rounded-lg text-base inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
          >
            {testing ? <RefreshCw className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4 text-emerald-400" />}
            {testing ? 'Testing...' : 'Test Connection'}
          </button>
        </div>
      </form>

      {/* Send Test Email */}
      <div className="p-5 bg-slate-950/80 border border-slate-800 rounded-xl space-y-3">
        <h4 className="text-base font-bold text-white">Send a Real Test Email</h4>
        <p className="text-sm text-slate-300">
          Enter an email address you can open right now to confirm real delivery works end-to-end.
        </p>
        <div className="flex flex-col sm:flex-row gap-3">
          <input
            type="email"
            aria-label="Test recipient email address"
            value={testRecipient}
            onChange={(e) => setTestRecipient(e.target.value)}
            placeholder="recipient@example.com"
            className="flex-1 min-h-[44px] bg-slate-900 border border-slate-700 rounded-lg px-3.5 py-2.5 text-base text-white focus:border-amber-500 focus:outline-none"
          />
          <button
            type="button"
            disabled={!testRecipient.trim() || sendingTest || testing}
            onClick={() => handleTest(true)}
            className="min-h-[44px] px-5 py-2.5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold rounded-lg text-base inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 shrink-0"
          >
            {sendingTest ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            {sendingTest ? 'Sending...' : 'Send Test Email'}
          </button>
        </div>
      </div>

      {/* Confirm Password Removal Modal */}
      {confirmClearPwd && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <h4 className="text-lg font-bold text-white">Remove Saved SMTP Password?</h4>
            <p className="text-sm text-slate-300 leading-relaxed">
              This will delete the encrypted SMTP password stored in Neon PostgreSQL. Outgoing emails will stop sending until you enter a new password or set <code className="font-mono text-amber-300">SMTP_PASS</code> in your hosting environment.
            </p>
            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setConfirmClearPwd(false)}
                className="min-h-[44px] px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleClearPassword}
                className="min-h-[44px] px-4 py-2 bg-rose-600 hover:bg-rose-500 text-white rounded-lg font-bold cursor-pointer"
              >
                Yes, Remove Password
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Encryption Key Status & Rotation Card */}
      {encStatus && (
        <div className="p-5 bg-slate-950/80 border border-slate-800 rounded-xl space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Lock className="w-5 h-5 text-amber-400" />
              <div>
                <h4 className="text-base font-bold text-white">Credential Encryption &amp; Key Rotation</h4>
                <p className="text-xs text-slate-400">
                  Key source: <code className="font-mono text-amber-300">{encStatus.keySource}</code> • Fingerprint:{' '}
                  <code className="font-mono text-slate-200">{encStatus.keyFingerprint}</code> • Previous keys loaded:{' '}
                  <strong>{encStatus.previousKeyCount}</strong>
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={!encStatus.persistentKeyConfigured || rotating || !encStatus.databaseConnected}
              onClick={() => setConfirmRotate(true)}
              className="min-h-[44px] px-4 py-2 bg-slate-800 hover:bg-slate-700 border border-slate-600 text-amber-300 font-semibold rounded-lg text-sm inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {rotating ? <RefreshCw className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
              {rotating ? 'Re-Encrypting...' : 'Re-Encrypt All Secrets'}
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
            <div className="p-3 rounded-lg bg-slate-900 border border-slate-800">
              <div className="text-xs text-slate-400">SMTP Secrets</div>
              <div className="font-bold text-white">{encStatus.stats.smtpDecryptable} / {encStatus.stats.smtpEncrypted} OK</div>
            </div>
            <div className="p-3 rounded-lg bg-slate-900 border border-slate-800">
              <div className="text-xs text-slate-400">Integration Secrets</div>
              <div className="font-bold text-white">{encStatus.stats.integrationsDecryptable} / {encStatus.stats.integrationsEncrypted} OK</div>
            </div>
            <div className="p-3 rounded-lg bg-slate-900 border border-slate-800">
              <div className="text-xs text-slate-400">Needs Rotation</div>
              <div className={`font-bold ${encStatus.stats.smtpNeedsRotation + encStatus.stats.integrationsNeedsRotation > 0 ? 'text-amber-300' : 'text-emerald-400'}`}>
                {encStatus.stats.smtpNeedsRotation + encStatus.stats.integrationsNeedsRotation}
              </div>
            </div>
            <div className="p-3 rounded-lg bg-slate-900 border border-slate-800">
              <div className="text-xs text-slate-400">Decrypt Failures</div>
              <div className={`font-bold ${encStatus.stats.smtpFailed + encStatus.stats.integrationsFailed > 0 ? 'text-rose-400' : 'text-emerald-400'}`}>
                {encStatus.stats.smtpFailed + encStatus.stats.integrationsFailed}
              </div>
            </div>
          </div>
          <p className="text-xs text-slate-400 leading-relaxed">
            To rotate safely: move the old key into <code className="font-mono text-amber-300">INTEGRATION_ENCRYPTION_KEY_PREVIOUS</code>, set a new 32+ char key in <code className="font-mono text-amber-300">INTEGRATION_ENCRYPTION_KEY</code>, redeploy, click <strong>Re-Encrypt All Secrets</strong>, then remove the old key.
          </p>
        </div>
      )}

      {/* Confirm Key Rotation Modal */}
      {confirmRotate && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <h4 className="text-lg font-bold text-white">Re-Encrypt All Stored Secrets?</h4>
            <p className="text-sm text-slate-300 leading-relaxed">
              This will re-encrypt all decryptable SMTP and integration credentials using the current active key fingerprint (<code className="font-mono text-amber-300">{encStatus?.keyFingerprint}</code>). Records that cannot be decrypted will remain untouched.
            </p>
            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setConfirmRotate(false)}
                className="min-h-[44px] px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleRotateKeys}
                className="min-h-[44px] px-4 py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-lg font-bold cursor-pointer"
              >
                Confirm Rotation
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Recent Configuration Audit History */}
      <div className="p-5 bg-slate-950/80 border border-slate-800 rounded-xl space-y-3">
        <div className="flex items-center gap-2">
          <History className="w-5 h-5 text-amber-400" />
          <h4 className="text-base font-bold text-white">Recent Saved Configuration Changes</h4>
        </div>
        {history.length === 0 ? (
          <p className="text-sm text-slate-400">
            No configuration updates recorded yet in this database. Every save will appear here with date, section, and administrator name.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm border border-slate-800 rounded-lg overflow-hidden">
              <thead className="bg-slate-900 text-slate-300 uppercase text-xs">
                <tr>
                  <th className="p-3 border-b border-slate-800">Date</th>
                  <th className="p-3 border-b border-slate-800">Section</th>
                  <th className="p-3 border-b border-slate-800">Summary</th>
                  <th className="p-3 border-b border-slate-800">Saved By</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800 text-slate-200">
                {history.map((item) => (
                  <tr key={item.id}>
                    <td className="p-3 whitespace-nowrap text-xs text-slate-300">{new Date(item.createdAt).toLocaleString()}</td>
                    <td className="p-3 font-mono text-xs text-amber-300">{item.section}</td>
                    <td className="p-3">{item.summary}</td>
                    <td className="p-3 text-slate-300">{item.performedBy}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
