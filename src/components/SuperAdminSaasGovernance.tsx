import React, { useCallback, useEffect, useState } from 'react';
import {
  KeyRound,
  Mail,
  Play,
  RefreshCw,
  Shield,
  Headphones,
  FileText,
  CheckCircle2,
  XCircle,
} from 'lucide-react';
import { formatErrorText } from '../lib/formatApiError.ts';

function getAuthHeaders(): HeadersInit {
  const token =
    localStorage.getItem('madecc_enterprise_session') ||
    localStorage.getItem('madecc_session_token') ||
    '';
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

export default function SuperAdminSaasGovernance() {
  const [section, setSection] = useState<'policy' | 'emails' | 'api' | 'support' | 'invoices'>('policy');
  const [notice, setNotice] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const [policy, setPolicy] = useState<any>({
    gracePeriodDays: 7,
    warningDaysBeforeExpiry: [14, 7, 3, 1],
    quotaWarningThresholdPct: 80,
    autoSuspendOnExpiry: true,
    readOnlyOnExpiry: true,
    autoRestoreOnPayment: true,
    allowManualProofSubmission: true,
    defaultStarterTemplate: 'modern-corporate',
    enforceApiSuspensionOnExpiry: true,
  });
  const [sweepResult, setSweepResult] = useState<any>(null);
  const [emailLogs, setEmailLogs] = useState<any[]>([]);
  const [apiKeys, setApiKeys] = useState<any[]>([]);
  const [apiEntitlements, setApiEntitlements] = useState<any[]>([]);
  const [tickets, setTickets] = useState<any[]>([]);
  const [invoices, setInvoices] = useState<any[]>([]);
  const [replyDrafts, setReplyDrafts] = useState<Record<number, string>>({});

  const flash = (msg: unknown, isErr = false) => {
    const safeMsg = formatErrorText(msg, isErr ? 'Request failed.' : 'Completed.');
    if (isErr) { setErrMsg(safeMsg); setNotice(null); }
    else { setNotice(safeMsg); setErrMsg(null); }
  };

  const loadSection = useCallback(async () => {
    const hdrs = { credentials: 'include' as const, headers: getAuthHeaders() };
    try {
      if (section === 'policy') {
        const r = await fetch('/api/saas/admin/lifecycle-policy', hdrs);
        if (r.ok) setPolicy((await r.json()).policy);
      } else if (section === 'emails') {
        const r = await fetch('/api/saas/admin/email-logs?limit=100', hdrs);
        if (r.ok) setEmailLogs((await r.json()).logs || []);
      } else if (section === 'api') {
        const r = await fetch('/api/saas/admin/api-subscriptions', hdrs);
        if (r.ok) {
          const d = await r.json();
          setApiKeys(d.keys || []);
          setApiEntitlements(d.entitlements || []);
        }
      } else if (section === 'support') {
        const r = await fetch('/api/saas/admin/support-tickets', hdrs);
        if (r.ok) setTickets((await r.json()).tickets || []);
      } else if (section === 'invoices') {
        const r = await fetch('/api/saas/admin/invoices', hdrs);
        if (r.ok) setInvoices((await r.json()).invoices || []);
      }
    } catch (e: any) {
      flash(e.message || 'Request failed', true);
    }
  }, [section]);

  useEffect(() => {
    loadSection();
  }, [loadSection]);

  const handleSavePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch('/api/saas/admin/lifecycle-policy', {
      method: 'PUT',
      credentials: 'include',
      headers: getAuthHeaders(),
      body: JSON.stringify(policy),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) return flash(d.error || 'Could not save lifecycle policy', true);
    setPolicy(d.policy);
    flash('Lifecycle policy saved to Neon PostgreSQL.');
  };

  const handleRunSweep = async () => {
    const res = await fetch('/api/saas/admin/lifecycle/run-sweep', {
      method: 'POST',
      credentials: 'include',
      headers: getAuthHeaders(),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) return flash(d.error || 'Sweep failed', true);
    setSweepResult(d.result);
    flash('Subscription lifecycle sweep completed.');
  };

  const handleRetryEmails = async () => {
    const res = await fetch('/api/saas/admin/email-logs/retry', {
      method: 'POST',
      credentials: 'include',
      headers: getAuthHeaders(),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) return flash(d.error || 'Retry failed', true);
    flash(`Retried ${d.result?.attempted || 0} queued emails (${d.result?.succeeded || 0} delivered).`);
    loadSection();
  };

  const handleApiAction = async (id: number, targetType: 'KEY' | 'ENTITLEMENT', action: string) => {
    const res = await fetch(`/api/saas/admin/api-subscriptions/${id}/action`, {
      method: 'POST',
      credentials: 'include',
      headers: getAuthHeaders(),
      body: JSON.stringify({ targetType, action, days: 30 }),
    });
    if (!res.ok) return flash('API subscription action failed', true);
    flash(`Updated ${targetType.toLowerCase()} #${id}: ${action}`);
    loadSection();
  };

  const handleVerifySubscription = async (subId: number) => {
    const res = await fetch(`/api/saas/admin/subscriptions/${subId}/verify`, {
      method: 'POST',
      credentials: 'include',
      headers: getAuthHeaders(),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) return flash(d.error || 'Failed to verify payment', true);
    flash(`Subscription verified & restored until ${String(d.newExpiresAt || '').slice(0, 10)}.`);
    loadSection();
  };

  const handleReplyTicket = async (ticketId: number) => {
    const reply = (replyDrafts[ticketId] || '').trim();
    if (!reply) return;
    const res = await fetch(`/api/saas/admin/support-tickets/${ticketId}/reply`, {
      method: 'POST',
      credentials: 'include',
      headers: getAuthHeaders(),
      body: JSON.stringify({ reply, status: 'RESOLVED' }),
    });
    if (!res.ok) return flash('Failed to send ticket reply', true);
    setReplyDrafts((prev) => ({ ...prev, [ticketId]: '' }));
    flash('Support reply sent via SMTP.');
    loadSection();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-white flex items-center gap-2">
            <Shield className="w-5 h-5 text-amber-400" /> SaaS Lifecycle, SMTP Logs, API & Support Governance
          </h2>
          <p className="text-xs text-slate-400">Enforceable multi-tenant subscription policies and real-time operational logs.</p>
        </div>
        <button onClick={loadSection} className="px-3 py-1.5 rounded-lg border border-slate-700 text-xs text-slate-200 flex items-center gap-1.5 hover:bg-slate-800">
          <RefreshCw className="w-3.5 h-3.5" /> Refresh
        </button>
      </div>

      {notice && <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-200 flex items-center gap-2"><CheckCircle2 className="w-4 h-4" />{notice}</div>}
      {errMsg && <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-2.5 text-xs text-red-200 flex items-center gap-2"><XCircle className="w-4 h-4" />{errMsg}</div>}

      <div className="flex flex-wrap gap-2">
        {[
          { id: 'policy', label: 'Lifecycle & Policy', icon: <Shield className="w-3.5 h-3.5" /> },
          { id: 'invoices', label: 'Invoices & Verification', icon: <FileText className="w-3.5 h-3.5" /> },
          { id: 'api', label: 'API Subscriptions', icon: <KeyRound className="w-3.5 h-3.5" /> },
          { id: 'emails', label: 'SMTP Delivery Logs', icon: <Mail className="w-3.5 h-3.5" /> },
          { id: 'support', label: 'Support Inbox', icon: <Headphones className="w-3.5 h-3.5" /> },
        ].map((t) => (
          <button
            key={t.id}
            onClick={() => setSection(t.id as any)}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition ${
              section === t.id ? 'bg-amber-500 text-slate-950' : 'bg-slate-900 border border-slate-700 text-slate-300 hover:bg-slate-800'
            }`}
          >
            {t.icon} {t.label}
          </button>
        ))}
      </div>

      {section === 'policy' && (
        <form onSubmit={handleSavePolicy} className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6 space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <label className="space-y-1">
              <span className="text-slate-400">Grace Period (days)</span>
              <input type="number" min={0} max={90} value={policy.gracePeriodDays} onChange={(e) => setPolicy({ ...policy, gracePeriodDays: Number(e.target.value) })} className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-white" />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">Quota Warning Threshold (%)</span>
              <input type="number" min={50} max={99} value={policy.quotaWarningThresholdPct} onChange={(e) => setPolicy({ ...policy, quotaWarningThresholdPct: Number(e.target.value) })} className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-white" />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">Default Website Template</span>
              <select value={policy.defaultStarterTemplate} onChange={(e) => setPolicy({ ...policy, defaultStarterTemplate: e.target.value })} className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-white">
                <option value="modern-corporate">Modern Corporate</option>
                <option value="minimal-editorial">Minimal Editorial</option>
                <option value="bold-industrial">Bold Industrial</option>
                <option value="clean-academy">Clean Academy</option>
              </select>
            </label>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs text-slate-200">
            {[
              ['autoSuspendOnExpiry', 'Auto-pause services after grace period expires (never deletes data)'],
              ['readOnlyOnExpiry', 'Use Read-Only mode on expiry so tenants can still view/export records'],
              ['autoRestoreOnPayment', 'Automatically restore modules & API keys after verified payment'],
              ['enforceApiSuspensionOnExpiry', 'Suspend API keys automatically when tenant subscription expires'],
            ].map(([key, label]) => (
              <label key={key} className="flex items-center gap-2.5">
                <input type="checkbox" checked={Boolean(policy[key])} onChange={(e) => setPolicy({ ...policy, [key]: e.target.checked })} />
                <span>{label}</span>
              </label>
            ))}
          </div>

          <div className="flex flex-wrap gap-3">
            <button type="submit" className="px-5 py-2.5 rounded-xl bg-amber-500 text-slate-950 font-bold text-xs">Save Policy</button>
            <button type="button" onClick={handleRunSweep} className="px-5 py-2.5 rounded-xl border border-amber-500/40 bg-amber-500/10 text-amber-300 font-semibold text-xs flex items-center gap-1.5">
              <Play className="w-3.5 h-3.5" /> Run Lifecycle Sweep Now
            </button>
          </div>

          {sweepResult && (
            <div className="rounded-xl bg-slate-950 border border-slate-800 p-4 text-xs font-mono text-emerald-300">
              Checked: {sweepResult.checkedTenants} | Warned: {sweepResult.warned} | Grace: {sweepResult.movedToGrace} | Read-Only/Suspended: {sweepResult.suspendedOrReadOnly} | API Suspended: {sweepResult.apiSuspended}
            </div>
          )}
        </form>
      )}

      {section === 'invoices' && (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 text-slate-400 font-mono uppercase">
              <tr><th className="p-3">Invoice</th><th className="p-3">Tenant</th><th className="p-3">Plan / Amount</th><th className="p-3">Method / Ref</th><th className="p-3">Status</th><th className="p-3"></th></tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {invoices.map((inv) => (
                <tr key={inv.id}>
                  <td className="p-3 font-mono text-white">{inv.invoice_number}</td>
                  <td className="p-3">{inv.tenant_name || `Tenant #${inv.tenant_id}`}</td>
                  <td className="p-3">{inv.plan_code} • {Number(inv.amount).toLocaleString()} {inv.currency}</td>
                  <td className="p-3 text-slate-400">{inv.payment_method} {inv.payment_reference ? `• ${inv.payment_reference}` : ''}</td>
                  <td className="p-3 font-semibold">{inv.status}</td>
                  <td className="p-3 text-right">
                    {inv.status === 'PENDING' && inv.subscription_id && (
                      <button onClick={() => handleVerifySubscription(inv.subscription_id)} className="px-3 py-1 rounded-lg bg-emerald-500 text-slate-950 font-bold text-[11px]">
                        Verify & Restore
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {section === 'api' && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 overflow-x-auto">
            <div className="px-4 py-3 border-b border-slate-800 text-xs font-bold text-white">Tenant & Developer API Keys ({apiKeys.length})</div>
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 text-slate-400 font-mono uppercase">
                <tr><th className="p-3">Key</th><th className="p-3">Tenant / Email</th><th className="p-3">Limits</th><th className="p-3">Status</th><th className="p-3">Actions</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {apiKeys.map((k) => (
                  <tr key={k.id}>
                    <td className="p-3 font-mono text-white">{k.key_id}</td>
                    <td className="p-3">{k.tenant_name || k.customer_email}</td>
                    <td className="p-3 text-slate-400">{k.rate_limit_per_minute}/min • {k.monthly_quota < 0 ? '∞' : k.monthly_quota}/mo</td>
                    <td className="p-3">{k.status}</td>
                    <td className="p-3 flex gap-2">
                      <button onClick={() => handleApiAction(k.id, 'KEY', k.status === 'ACTIVE' ? 'SUSPEND' : 'REACTIVATE')} className="text-amber-400 hover:underline">{k.status === 'ACTIVE' ? 'Suspend' : 'Activate'}</button>
                      <button onClick={() => handleApiAction(k.id, 'KEY', 'RENEW')} className="text-emerald-400 hover:underline">+30d</button>
                      <button onClick={() => handleApiAction(k.id, 'KEY', 'REVOKE')} className="text-red-400 hover:underline">Revoke</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {apiEntitlements.length > 0 && (
            <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 text-xs text-slate-400">
              Active API Entitlements tracked: <strong className="text-white">{apiEntitlements.length}</strong>
            </div>
          )}
        </div>
      )}

      {section === 'emails' && (
        <div className="space-y-3">
          <div className="flex justify-end">
            <button onClick={handleRetryEmails} className="px-4 py-2 rounded-xl bg-amber-500 text-slate-950 font-bold text-xs">
              Retry Queued Emails
            </button>
          </div>
          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 text-slate-400 font-mono uppercase">
                <tr><th className="p-3">Time</th><th className="p-3">Category</th><th className="p-3">Recipient</th><th className="p-3">Subject</th><th className="p-3">Status</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {emailLogs.map((l) => (
                  <tr key={l.id}>
                    <td className="p-3 font-mono text-slate-400">{String(l.created_at).slice(0, 16).replace('T', ' ')}</td>
                    <td className="p-3 font-mono text-amber-400">{l.category}</td>
                    <td className="p-3">{l.recipient}</td>
                    <td className="p-3 text-slate-200">{l.subject}</td>
                    <td className="p-3">{l.status} {l.attempts > 1 ? `(${l.attempts}x)` : ''}</td>
                  </tr>
                ))}
                {emailLogs.length === 0 && <tr><td colSpan={5} className="p-6 text-center text-slate-500">No SMTP delivery logs recorded yet.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {section === 'support' && (
        <div className="space-y-4">
          {tickets.map((t) => (
            <div key={t.id} className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 space-y-2.5 text-xs">
              <div className="flex justify-between">
                <span className="font-mono text-amber-400">{t.ticket_number} • {t.tenant_name || `Tenant #${t.tenant_id}`}</span>
                <span className="font-semibold text-white">{t.status} ({t.priority})</span>
              </div>
              <div className="text-sm font-bold text-white">{t.subject}</div>
              <p className="text-slate-300">{t.message}</p>
              {t.admin_reply && (
                <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/30 p-2.5 text-emerald-200">
                  <strong>Replied by {t.replied_by}:</strong> {t.admin_reply}
                </div>
              )}
              <div className="flex gap-2 pt-1">
                <input
                  placeholder="Write reply (sends via SMTP)..."
                  value={replyDrafts[t.id] || ''}
                  onChange={(e) => setReplyDrafts({ ...replyDrafts, [t.id]: e.target.value })}
                  className="flex-1 rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-white"
                />
                <button onClick={() => handleReplyTicket(t.id)} className="px-4 py-2 rounded-lg bg-amber-500 text-slate-950 font-bold">Reply</button>
              </div>
            </div>
          ))}
          {tickets.length === 0 && <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-8 text-center text-slate-500 text-xs">No support tickets yet.</div>}
        </div>
      )}
    </div>
  );
}
