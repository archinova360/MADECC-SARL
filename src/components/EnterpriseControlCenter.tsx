import React, { useEffect, useState } from 'react';
import {
  ShieldCheck,
  Users,
  KeyRound,
  Globe,
  Activity,
  Home,
  RefreshCw,
  LogOut,
  Plus,
  Trash2,
  Mail,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Ban,
  Settings,
  LayoutGrid,
} from 'lucide-react';
import { extractApiError, formatErrorText } from '../lib/formatApiError.ts';
import SuperAdminDutyPostsPanel from './SuperAdminDutyPostsPanel.tsx';

interface EnterpriseControlCenterProps {
  onNavigate: (tab: string) => void;
  onSignOut: () => void;
}

type ControlTab = 'duty-posts' | 'ownership' | 'staff' | 'roles' | 'domains' | 'audit';

async function apiFetch(url: string, init?: RequestInit) {
  const res = await fetch(url, {
    credentials: 'include',
    ...init,
    headers: {
      Accept: 'application/json',
      'X-Requested-With': 'fetch',
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init?.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

export default function EnterpriseControlCenter({
  onNavigate,
  onSignOut,
}: EnterpriseControlCenterProps) {
  const [activeTab, setActiveTab] = useState<ControlTab>('duty-posts');
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<{ status: number; message: string } | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [me, setMe] = useState<any>(null);

  // Data slices
  const [allowlist, setAllowlist] = useState<any[]>([]);
  const [ownership, setOwnership] = useState<any>(null);
  const [staff, setStaff] = useState<any[]>([]);
  const [roles, setRoles] = useState<any[]>([]);
  const [permissions, setPermissions] = useState<any[]>([]);
  const [portals, setPortals] = useState<any[]>([]);
  const [domains, setDomains] = useState<any[]>([]);
  const [logs, setLogs] = useState<any[]>([]);
  const [activeSessions, setActiveSessions] = useState<any[]>([]);

  // Form states
  const [newAllowEmail, setNewAllowEmail] = useState('');
  const [newAllowNotes, setNewAllowNotes] = useState('');

  const [staffForm, setStaffForm] = useState({
    fullName: '',
    email: '',
    employeeNumber: '',
    department: 'Operations',
    position: '',
    jobDescription: '',
    phone: '',
    roleSlugs: ['general_staff'],
    sendInvite: true,
  });

  const [roleForm, setRoleForm] = useState({
    name: '',
    department: 'General',
    portalSlug: 'staff',
    description: '',
    permissions: ['staff:self'] as string[],
  });

  const [domainForm, setDomainForm] = useState({
    domain: '',
    siteName: 'MADECC GROUP',
    tagline: '',
    defaultPortalSlug: 'home',
    redirectToDomain: '',
    seoTitle: '',
    seoDescription: '',
    emailSenderName: 'MADECC GROUP',
    emailSenderAddress: '',
    ga4MeasurementId: '',
    adsensePublisherId: '',
    isPrimary: false,
  });

  const [busy, setBusy] = useState(false);
  const [pwForm, setPwForm] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
  const [pwError, setPwError] = useState('');

  const notify = (type: 'success' | 'error', message: unknown) => {
    const safeMessage = formatErrorText(message, type === 'error' ? 'Operation failed.' : 'Done.');
    setFeedback({ type, message: safeMessage });
    setTimeout(() => {
      setFeedback((cur) => (cur?.message === safeMessage ? null : cur));
    }, 6500);
  };

  const loadAll = async () => {
    setLoading(true);
    setAuthError(null);
    const meRes = await apiFetch('/api/enterprise-auth/me');
    if (!meRes.ok || !meRes.data?.success) {
      setAuthError({
        status: meRes.status,
        message: extractApiError(meRes.data, 'Please sign in as an authorized administrator to open the Enterprise Control Center.'),
      });
      setLoading(false);
      return;
    }
    setMe(meRes.data);
    if (meRes.data?.mustChangePassword) {
      setLoading(false);
      return;
    }

    const [allowRes, staffRes, roleRes, permRes, domRes, audRes] = await Promise.all([
      apiFetch('/api/enterprise-admin/claim-allowlist'),
      apiFetch('/api/enterprise-admin/staff'),
      apiFetch('/api/enterprise-admin/roles'),
      apiFetch('/api/enterprise-admin/permissions'),
      apiFetch('/api/enterprise-admin/domains'),
      apiFetch('/api/enterprise-admin/audit-logs?limit=80'),
    ]);

    if (allowRes.ok) {
      setAllowlist(allowRes.data.items || []);
      setOwnership(allowRes.data.ownership || null);
    }
    if (staffRes.ok) setStaff(staffRes.data.staff || []);
    if (roleRes.ok) setRoles(roleRes.data.roles || []);
    if (permRes.ok) {
      setPermissions(permRes.data.permissions || []);
      setPortals(permRes.data.portals || []);
    }
    if (domRes.ok) setDomains(domRes.data.domains || []);
    if (audRes.ok) {
      setLogs(audRes.data.logs || []);
      setActiveSessions(audRes.data.activeSessions || []);
    }
    setLoading(false);
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleLogout = async () => {
    await apiFetch('/api/enterprise-auth/logout', { method: 'POST' });
    onSignOut();
    window.history.pushState({}, '', '/login');
    onNavigate('login');
  };

  const handleMandatoryPasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwError('');
    if (pwForm.newPassword !== pwForm.confirmPassword) {
      setPwError('New passwords do not match.');
      return;
    }
    setBusy(true);
    const res = await apiFetch('/api/enterprise-auth/password/change', {
      method: 'POST',
      body: JSON.stringify({
        currentPassword: pwForm.currentPassword,
        newPassword: pwForm.newPassword,
      }),
    });
    setBusy(false);
    if (!res.ok || !res.data?.success) {
      setPwError(extractApiError(res.data, 'Could not update your password. Please try again.'));
      return;
    }
    setPwForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
    notify('success', res.data?.message || 'Permanent password saved!');
    loadAll();
  };

  const handleAddAllowlist = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const res = await apiFetch('/api/enterprise-admin/claim-allowlist', {
      method: 'POST',
      body: JSON.stringify({ email: newAllowEmail.trim(), notes: newAllowNotes.trim() }),
    });
    setBusy(false);
    if (!res.ok) return notify('error', res.data?.error || 'Could not add authorized email.');
    setNewAllowEmail('');
    setNewAllowNotes('');
    notify('success', 'Authorized administrator email added to Neon PostgreSQL.');
    loadAll();
  };

  const handleRemoveAllowlist = async (id: number) => {
    setBusy(true);
    const res = await apiFetch(`/api/enterprise-admin/claim-allowlist/${id}`, { method: 'DELETE' });
    setBusy(false);
    if (!res.ok) return notify('error', res.data?.error || 'Could not remove email.');
    notify('success', 'Allowlist entry removed.');
    loadAll();
  };

  const handleCreateStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const res = await apiFetch('/api/enterprise-admin/staff', {
      method: 'POST',
      body: JSON.stringify(staffForm),
    });
    setBusy(false);
    if (!res.ok) return notify('error', res.data?.error || 'Could not create staff account.');
    setStaffForm({
      fullName: '',
      email: '',
      employeeNumber: '',
      department: 'Operations',
      position: '',
      jobDescription: '',
      phone: '',
      roleSlugs: ['general_staff'],
      sendInvite: true,
    });
    notify('success', res.data?.message || 'Staff account provisioned.');
    loadAll();
  };

  const handleStaffStatus = async (id: number, status: string) => {
    setBusy(true);
    const res = await apiFetch(`/api/enterprise-admin/staff/${id}`, {
      method: 'PUT',
      body: JSON.stringify({ status }),
    });
    setBusy(false);
    if (!res.ok) return notify('error', res.data?.error || 'Could not update staff status.');
    notify('success', `Staff status updated to ${status}.`);
    loadAll();
  };

  const handleResendInvite = async (id: number) => {
    setBusy(true);
    const res = await apiFetch(`/api/enterprise-admin/staff/${id}/send-invite`, { method: 'POST' });
    setBusy(false);
    if (!res.ok) return notify('error', res.data?.error || 'Failed to resend invite.');
    notify('success', res.data?.message || 'Invitation email sent.');
  };

  const handleCreateRole = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const res = await apiFetch('/api/enterprise-admin/roles', {
      method: 'POST',
      body: JSON.stringify(roleForm),
    });
    setBusy(false);
    if (!res.ok) return notify('error', res.data?.error || 'Could not create role.');
    setRoleForm({
      name: '',
      department: 'General',
      portalSlug: 'staff',
      description: '',
      permissions: ['staff:self'],
    });
    notify('success', 'Custom role created in Neon PostgreSQL.');
    loadAll();
  };

  const handleAddDomain = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const res = await apiFetch('/api/enterprise-admin/domains', {
      method: 'POST',
      body: JSON.stringify(domainForm),
    });
    setBusy(false);
    if (!res.ok) return notify('error', res.data?.error || 'Could not register domain.');
    setDomainForm({
      domain: '',
      siteName: 'MADECC GROUP',
      tagline: '',
      defaultPortalSlug: 'home',
      redirectToDomain: '',
      seoTitle: '',
      seoDescription: '',
      emailSenderName: 'MADECC GROUP',
      emailSenderAddress: '',
      ga4MeasurementId: '',
      adsensePublisherId: '',
      isPrimary: false,
    });
    notify('success', 'Domain registered. Add the DNS TXT record shown below to verify ownership.');
    loadAll();
  };

  const handleVerifyDomain = async (id: number) => {
    setBusy(true);
    const res = await apiFetch(`/api/enterprise-admin/domains/${id}/verify`, { method: 'POST' });
    setBusy(false);
    if (!res.ok) return notify('error', res.data?.error || 'DNS verification failed.');
    if (res.data?.verified) {
      notify('success', 'Domain DNS TXT record verified! Domain is now active.');
    } else {
      notify('error', res.data?.error || 'TXT record not found yet. Check DNS and retry.');
    }
    loadAll();
  };

  const handleRevokeSession = async (id: number) => {
    setBusy(true);
    const res = await apiFetch(`/api/enterprise-admin/sessions/${id}/revoke`, { method: 'POST' });
    setBusy(false);
    if (!res.ok) return notify('error', res.data?.error || 'Failed to revoke session.');
    notify('success', 'Active session revoked immediately.');
    loadAll();
  };

  if (loading) {
    return (
      <div className="min-h-[70vh] bg-[#0A0A0B] flex flex-col items-center justify-center gap-4 text-slate-200">
        <Loader2 className="w-10 h-10 text-amber-400 animate-spin" />
        <p className="text-lg font-semibold">Loading Enterprise Control Center...</p>
      </div>
    );
  }

  if (authError) {
    return (
      <div className="min-h-[70vh] bg-[#0A0A0B] text-slate-100 py-14 px-4">
        <div className="max-w-xl mx-auto bg-[#111114] border border-amber-500/40 rounded-2xl p-8 text-center space-y-5">
          <ShieldCheck className="w-12 h-12 text-amber-400 mx-auto" />
          <h1 className="text-2xl font-extrabold">Enterprise Control Center</h1>
          <p className="text-base text-slate-300">{authError.message}</p>
          <div className="flex flex-wrap justify-center gap-3">
            <button
              type="button"
              onClick={() => {
                window.history.pushState({}, '', '/login');
                onNavigate('login');
              }}
              className="min-h-[46px] px-6 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-base cursor-pointer"
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => onNavigate('home')}
              className="min-h-[46px] px-6 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-semibold text-base cursor-pointer"
            >
              Home
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (me?.mustChangePassword) {
    return (
      <div className="min-h-[75vh] bg-[#0A0A0B] text-slate-100 py-14 px-4">
        <div className="max-w-lg mx-auto bg-[#111114] border border-amber-500/40 rounded-2xl p-8 space-y-6">
          <div className="flex items-center gap-3">
            <KeyRound className="w-10 h-10 text-amber-400 shrink-0" />
            <div>
              <h1 className="text-2xl font-extrabold text-white">Change Temporary Password</h1>
              <p className="text-sm text-amber-300">{me?.user?.email}</p>
            </div>
          </div>
          <p className="text-base text-slate-300">
            For security, you must replace your temporary password with a strong permanent password before opening the Enterprise Control Center.
          </p>
          {pwError && (
            <div role="alert" className="p-3.5 rounded-xl bg-red-950/60 border border-red-500/50 text-red-100 text-sm flex items-start gap-2">
              <AlertCircle className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
              <span>{pwError}</span>
            </div>
          )}
          <form onSubmit={handleMandatoryPasswordChange} className="space-y-4">
            <div>
              <label htmlFor="ecc-cur-pw" className="block text-sm font-semibold text-slate-200 mb-1.5">
                Current Temporary Password
              </label>
              <input
                id="ecc-cur-pw"
                type="password"
                required
                autoComplete="current-password"
                value={pwForm.currentPassword}
                onChange={(e) => setPwForm({ ...pwForm, currentPassword: e.target.value })}
                className="w-full min-h-[46px] px-4 rounded-xl bg-slate-950 border border-slate-700 focus:border-amber-500 focus:outline-none text-base text-white"
              />
            </div>
            <div>
              <label htmlFor="ecc-new-pw" className="block text-sm font-semibold text-slate-200 mb-1.5">
                New Permanent Password
              </label>
              <input
                id="ecc-new-pw"
                type="password"
                required
                autoComplete="new-password"
                placeholder="Min 10 chars, upper, lower, number, symbol"
                value={pwForm.newPassword}
                onChange={(e) => setPwForm({ ...pwForm, newPassword: e.target.value })}
                className="w-full min-h-[46px] px-4 rounded-xl bg-slate-950 border border-slate-700 focus:border-amber-500 focus:outline-none text-base text-white"
              />
            </div>
            <div>
              <label htmlFor="ecc-conf-pw" className="block text-sm font-semibold text-slate-200 mb-1.5">
                Confirm Permanent Password
              </label>
              <input
                id="ecc-conf-pw"
                type="password"
                required
                autoComplete="new-password"
                value={pwForm.confirmPassword}
                onChange={(e) => setPwForm({ ...pwForm, confirmPassword: e.target.value })}
                className="w-full min-h-[46px] px-4 rounded-xl bg-slate-950 border border-slate-700 focus:border-amber-500 focus:outline-none text-base text-white"
              />
            </div>
            <div className="flex flex-wrap gap-3 pt-2">
              <button
                type="submit"
                disabled={busy}
                className="flex-1 min-h-[48px] px-5 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-slate-950 font-extrabold text-base cursor-pointer inline-flex items-center justify-center gap-2"
              >
                {busy && <Loader2 className="w-5 h-5 animate-spin" />}
                Save &amp; Unlock Control Center
              </button>
              <button
                type="button"
                onClick={handleLogout}
                className="min-h-[48px] px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-semibold text-base cursor-pointer"
              >
                Sign Out
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  const tabs: { id: ControlTab; label: string; icon: React.ComponentType<any> }[] = [
    { id: 'duty-posts', label: 'Duty Posts (13)', icon: LayoutGrid },
    { id: 'ownership', label: 'Ownership & Allowlist', icon: ShieldCheck },
    { id: 'staff', label: 'Staff Accounts', icon: Users },
    { id: 'roles', label: 'Roles & Portals', icon: KeyRound },
    { id: 'domains', label: 'Domains & SEO', icon: Globe },
    { id: 'audit', label: 'Audit & Sessions', icon: Activity },
  ];

  return (
    <div className="min-h-screen bg-[#0A0A0B] text-slate-100 py-8 px-4 sm:px-6 lg:px-8">
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Header */}
        <header className="bg-[#111114] border border-amber-500/30 rounded-2xl p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <p className="text-xs font-mono uppercase tracking-widest text-amber-400 font-bold">
              Neon PostgreSQL Authoritative Control Plane
            </p>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-white mt-1">
              Enterprise Control Center
            </h1>
            <p className="text-base text-slate-300 mt-1">
              Manage Super Admin ownership, staff provisioning, 23+ role-based portals, multi-domain routing, and login security.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => onNavigate('admin')}
              className="inline-flex items-center gap-2 min-h-[44px] px-4 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-sm sm:text-base cursor-pointer"
            >
              <Settings className="w-4 h-4" />
              Main Admin Studio
            </button>
            <button
              type="button"
              onClick={() => onNavigate('home')}
              className="inline-flex items-center gap-2 min-h-[44px] px-4 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 font-semibold text-sm sm:text-base cursor-pointer"
            >
              <Home className="w-4 h-4 text-amber-400" />
              Home
            </button>
            <button
              type="button"
              onClick={loadAll}
              className="inline-flex items-center gap-2 min-h-[44px] px-4 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 font-semibold text-sm sm:text-base cursor-pointer"
            >
              <RefreshCw className="w-4 h-4 text-amber-400" />
              Refresh
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-2 min-h-[44px] px-4 rounded-xl bg-red-950/60 hover:bg-red-900/70 border border-red-500/40 text-red-100 font-semibold text-sm sm:text-base cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              Sign Out
            </button>
          </div>
        </header>

        {feedback && (
          <div
            role={feedback.type === 'error' ? 'alert' : 'status'}
            className={`p-4 rounded-xl border flex items-start gap-3 text-base ${
              feedback.type === 'error'
                ? 'bg-red-950/70 border-red-500/50 text-red-100'
                : 'bg-emerald-950/70 border-emerald-500/50 text-emerald-100'
            }`}
          >
            {feedback.type === 'error' ? (
              <AlertCircle className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
            ) : (
              <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
            )}
            <span>{feedback.message}</span>
          </div>
        )}

        {/* Navigation Tabs */}
        <nav aria-label="Enterprise Control Sections" className="flex flex-wrap gap-2">
          {tabs.map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`inline-flex items-center gap-2 min-h-[46px] px-4 rounded-xl border text-base font-bold transition-colors cursor-pointer ${
                  active
                    ? 'bg-amber-500 text-slate-950 border-amber-400'
                    : 'bg-[#111114] text-slate-200 border-slate-800 hover:border-amber-500/40'
                }`}
              >
                <Icon className="w-5 h-5" />
                {t.label}
              </button>
            );
          })}
        </nav>

        {/* DUTY POSTS (13) TAB */}
        {activeTab === 'duty-posts' && (
          <SuperAdminDutyPostsPanel onNavigate={onNavigate} onNotify={notify} />
        )}

        {/* OWNERSHIP TAB */}
        {activeTab === 'ownership' && (
          <div className="space-y-6">
            <section className="bg-[#111114] border border-slate-800 rounded-2xl p-6 space-y-3">
              <h2 className="text-xl font-bold text-white">Platform Ownership Status</h2>
              <p className="text-base text-slate-300">
                Signed in as <strong className="text-amber-300">{me?.user?.email}</strong>
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
                <div className="p-4 rounded-xl bg-slate-950 border border-slate-800">
                  <p className="text-sm text-slate-400">Ownership Claimed</p>
                  <p className="text-lg font-extrabold text-amber-400 mt-1">
                    {ownership?.claimed ? 'Yes (Locked)' : 'Open (Unclaimed)'}
                  </p>
                </div>
                <div className="p-4 rounded-xl bg-slate-950 border border-slate-800">
                  <p className="text-sm text-slate-400">Claimed By</p>
                  <p className="text-base font-bold text-white mt-1 break-all">
                    {ownership?.claimed_by_email || '—'}
                  </p>
                </div>
                <div className="p-4 rounded-xl bg-slate-950 border border-slate-800">
                  <p className="text-sm text-slate-400">Public Claiming</p>
                  <p className="text-lg font-extrabold text-emerald-400 mt-1">
                    {ownership?.claim_disabled ? 'Disabled' : 'Requires Bootstrap Secret'}
                  </p>
                </div>
              </div>
            </section>

            <section className="bg-[#111114] border border-slate-800 rounded-2xl p-6 space-y-5">
              <h2 className="text-xl font-bold text-white">Authorized Super Admin Allowlist</h2>
              <form onSubmit={handleAddAllowlist} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input
                  type="email"
                  required
                  value={newAllowEmail}
                  onChange={(e) => setNewAllowEmail(e.target.value)}
                  placeholder="Add authorized email..."
                  className="min-h-[46px] px-4 rounded-xl bg-slate-950 border border-slate-700 text-base text-white"
                />
                <input
                  type="text"
                  value={newAllowNotes}
                  onChange={(e) => setNewAllowNotes(e.target.value)}
                  placeholder="Optional note (e.g. Executive backup)"
                  className="min-h-[46px] px-4 rounded-xl bg-slate-950 border border-slate-700 text-base text-white"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="min-h-[46px] px-5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-base inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Plus className="w-5 h-5" />
                  Add Email
                </button>
              </form>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-900 border-b border-slate-800 text-xs uppercase text-slate-400">
                      <th className="py-3 px-4">Email</th>
                      <th className="py-3 px-4">Notes</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800 text-base">
                    {allowlist.map((item) => (
                      <tr key={item.id}>
                        <td className="py-3.5 px-4 font-semibold text-white">{item.email}</td>
                        <td className="py-3.5 px-4 text-slate-300">{item.notes || '—'}</td>
                        <td className="py-3.5 px-4">
                          <span className="px-2.5 py-1 rounded bg-amber-500/15 border border-amber-500/35 text-amber-300 text-xs font-bold uppercase">
                            {item.claimed_at ? 'CLAIMED' : 'AUTHORIZED'}
                          </span>
                        </td>
                        <td className="py-3.5 px-4">
                          {!item.claimed_at && (
                            <button
                              type="button"
                              onClick={() => handleRemoveAllowlist(item.id)}
                              className="inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-lg bg-red-950/60 hover:bg-red-900/70 text-red-200 text-sm font-semibold cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                              Remove
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                    {allowlist.length === 0 && (
                      <tr>
                        <td colSpan={4} className="py-8 text-center text-slate-400">
                          No allowlist entries returned.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        )}

        {/* STAFF TAB */}
        {activeTab === 'staff' && (
          <div className="space-y-6">
            <section className="bg-[#111114] border border-slate-800 rounded-2xl p-6 space-y-4">
              <h2 className="text-xl font-bold text-white">Provision New Staff Account</h2>
              <form onSubmit={handleCreateStaff} className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                <input
                  type="text"
                  required
                  value={staffForm.fullName}
                  onChange={(e) => setStaffForm({ ...staffForm, fullName: e.target.value })}
                  placeholder="Full Name *"
                  className="min-h-[46px] px-4 rounded-xl bg-slate-950 border border-slate-700 text-base text-white"
                />
                <input
                  type="email"
                  required
                  value={staffForm.email}
                  onChange={(e) => setStaffForm({ ...staffForm, email: e.target.value })}
                  placeholder="Work Email *"
                  className="min-h-[46px] px-4 rounded-xl bg-slate-950 border border-slate-700 text-base text-white"
                />
                <input
                  type="text"
                  value={staffForm.employeeNumber}
                  onChange={(e) => setStaffForm({ ...staffForm, employeeNumber: e.target.value })}
                  placeholder="Employee ID (auto if blank)"
                  className="min-h-[46px] px-4 rounded-xl bg-slate-950 border border-slate-700 text-base text-white"
                />
                <input
                  type="text"
                  value={staffForm.department}
                  onChange={(e) => setStaffForm({ ...staffForm, department: e.target.value })}
                  placeholder="Department"
                  className="min-h-[46px] px-4 rounded-xl bg-slate-950 border border-slate-700 text-base text-white"
                />
                <input
                  type="text"
                  value={staffForm.position}
                  onChange={(e) => setStaffForm({ ...staffForm, position: e.target.value })}
                  placeholder="Position / Job Title"
                  className="min-h-[46px] px-4 rounded-xl bg-slate-950 border border-slate-700 text-base text-white"
                />
                <select
                  value={staffForm.roleSlugs[0] || 'general_staff'}
                  onChange={(e) => setStaffForm({ ...staffForm, roleSlugs: [e.target.value] })}
                  className="min-h-[46px] px-4 rounded-xl bg-slate-950 border border-slate-700 text-base text-white"
                >
                  {roles.map((r) => (
                    <option key={r.slug} value={r.slug}>
                      {r.name} ({r.portal_slug})
                    </option>
                  ))}
                  {roles.length === 0 && <option value="general_staff">General Staff</option>}
                </select>
                <label className="flex items-center gap-3 text-base text-slate-200 min-h-[46px] md:col-span-2">
                  <input
                    type="checkbox"
                    checked={staffForm.sendInvite}
                    onChange={(e) => setStaffForm({ ...staffForm, sendInvite: e.target.checked })}
                    className="w-5 h-5 accent-amber-500"
                  />
                  Send secure activation link via SMTP (no permanent passwords emailed)
                </label>
                <button
                  type="submit"
                  disabled={busy}
                  className="min-h-[46px] px-5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-base inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Plus className="w-5 h-5" />
                  Create Staff Account
                </button>
              </form>
            </section>

            <section className="bg-[#111114] border border-slate-800 rounded-2xl overflow-hidden">
              <div className="p-6 border-b border-slate-800">
                <h2 className="text-xl font-bold text-white">Staff Directory ({staff.length})</h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-900 border-b border-slate-800 text-xs uppercase text-slate-400">
                      <th className="py-3 px-4">Employee</th>
                      <th className="py-3 px-4">Department &amp; Role</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800 text-base">
                    {staff.map((s) => (
                      <tr key={s.id}>
                        <td className="py-4 px-4">
                          <div className="font-bold text-white">{s.full_name}</div>
                          <div className="text-sm text-slate-400">{s.email} • {s.employee_number}</div>
                        </td>
                        <td className="py-4 px-4 text-slate-300">
                          <div>{s.department} • {s.position}</div>
                          <div className="text-sm text-amber-300">
                            {(s.roles || []).map((r: any) => r.name).join(', ') || 'General Staff'}
                          </div>
                        </td>
                        <td className="py-4 px-4">
                          <span className="px-2.5 py-1 rounded bg-slate-800 border border-slate-700 text-amber-300 text-xs font-bold uppercase">
                            {s.status}
                          </span>
                        </td>
                        <td className="py-4 px-4">
                          <div className="flex flex-wrap gap-2">
                            {s.status === 'PENDING_INVITE' && (
                              <button
                                type="button"
                                onClick={() => handleResendInvite(s.id)}
                                className="inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded-lg bg-amber-500/20 border border-amber-500/40 text-amber-200 text-sm font-semibold cursor-pointer"
                              >
                                <Mail className="w-4 h-4" />
                                Resend Invite
                              </button>
                            )}
                            {s.status !== 'SUSPENDED' ? (
                              <button
                                type="button"
                                onClick={() => handleStaffStatus(s.id, 'SUSPENDED')}
                                className="inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded-lg bg-red-950/60 border border-red-500/40 text-red-200 text-sm font-semibold cursor-pointer"
                              >
                                <Ban className="w-4 h-4" />
                                Suspend
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleStaffStatus(s.id, 'ACTIVE')}
                                className="inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded-lg bg-emerald-950/60 border border-emerald-500/40 text-emerald-200 text-sm font-semibold cursor-pointer"
                              >
                                <CheckCircle2 className="w-4 h-4" />
                                Reactivate
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                    {staff.length === 0 && (
                      <tr>
                        <td colSpan={4} className="py-10 text-center text-slate-400">
                          No staff accounts provisioned yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        )}

        {/* ROLES TAB */}
        {activeTab === 'roles' && (
          <div className="space-y-6">
            <section className="bg-[#111114] border border-slate-800 rounded-2xl p-6 space-y-4">
              <h2 className="text-xl font-bold text-white">Create Custom Role</h2>
              <form onSubmit={handleCreateRole} className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <input
                    type="text"
                    required
                    value={roleForm.name}
                    onChange={(e) => setRoleForm({ ...roleForm, name: e.target.value })}
                    placeholder="Role Name (e.g. Regional Auditor)"
                    className="min-h-[46px] px-4 rounded-xl bg-slate-950 border border-slate-700 text-base text-white"
                  />
                  <input
                    type="text"
                    value={roleForm.department}
                    onChange={(e) => setRoleForm({ ...roleForm, department: e.target.value })}
                    placeholder="Department"
                    className="min-h-[46px] px-4 rounded-xl bg-slate-950 border border-slate-700 text-base text-white"
                  />
                  <select
                    value={roleForm.portalSlug}
                    onChange={(e) => setRoleForm({ ...roleForm, portalSlug: e.target.value })}
                    className="min-h-[46px] px-4 rounded-xl bg-slate-950 border border-slate-700 text-base text-white"
                  >
                    {portals.map((p) => (
                      <option key={p.slug} value={p.slug}>
                        Default Portal: {p.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex flex-wrap gap-2">
                  {permissions.map((perm) => {
                    const checked = roleForm.permissions.includes(perm.code);
                    return (
                      <button
                        key={perm.code}
                        type="button"
                        onClick={() =>
                          setRoleForm({
                            ...roleForm,
                            permissions: checked
                              ? roleForm.permissions.filter((c) => c !== perm.code)
                              : [...roleForm.permissions, perm.code],
                          })
                        }
                        className={`min-h-[38px] px-3 rounded-lg border text-sm font-semibold cursor-pointer ${
                          checked
                            ? 'bg-amber-500/25 border-amber-400 text-amber-200'
                            : 'bg-slate-950 border-slate-700 text-slate-400'
                        }`}
                      >
                        {perm.code}
                      </button>
                    );
                  })}
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="min-h-[46px] px-6 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-base cursor-pointer"
                >
                  Save Custom Role
                </button>
              </form>
            </section>

            <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {roles.map((r) => (
                <div key={r.id} className="bg-[#111114] border border-slate-800 rounded-2xl p-5 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-lg font-bold text-white">{r.name}</h3>
                    <span className="text-xs font-mono px-2 py-0.5 rounded bg-amber-500/15 text-amber-300">
                      /portal/{r.portal_slug}
                    </span>
                  </div>
                  <p className="text-sm text-slate-400">{r.department}</p>
                  <p className="text-sm text-slate-300">{r.description || 'Enterprise role definition.'}</p>
                  <div className="text-xs text-slate-400 pt-1">
                    Permissions: {(r.permissions || []).length}
                  </div>
                </div>
              ))}
            </section>
          </div>
        )}

        {/* DOMAINS TAB */}
        {activeTab === 'domains' && (
          <div className="space-y-6">
            <section className="bg-[#111114] border border-slate-800 rounded-2xl p-6 space-y-4">
              <h2 className="text-xl font-bold text-white">Register Additional Domain</h2>
              <form onSubmit={handleAddDomain} className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                <input
                  type="text"
                  required
                  value={domainForm.domain}
                  onChange={(e) => setDomainForm({ ...domainForm, domain: e.target.value })}
                  placeholder="subsidiary.example.com *"
                  className="min-h-[46px] px-4 rounded-xl bg-slate-950 border border-slate-700 text-base text-white"
                />
                <input
                  type="text"
                  value={domainForm.siteName}
                  onChange={(e) => setDomainForm({ ...domainForm, siteName: e.target.value })}
                  placeholder="Brand / Site Name"
                  className="min-h-[46px] px-4 rounded-xl bg-slate-950 border border-slate-700 text-base text-white"
                />
                <input
                  type="text"
                  value={domainForm.ga4MeasurementId}
                  onChange={(e) => setDomainForm({ ...domainForm, ga4MeasurementId: e.target.value })}
                  placeholder="GA4 ID (optional)"
                  className="min-h-[46px] px-4 rounded-xl bg-slate-950 border border-slate-700 text-base text-white"
                />
                <input
                  type="text"
                  value={domainForm.seoTitle}
                  onChange={(e) => setDomainForm({ ...domainForm, seoTitle: e.target.value })}
                  placeholder="Default SEO Title"
                  className="min-h-[46px] px-4 rounded-xl bg-slate-950 border border-slate-700 text-base text-white"
                />
                <input
                  type="text"
                  value={domainForm.adsensePublisherId}
                  onChange={(e) => setDomainForm({ ...domainForm, adsensePublisherId: e.target.value })}
                  placeholder="AdSense Publisher ID (optional)"
                  className="min-h-[46px] px-4 rounded-xl bg-slate-950 border border-slate-700 text-base text-white"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="min-h-[46px] px-5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-base inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Plus className="w-5 h-5" />
                  Register Domain
                </button>
              </form>
            </section>

            <section className="space-y-4">
              {domains.map((d) => (
                <div key={d.id} className="bg-[#111114] border border-slate-800 rounded-2xl p-6 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-xl font-bold text-white">{d.domain}</h3>
                        {d.is_primary && (
                          <span className="px-2 py-0.5 rounded bg-amber-500 text-slate-950 text-xs font-extrabold uppercase">
                            Primary
                          </span>
                        )}
                        <span className="px-2 py-0.5 rounded bg-slate-800 border border-slate-700 text-amber-300 text-xs font-bold uppercase">
                          {d.verification_status || (d.is_active ? 'ACTIVE' : 'PENDING')}
                        </span>
                      </div>
                      <p className="text-sm text-slate-400 mt-1">
                        {d.site_name} • Portal: {d.default_portal_slug} • SSL: {d.ssl_status || 'Verify at host'}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleVerifyDomain(d.id)}
                      className="min-h-[44px] px-5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-sm sm:text-base cursor-pointer"
                    >
                      Verify DNS TXT Now
                    </button>
                  </div>
                  {d.verification_host && d.verification_value && (
                    <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 text-sm font-mono text-slate-300 space-y-1">
                      <div>TXT Host: <span className="text-amber-300 break-all">{d.verification_host}</span></div>
                      <div>TXT Value: <span className="text-emerald-300 break-all">{d.verification_value}</span></div>
                    </div>
                  )}
                </div>
              ))}
              {domains.length === 0 && (
                <div className="bg-[#111114] border border-slate-800 rounded-2xl p-10 text-center text-base text-slate-400">
                  No domains registered yet. Add your primary or subsidiary domains above.
                </div>
              )}
            </section>
          </div>
        )}

        {/* AUDIT TAB */}
        {activeTab === 'audit' && (
          <div className="space-y-6">
            <section className="bg-[#111114] border border-slate-800 rounded-2xl overflow-hidden">
              <div className="p-6 border-b border-slate-800">
                <h2 className="text-xl font-bold text-white">Active Sessions ({activeSessions.length})</h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-900 border-b border-slate-800 text-xs uppercase text-slate-400">
                      <th className="py-3 px-4">Account</th>
                      <th className="py-3 px-4">Role</th>
                      <th className="py-3 px-4">Expires</th>
                      <th className="py-3 px-4">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800 text-base">
                    {activeSessions.map((s) => (
                      <tr key={s.id}>
                        <td className="py-3.5 px-4 font-semibold text-white">{s.email}</td>
                        <td className="py-3.5 px-4 text-slate-300">{s.role}</td>
                        <td className="py-3.5 px-4 text-sm text-slate-400">
                          {new Date(s.expires_at).toLocaleString()}
                        </td>
                        <td className="py-3.5 px-4">
                          <button
                            type="button"
                            onClick={() => handleRevokeSession(s.id)}
                            className="min-h-[38px] px-3 rounded-lg bg-red-950/60 border border-red-500/40 text-red-200 text-sm font-semibold cursor-pointer"
                          >
                            Revoke
                          </button>
                        </td>
                      </tr>
                    ))}
                    {activeSessions.length === 0 && (
                      <tr>
                        <td colSpan={4} className="py-8 text-center text-slate-400">
                          No active sessions returned.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="bg-[#111114] border border-slate-800 rounded-2xl overflow-hidden">
              <div className="p-6 border-b border-slate-800">
                <h2 className="text-xl font-bold text-white">Recent Login &amp; Security Audit Logs</h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-900 border-b border-slate-800 text-xs uppercase text-slate-400">
                      <th className="py-3 px-4">Time</th>
                      <th className="py-3 px-4">Action</th>
                      <th className="py-3 px-4">Account</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800 text-sm">
                    {logs.map((l) => (
                      <tr key={l.id}>
                        <td className="py-3 px-4 text-slate-400 whitespace-nowrap">
                          {new Date(l.created_at).toLocaleString()}
                        </td>
                        <td className="py-3 px-4 font-mono text-amber-300">{l.action}</td>
                        <td className="py-3 px-4 text-white">{l.email || '—'}</td>
                        <td className="py-3 px-4 font-bold">{l.status}</td>
                        <td className="py-3 px-4 text-slate-300">{l.details}</td>
                      </tr>
                    ))}
                    {logs.length === 0 && (
                      <tr>
                        <td colSpan={5} className="py-8 text-center text-slate-400">
                          No audit log events recorded yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
