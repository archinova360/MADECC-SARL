import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Mail,
  ShieldCheck,
  UserPlus,
  Search,
  RefreshCw,
  Edit3,
  PauseCircle,
  PlayCircle,
  LogOut,
  Send,
  Trash2,
  Lock,
  CheckCircle2,
  AlertCircle,
  Clock,
  X,
  Save,
  Users,
  ShieldAlert,
} from 'lucide-react';
import { getAuthToken } from '../lib/firebase.ts';
import { getCsrfHeaders } from '../lib/csrf.ts';

type AssignableStaffRole = 'staff' | 'social_media_reviewer';
type AssignableAdminSubRole =
  | 'CONTENT_ADMIN'
  | 'BUSINESS_ADMIN'
  | 'LEGAL_REVIEWER'
  | 'STANDARD';
type StatusFilter = 'all' | 'active' | 'suspended' | 'expired';

interface AuthorizedStaffEmailItem {
  id: number;
  email: string;
  fullName: string;
  department: string;
  jobTitle: string;
  role: AssignableStaffRole;
  adminRole: AssignableAdminSubRole;
  notes: string;
  isActive: boolean;
  isExpired: boolean;
  status: 'active' | 'suspended' | 'expired';
  expiresAt: string | null;
  assignedBy: string;
  lastLoginAt: string | null;
  revokedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

interface PrimaryAdminInfo {
  email: string;
  fullName: string;
  role: string;
  adminRole: string;
  locked: boolean;
}

interface AuthorizedEmailsStats {
  total: number;
  active: number;
  suspended: number;
  expired: number;
}

interface AdminAuthorizedStaffEmailsProps {
  currentUser?: { email?: string; role?: string; name?: string } | null;
  showToast?: (message: string, type?: 'success' | 'error' | 'info') => void;
  compactHeader?: boolean;
}

const ROLE_OPTIONS: { value: AssignableStaffRole; label: string; description: string }[] = [
  {
    value: 'staff',
    label: 'Staff Member',
    description: 'General internal operations, CMS, & team workflows',
  },
  {
    value: 'social_media_reviewer',
    label: 'Social Media Reviewer',
    description: 'Scoped to SEO & Social Media Publisher studio',
  },
];

const SUB_ROLE_OPTIONS: { value: AssignableAdminSubRole; label: string }[] = [
  { value: 'CONTENT_ADMIN', label: 'Content & CMS Admin' },
  { value: 'BUSINESS_ADMIN', label: 'Business & Operations Admin' },
  { value: 'LEGAL_REVIEWER', label: 'Legal & Compliance Reviewer' },
  { value: 'STANDARD', label: 'Standard Staff' },
];

async function safeParseJson(response: Response): Promise<any> {
  const rawText = await response.text();
  if (!rawText) return null;
  try {
    return JSON.parse(rawText);
  } catch {
    return null;
  }
}

function formatDateTime(iso: string | null): string {
  if (!iso) return 'Never';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function toDateInputValue(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function getSubRoleLabel(value: AssignableAdminSubRole): string {
  return SUB_ROLE_OPTIONS.find((o) => o.value === value)?.label || value;
}

export const AdminAuthorizedStaffEmails: React.FC<AdminAuthorizedStaffEmailsProps> = ({
  currentUser,
  showToast,
  compactHeader = false,
}) => {
  const isPrimaryAdmin = Boolean(currentUser) && currentUser?.role === 'admin';
  const ownerEmail = (currentUser?.email || '').toLowerCase().trim();

  const [primaryAdmin, setPrimaryAdmin] = useState<PrimaryAdminInfo>({
    email: ownerEmail,
    fullName: 'MADECC Primary Administrator',
    role: 'admin',
    adminRole: 'SUPER_ADMIN',
    locked: true,
  });
  const [items, setItems] = useState<AuthorizedStaffEmailItem[]>([]);
  const [stats, setStats] = useState<AuthorizedEmailsStats>({
    total: 0,
    active: 0,
    suspended: 0,
    expired: 0,
  });
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(
    null
  );

  // Create form state
  const [formOpen, setFormOpen] = useState(true);
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [role, setRole] = useState<AssignableStaffRole>('staff');
  const [adminRole, setAdminRole] = useState<AssignableAdminSubRole>('CONTENT_ADMIN');
  const [department, setDepartment] = useState('');
  const [jobTitle, setJobTitle] = useState('');
  const [expiresAt, setExpiresAt] = useState('');
  const [notes, setNotes] = useState('');
  const [sendInvite, setSendInvite] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  // Filter & search state
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');

  // Inline edit state
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editFullName, setEditFullName] = useState('');
  const [editRole, setEditRole] = useState<AssignableStaffRole>('staff');
  const [editAdminRole, setEditAdminRole] = useState<AssignableAdminSubRole>('CONTENT_ADMIN');
  const [editDepartment, setEditDepartment] = useState('');
  const [editJobTitle, setEditJobTitle] = useState('');
  const [editExpiresAt, setEditExpiresAt] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  // Inline delete confirmation & per-row action busy state
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [busyRowId, setBusyRowId] = useState<number | null>(null);

  const notify = useCallback(
    (text: string, type: 'success' | 'error' | 'info' = 'info') => {
      setBanner({ type, text });
      if (showToast) {
        showToast(text, type);
      }
    },
    [showToast]
  );

  const buildHeaders = useCallback(async (includeCsrf: boolean): Promise<Record<string, string>> => {
    const token = await getAuthToken();
    const csrf = includeCsrf ? await getCsrfHeaders() : {};
    return {
      Accept: 'application/json',
      ...(includeCsrf ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...csrf,
    };
  }, []);

  const loadAuthorizedEmails = useCallback(
    async (silent = false) => {
      if (!isPrimaryAdmin) {
        setLoading(false);
        return;
      }
      if (!silent) setLoading(true);
      try {
        const headers = await buildHeaders(false);
        const res = await fetch('/api/admin/authorized-emails', {
          method: 'GET',
          credentials: 'include',
          headers,
        });
        const data = await safeParseJson(res);
        if (!res.ok || !data?.success) {
          throw new Error(data?.error || `Failed to load staff login list (HTTP ${res.status}).`);
        }
        if (data.primaryAdmin) setPrimaryAdmin(data.primaryAdmin);
        setItems(Array.isArray(data.items) ? data.items : []);
        setStats(
          data.stats || {
            total: 0,
            active: 0,
            suspended: 0,
            expired: 0,
          }
        );
      } catch (err: any) {
        notify(err?.message || 'Unable to load assigned staff emails.', 'error');
      } finally {
        setLoading(false);
      }
    },
    [buildHeaders, isPrimaryAdmin, notify]
  );

  useEffect(() => {
    void loadAuthorizedEmails();
  }, [loadAuthorizedEmails]);

  const handleAssignEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedEmail = email.trim().toLowerCase();
    const trimmedName = fullName.trim();
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      notify('Please enter a valid Google email address for the staff member.', 'error');
      return;
    }
    if (primaryAdmin.email && trimmedEmail === primaryAdmin.email.toLowerCase()) {
      notify('This account is already the permanent Primary Administrator.', 'error');
      return;
    }
    if (trimmedName.length < 2) {
      notify('Please enter the staff member’s full name (at least 2 characters).', 'error');
      return;
    }

    setSubmitting(true);
    setBanner(null);
    try {
      const headers = await buildHeaders(true);
      const res = await fetch('/api/admin/authorized-emails', {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify({
          email: trimmedEmail,
          fullName: trimmedName,
          role,
          adminRole,
          department: department.trim(),
          jobTitle: jobTitle.trim(),
          expiresAt: expiresAt ? new Date(expiresAt).toISOString() : null,
          notes: notes.trim(),
          sendInvite,
        }),
      });
      const data = await safeParseJson(res);
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || `Could not assign email (HTTP ${res.status}).`);
      }

      setEmail('');
      setFullName('');
      setDepartment('');
      setJobTitle('');
      setExpiresAt('');
      setNotes('');
      setRole('staff');
      setAdminRole('CONTENT_ADMIN');

      const inviteMsg = data.inviteNote ? ` ${data.inviteNote}` : '';
      notify(`Authorized Google login for ${trimmedEmail}.${inviteMsg}`, 'success');
      await loadAuthorizedEmails(true);
    } catch (err: any) {
      notify(err?.message || 'Failed to assign staff login email.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const startEdit = (item: AuthorizedStaffEmailItem) => {
    setEditingId(item.id);
    setEditFullName(item.fullName);
    setEditRole(item.role);
    setEditAdminRole(item.adminRole);
    setEditDepartment(item.department);
    setEditJobTitle(item.jobTitle);
    setEditExpiresAt(toDateInputValue(item.expiresAt));
    setEditNotes(item.notes);
    setConfirmDeleteId(null);
  };

  const cancelEdit = () => {
    setEditingId(null);
  };

  const handleSaveEdit = async (id: number) => {
    if (editFullName.trim().length < 2) {
      notify('Staff full name must be at least 2 characters.', 'error');
      return;
    }
    setSavingEdit(true);
    try {
      const headers = await buildHeaders(true);
      const res = await fetch(`/api/admin/authorized-emails/${id}`, {
        method: 'PATCH',
        credentials: 'include',
        headers,
        body: JSON.stringify({
          fullName: editFullName.trim(),
          role: editRole,
          adminRole: editAdminRole,
          department: editDepartment.trim(),
          jobTitle: editJobTitle.trim(),
          expiresAt: editExpiresAt ? new Date(editExpiresAt).toISOString() : null,
          notes: editNotes.trim(),
        }),
      });
      const data = await safeParseJson(res);
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Failed to save changes.');
      }
      setEditingId(null);
      notify(
        data.sessionsRevoked
          ? `Updated ${data.item?.email}. Active sessions were revoked because access is expired.`
          : `Updated staff access for ${data.item?.email}.`,
        'success'
      );
      await loadAuthorizedEmails(true);
    } catch (err: any) {
      notify(err?.message || 'Could not update staff email.', 'error');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleToggleActive = async (item: AuthorizedStaffEmailItem) => {
    setBusyRowId(item.id);
    setConfirmDeleteId(null);
    try {
      const nextActive = !item.isActive;
      const headers = await buildHeaders(true);
      const res = await fetch(`/api/admin/authorized-emails/${item.id}`, {
        method: 'PATCH',
        credentials: 'include',
        headers,
        body: JSON.stringify({ isActive: nextActive }),
      });
      const data = await safeParseJson(res);
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Failed to update staff status.');
      }
      notify(
        nextActive
          ? `Reactivated Google login for ${item.email}.`
          : `Suspended ${item.email} and immediately revoked all active sessions.`,
        nextActive ? 'success' : 'info'
      );
      await loadAuthorizedEmails(true);
    } catch (err: any) {
      notify(err?.message || 'Failed to toggle access status.', 'error');
    } finally {
      setBusyRowId(null);
    }
  };

  const handleForceLogout = async (item: AuthorizedStaffEmailItem) => {
    setBusyRowId(item.id);
    try {
      const headers = await buildHeaders(true);
      const res = await fetch(`/api/admin/authorized-emails/${item.id}/revoke-sessions`, {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify({}),
      });
      const data = await safeParseJson(res);
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Failed to force logout.');
      }
      notify(data.message || `Revoked active sessions for ${item.email}.`, 'info');
    } catch (err: any) {
      notify(err?.message || 'Could not revoke sessions.', 'error');
    } finally {
      setBusyRowId(null);
    }
  };

  const handleSendInvite = async (item: AuthorizedStaffEmailItem) => {
    setBusyRowId(item.id);
    try {
      const headers = await buildHeaders(true);
      const res = await fetch(`/api/admin/authorized-emails/${item.id}/send-invite`, {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify({}),
      });
      const data = await safeParseJson(res);
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Failed to send sign-in invite.');
      }
      notify(
        data.message || `Invite sent to ${item.email}.`,
        data.inviteSent ? 'success' : 'info'
      );
    } catch (err: any) {
      notify(err?.message || 'Could not send invite email.', 'error');
    } finally {
      setBusyRowId(null);
    }
  };

  const handleDeleteEmail = async (item: AuthorizedStaffEmailItem) => {
    setBusyRowId(item.id);
    try {
      const headers = await buildHeaders(true);
      const res = await fetch(`/api/admin/authorized-emails/${item.id}`, {
        method: 'DELETE',
        credentials: 'include',
        headers,
      });
      const data = await safeParseJson(res);
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Failed to remove assigned email.');
      }
      setConfirmDeleteId(null);
      if (editingId === item.id) setEditingId(null);
      notify(
        `Removed ${item.email} from authorized staff logins and terminated all active sessions.`,
        'success'
      );
      await loadAuthorizedEmails(true);
    } catch (err: any) {
      notify(err?.message || 'Could not delete staff login email.', 'error');
    } finally {
      setBusyRowId(null);
    }
  };

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (!q) return true;
      return (
        item.email.toLowerCase().includes(q) ||
        item.fullName.toLowerCase().includes(q) ||
        item.department.toLowerCase().includes(q) ||
        item.jobTitle.toLowerCase().includes(q) ||
        item.role.toLowerCase().includes(q) ||
        item.adminRole.toLowerCase().includes(q)
      );
    });
  }, [items, searchQuery, statusFilter]);

  if (!isPrimaryAdmin) {
    return (
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-8 text-center space-y-3">
        <div className="w-12 h-12 rounded-full bg-amber-500/10 text-amber-400 flex items-center justify-center mx-auto">
          <Lock className="w-6 h-6" />
        </div>
        <h3 className="text-lg font-bold text-white">Primary Administrator Only</h3>
        <p className="text-xs text-slate-400 max-w-md mx-auto leading-relaxed">
          Only the verified Primary Administrator may assign, suspend, or revoke staff Google login
          emails.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6" id="admin-authorized-staff-emails">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 border-b border-slate-800 pb-4">
        <div className="space-y-1">
          <span className="text-amber-500 text-xs font-mono font-bold uppercase tracking-wider flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5" /> Google OAuth Access Control
          </span>
          <h2
            className={`${
              compactHeader ? 'text-xl' : 'text-2xl lg:text-3xl'
            } font-extrabold text-white tracking-tight`}
          >
            Staff Google Login Emails
          </h2>
          <p className="text-xs text-slate-400 max-w-2xl leading-relaxed">
            Assign exact Google email addresses for your staff. Only the primary administrator and
            active emails listed below can sign in via verified Google OAuth. Suspending or deleting
            an email logs the user out immediately.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void loadAuthorizedEmails()}
            disabled={loading}
            className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-bold flex items-center gap-2 transition-colors disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={() => setFormOpen((prev) => !prev)}
            className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-extrabold flex items-center gap-2 transition-colors cursor-pointer"
          >
            <UserPlus className="w-3.5 h-3.5" />
            <span>{formOpen ? 'Hide Assign Form' : 'Assign Staff Email'}</span>
          </button>
        </div>
      </div>

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-slate-900 border border-amber-500/30 rounded-2xl p-4 space-y-1.5">
          <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-amber-400">
            <span>Primary Owner</span>
            <Lock className="w-3.5 h-3.5" />
          </div>
          <p className="text-sm font-mono font-bold text-white truncate" title={primaryAdmin.email}>
            {primaryAdmin.email}
          </p>
          <p className="text-[11px] text-slate-400">Permanent SUPER_ADMIN • Locked</p>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-1.5">
          <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-slate-400">
            <span>Assigned Staff</span>
            <Users className="w-3.5 h-3.5 text-sky-400" />
          </div>
          <p className="text-2xl font-extrabold text-white">{stats.total}</p>
          <p className="text-[11px] text-slate-400">Total staff email assignments</p>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-1.5">
          <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-slate-400">
            <span>Active Logins</span>
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
          </div>
          <p className="text-2xl font-extrabold text-emerald-400">{stats.active}</p>
          <p className="text-[11px] text-slate-400">Permitted to sign in with Google</p>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-1.5">
          <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-slate-400">
            <span>Suspended / Expired</span>
            <ShieldAlert className="w-3.5 h-3.5 text-rose-400" />
          </div>
          <p className="text-2xl font-extrabold text-rose-400">
            {stats.suspended + stats.expired}
          </p>
          <p className="text-[11px] text-slate-400">
            {stats.suspended} suspended &bull; {stats.expired} expired
          </p>
        </div>
      </div>

      {/* Inline Feedback Banner */}
      {banner && (
        <div
          className={`p-3.5 rounded-xl border text-xs flex items-start justify-between gap-3 ${
            banner.type === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
              : banner.type === 'error'
                ? 'bg-rose-500/10 border-rose-500/30 text-rose-200'
                : 'bg-sky-500/10 border-sky-500/30 text-sky-200'
          }`}
        >
          <div className="flex items-start gap-2.5">
            {banner.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            ) : banner.type === 'error' ? (
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            ) : (
              <Mail className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
            )}
            <p className="leading-relaxed">{banner.text}</p>
          </div>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="text-slate-400 hover:text-white cursor-pointer"
            aria-label="Dismiss notification"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Assign Staff Google Email Form */}
      {formOpen && (
        <form
          onSubmit={handleAssignEmail}
          className="bg-slate-900 border border-slate-800 rounded-2xl p-5 lg:p-6 space-y-5"
        >
          <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-3">
            <div className="flex items-center gap-2">
              <UserPlus className="w-4 h-4 text-amber-500" />
              <h3 className="text-sm font-extrabold text-white">Assign Staff Google Email</h3>
            </div>
            <span className="text-[11px] text-slate-400">
              Staff cannot be granted Primary Owner (SUPER_ADMIN) role
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            <div className="space-y-1.5">
              <label
                htmlFor="staff-google-email"
                className="text-[11px] font-bold uppercase tracking-wider text-slate-300"
              >
                Staff Google Email *
              </label>
              <input
                id="staff-google-email"
                type="email"
                required
                placeholder="engineer.name@gmail.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 focus:border-amber-500 focus:outline-none text-xs text-white placeholder:text-slate-500 font-mono"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="staff-full-name"
                className="text-[11px] font-bold uppercase tracking-wider text-slate-300"
              >
                Full Name *
              </label>
              <input
                id="staff-full-name"
                type="text"
                required
                minLength={2}
                maxLength={120}
                placeholder="e.g. Jean-Paul Nkeng"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 focus:border-amber-500 focus:outline-none text-xs text-white placeholder:text-slate-500"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="staff-portal-role"
                className="text-[11px] font-bold uppercase tracking-wider text-slate-300"
              >
                Portal Role
              </label>
              <select
                id="staff-portal-role"
                value={role}
                onChange={(e) => setRole(e.target.value as AssignableStaffRole)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 focus:border-amber-500 focus:outline-none text-xs text-white"
              >
                {ROLE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="staff-access-scope"
                className="text-[11px] font-bold uppercase tracking-wider text-slate-300"
              >
                Access Scope
              </label>
              <select
                id="staff-access-scope"
                value={adminRole}
                onChange={(e) => setAdminRole(e.target.value as AssignableAdminSubRole)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 focus:border-amber-500 focus:outline-none text-xs text-white"
              >
                {SUB_ROLE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="staff-department"
                className="text-[11px] font-bold uppercase tracking-wider text-slate-300"
              >
                Department
              </label>
              <input
                id="staff-department"
                type="text"
                maxLength={100}
                placeholder="e.g. Structural Engineering"
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 focus:border-amber-500 focus:outline-none text-xs text-white placeholder:text-slate-500"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="staff-job-title"
                className="text-[11px] font-bold uppercase tracking-wider text-slate-300"
              >
                Job Title
              </label>
              <input
                id="staff-job-title"
                type="text"
                maxLength={100}
                placeholder="e.g. Site Project Manager"
                value={jobTitle}
                onChange={(e) => setJobTitle(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 focus:border-amber-500 focus:outline-none text-xs text-white placeholder:text-slate-500"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="staff-expiry"
                className="text-[11px] font-bold uppercase tracking-wider text-slate-300"
              >
                Optional Expiration Date
              </label>
              <input
                id="staff-expiry"
                type="datetime-local"
                value={expiresAt}
                onChange={(e) => setExpiresAt(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 focus:border-amber-500 focus:outline-none text-xs text-white"
              />
            </div>

            <div className="space-y-1.5 md:col-span-2">
              <label
                htmlFor="staff-notes"
                className="text-[11px] font-bold uppercase tracking-wider text-slate-300"
              >
                Internal Admin Notes
              </label>
              <input
                id="staff-notes"
                type="text"
                maxLength={500}
                placeholder="Optional note about assignment purpose or contract scope"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 focus:border-amber-500 focus:outline-none text-xs text-white placeholder:text-slate-500"
              />
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pt-2 border-t border-slate-800">
            <label className="flex items-center gap-2.5 text-xs text-slate-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={sendInvite}
                onChange={(e) => setSendInvite(e.target.checked)}
                className="w-4 h-4 rounded border-slate-600 bg-slate-950 accent-amber-500"
              />
              <span>Email Google sign-in instructions to this staff member (SMTP)</span>
            </label>

            <button
              type="submit"
              disabled={submitting}
              id="assign-staff-email-submit-btn"
              className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-xs flex items-center justify-center gap-2 transition-colors disabled:opacity-50 cursor-pointer"
            >
              {submitting ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <UserPlus className="w-3.5 h-3.5" />
              )}
              <span>{submitting ? 'Assigning...' : 'Authorize Google Email'}</span>
            </button>
          </div>
        </form>
      )}

      {/* Filter Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by email, name, department, or role..."
            className="w-full pl-10 pr-4 py-2 rounded-xl bg-slate-900 border border-slate-800 focus:border-amber-500 focus:outline-none text-xs text-white placeholder:text-slate-500"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5 bg-slate-900 p-1 rounded-xl border border-slate-800">
          {(['all', 'active', 'suspended', 'expired'] as StatusFilter[]).map((tab) => {
            const count =
              tab === 'all'
                ? stats.total
                : tab === 'active'
                  ? stats.active
                  : tab === 'suspended'
                    ? stats.suspended
                    : stats.expired;
            return (
              <button
                key={tab}
                type="button"
                onClick={() => setStatusFilter(tab)}
                className={`px-3 py-1.5 rounded-lg text-[11px] font-bold capitalize transition-colors cursor-pointer ${
                  statusFilter === tab
                    ? 'bg-amber-500 text-slate-950'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {tab} ({count})
              </button>
            );
          })}
        </div>
      </div>

      {/* Authorized Email Directory */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden divide-y divide-slate-800">
        {/* Permanent Primary Administrator Row */}
        <div className="p-4 lg:p-5 bg-amber-500/5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono font-bold text-sm text-white break-all">
                {primaryAdmin.email}
              </span>
              <span className="px-2 py-0.5 rounded-md bg-amber-500/20 text-amber-300 border border-amber-500/40 text-[10px] font-extrabold uppercase tracking-wider flex items-center gap-1">
                <Lock className="w-3 h-3" /> Primary Owner &bull; Locked
              </span>
              <span className="px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[10px] font-bold uppercase">
                Active
              </span>
            </div>
            <p className="text-xs text-slate-300">
              {primaryAdmin.fullName} &bull; Role:{' '}
              <span className="font-semibold text-amber-400">Administrator (SUPER_ADMIN)</span>
            </p>
            <p className="text-[11px] text-slate-400">
              Permanent owner account. Cannot be suspended, modified, or removed.
            </p>
          </div>
          <div className="text-[11px] text-amber-400/90 font-semibold flex items-center gap-1.5 shrink-0">
            <ShieldCheck className="w-4 h-4" />
            <span>Full Authority</span>
          </div>
        </div>

        {/* Loading State */}
        {loading && (
          <div className="p-8 text-center text-xs text-slate-400 flex items-center justify-center gap-2">
            <RefreshCw className="w-4 h-4 animate-spin text-amber-500" />
            <span>Loading assigned staff emails...</span>
          </div>
        )}

        {/* Empty State */}
        {!loading && filteredItems.length === 0 && (
          <div className="p-10 text-center space-y-2">
            <Mail className="w-8 h-8 text-slate-600 mx-auto" />
            <p className="text-sm font-bold text-slate-200">
              {items.length === 0
                ? 'No staff login emails assigned yet'
                : 'No staff emails match your search or filter'}
            </p>
            <p className="text-xs text-slate-400 max-w-md mx-auto">
              {items.length === 0
                ? 'Only the primary administrator can currently sign in. Use the form above to authorize a staff member’s Google account.'
                : 'Try clearing your search query or selecting a different status filter.'}
            </p>
          </div>
        )}

        {/* Staff Email Rows */}
        {!loading &&
          filteredItems.map((item) => {
            const isEditing = editingId === item.id;
            const isConfirmingDelete = confirmDeleteId === item.id;
            const isBusy = busyRowId === item.id;

            return (
              <div key={item.id} className="p-4 lg:p-5 space-y-4 hover:bg-slate-800/30 transition-colors">
                <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-bold text-sm text-white break-all">
                        {item.email}
                      </span>

                      {item.status === 'active' && (
                        <span className="px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[10px] font-extrabold uppercase tracking-wider">
                          Active
                        </span>
                      )}
                      {item.status === 'suspended' && (
                        <span className="px-2 py-0.5 rounded-md bg-rose-500/15 text-rose-300 border border-rose-500/30 text-[10px] font-extrabold uppercase tracking-wider">
                          Suspended
                        </span>
                      )}
                      {item.status === 'expired' && (
                        <span className="px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-300 border border-amber-500/30 text-[10px] font-extrabold uppercase tracking-wider">
                          Expired
                        </span>
                      )}

                      <span className="px-2 py-0.5 rounded-md bg-sky-500/15 text-sky-300 border border-sky-500/30 text-[10px] font-bold uppercase">
                        {item.role === 'social_media_reviewer' ? 'Social Media Reviewer' : 'Staff'}
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-slate-800 text-slate-300 border border-slate-700 text-[10px] font-semibold">
                        {getSubRoleLabel(item.adminRole)}
                      </span>
                    </div>

                    <p className="text-xs text-slate-200 font-semibold">
                      {item.fullName}
                      {item.jobTitle ? (
                        <span className="text-slate-400 font-normal"> &bull; {item.jobTitle}</span>
                      ) : null}
                      {item.department ? (
                        <span className="text-slate-400 font-normal"> ({item.department})</span>
                      ) : null}
                    </p>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-400">
                      <span className="flex items-center gap-1">
                        <Clock className="w-3 h-3 text-slate-500" />
                        Last login: <strong className="text-slate-300">{formatDateTime(item.lastLoginAt)}</strong>
                      </span>
                      <span>
                        Assigned: <strong className="text-slate-300">{formatDateTime(item.createdAt)}</strong>
                      </span>
                      {item.expiresAt && (
                        <span className={item.isExpired ? 'text-amber-400 font-semibold' : ''}>
                          Expires: <strong>{formatDateTime(item.expiresAt)}</strong>
                        </span>
                      )}
                    </div>

                    {item.notes && (
                      <p className="text-[11px] text-slate-400 italic">Note: {item.notes}</p>
                    )}
                  </div>

                  {/* Row Actions */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => (isEditing ? cancelEdit() : startEdit(item))}
                      className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-[11px] font-bold flex items-center gap-1.5 transition-colors disabled:opacity-50 cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>{isEditing ? 'Close' : 'Edit'}</span>
                    </button>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleToggleActive(item)}
                      title={
                        item.isActive
                          ? 'Suspend Google login and revoke active sessions immediately'
                          : 'Reactivate Google login access'
                      }
                      className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-bold flex items-center gap-1.5 transition-colors disabled:opacity-50 cursor-pointer ${
                        item.isActive
                          ? 'bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border-amber-500/30'
                          : 'bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
                      }`}
                    >
                      {item.isActive ? (
                        <>
                          <PauseCircle className="w-3.5 h-3.5" />
                          <span>Suspend</span>
                        </>
                      ) : (
                        <>
                          <PlayCircle className="w-3.5 h-3.5" />
                          <span>Reactivate</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleForceLogout(item)}
                      title="Immediately terminate active portal sessions for this email"
                      className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-[11px] font-bold flex items-center gap-1.5 transition-colors disabled:opacity-50 cursor-pointer"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>Force Logout</span>
                    </button>

                    {item.isActive && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleSendInvite(item)}
                        title="Send Google sign-in instructions via SMTP"
                        className="px-2.5 py-1.5 rounded-lg bg-sky-500/10 hover:bg-sky-500/20 text-sky-300 border border-sky-500/30 text-[11px] font-bold flex items-center gap-1.5 transition-colors disabled:opacity-50 cursor-pointer"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>Send Invite</span>
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => setConfirmDeleteId(isConfirmingDelete ? null : item.id)}
                      className="px-2.5 py-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border border-rose-500/30 text-[11px] font-bold flex items-center gap-1.5 transition-colors disabled:opacity-50 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Revoke</span>
                    </button>
                  </div>
                </div>

                {/* Inline Revoke & Delete Confirmation */}
                {isConfirmingDelete && (
                  <div className="p-3.5 rounded-xl bg-rose-950/50 border border-rose-500/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <p className="text-xs text-rose-200">
                      Permanently revoke &amp; delete{' '}
                      <span className="font-mono font-bold text-white">{item.email}</span>? All
                      active sessions for this user will be terminated immediately.
                    </p>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleDeleteEmail(item)}
                        className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-extrabold cursor-pointer disabled:opacity-50"
                      >
                        {isBusy ? 'Revoking...' : 'Confirm Revoke & Delete'}
                      </button>
                    </div>
                  </div>
                )}

                {/* Inline Edit Panel */}
                {isEditing && (
                  <div className="p-4 rounded-xl bg-slate-950 border border-slate-700 space-y-4">
                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                      <div className="space-y-1">
                        <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                          Full Name *
                        </label>
                        <input
                          type="text"
                          value={editFullName}
                          onChange={(e) => setEditFullName(e.target.value)}
                          className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white focus:border-amber-500 focus:outline-none"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                          Portal Role
                        </label>
                        <select
                          value={editRole}
                          onChange={(e) => setEditRole(e.target.value as AssignableStaffRole)}
                          className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white focus:border-amber-500 focus:outline-none"
                        >
                          {ROLE_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="space-y-1">
                        <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                          Access Scope
                        </label>
                        <select
                          value={editAdminRole}
                          onChange={(e) =>
                            setEditAdminRole(e.target.value as AssignableAdminSubRole)
                          }
                          className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white focus:border-amber-500 focus:outline-none"
                        >
                          {SUB_ROLE_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="space-y-1">
                        <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                          Department
                        </label>
                        <input
                          type="text"
                          value={editDepartment}
                          onChange={(e) => setEditDepartment(e.target.value)}
                          className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white focus:border-amber-500 focus:outline-none"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                          Job Title
                        </label>
                        <input
                          type="text"
                          value={editJobTitle}
                          onChange={(e) => setEditJobTitle(e.target.value)}
                          className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white focus:border-amber-500 focus:outline-none"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                          Expiration Date (clear for none)
                        </label>
                        <input
                          type="datetime-local"
                          value={editExpiresAt}
                          onChange={(e) => setEditExpiresAt(e.target.value)}
                          className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white focus:border-amber-500 focus:outline-none"
                        />
                      </div>

                      <div className="space-y-1 md:col-span-2 xl:col-span-3">
                        <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                          Internal Admin Notes
                        </label>
                        <input
                          type="text"
                          value={editNotes}
                          onChange={(e) => setEditNotes(e.target.value)}
                          className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white focus:border-amber-500 focus:outline-none"
                        />
                      </div>
                    </div>

                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={cancelEdit}
                        className="px-3.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={savingEdit}
                        onClick={() => void handleSaveEdit(item.id)}
                        className="px-4 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-extrabold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <Save className="w-3.5 h-3.5" />
                        <span>{savingEdit ? 'Saving...' : 'Save Changes'}</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
      </div>
    </div>
  );
};

export default AdminAuthorizedStaffEmails;
