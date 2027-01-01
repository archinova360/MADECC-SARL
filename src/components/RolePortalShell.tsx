import React, { useEffect, useState, useMemo } from 'react';
import {
  Home,
  ArrowLeft,
  LogOut,
  Search,
  RefreshCw,
  AlertCircle,
  Loader2,
  LayoutGrid,
  CheckCircle2,
  ClipboardCheck,
  ListTodo,
  Database,
  Megaphone,
  Plus,
  Trash2,
  ExternalLink,
  Server,
  ShieldCheck,
  Clock,
  CheckSquare,
  Square,
  AlertTriangle,
} from 'lucide-react';
import { extractApiError, formatErrorText } from '../lib/formatApiError.ts';
import type { DutyCadence, DutyPostDefinition } from '../shared/dutyPosts.ts';

interface RolePortalShellProps {
  portalSlug: string;
  onNavigate: (tab: string) => void;
  onSignOut: () => void;
}

interface PortalMetric {
  label: string;
  value: string | number;
  hint?: string;
}

interface PortalRecord {
  title: string;
  subtitle: string;
  status: string;
  date?: string;
}

interface DutyItem {
  id: number;
  portal_slug: string;
  title: string;
  description: string;
  duty_type: string;
  priority: 'LOW' | 'NORMAL' | 'HIGH' | 'URGENT';
  status: 'OPEN' | 'IN_PROGRESS' | 'BLOCKED' | 'DONE';
  assigned_to_email?: string | null;
  assigned_to_name?: string | null;
  due_date?: string | null;
  reference_code?: string | null;
  resolution_note?: string;
  created_by_email: string;
  created_by_name: string;
  created_at: string;
  updated_at: string;
}

interface DutyChecklog {
  id: number;
  cadence: DutyCadence;
  period_key: string;
  duty_index: number;
  duty_label: string;
  completed_by_name: string;
  completed_at: string;
}

interface AnnouncementItem {
  id: number;
  title: string;
  content: string;
  department: string;
  author: string;
  priority: string;
  created_at: string;
}

type WorkspaceTab = 'duties' | 'queue' | 'records' | 'announcements';

const STATUS_STYLES: Record<string, string> = {
  OPEN: 'bg-sky-500/15 border-sky-500/40 text-sky-200',
  IN_PROGRESS: 'bg-amber-500/15 border-amber-500/40 text-amber-200',
  BLOCKED: 'bg-red-500/20 border-red-500/50 text-red-200',
  DONE: 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200',
};

const PRIORITY_STYLES: Record<string, string> = {
  URGENT: 'bg-red-600/25 text-red-200 border-red-500/50',
  HIGH: 'bg-amber-500/20 text-amber-200 border-amber-500/40',
  NORMAL: 'bg-slate-800 text-slate-200 border-slate-700',
  LOW: 'bg-slate-900 text-slate-400 border-slate-700',
};

function navigateToRoute(rawRoute: string, onNavigate: (tab: string) => void) {
  const cleanRoute = rawRoute.startsWith('/') ? rawRoute : `/${rawRoute}`;
  window.history.pushState({}, '', cleanRoute);
  const pathOnly = cleanRoute.split('?')[0].replace(/^\/+|\/+$/g, '') || 'home';
  onNavigate(pathOnly);
}

export default function RolePortalShell({
  portalSlug,
  onNavigate,
  onSignOut,
}: RolePortalShellProps) {
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('duties');
  const [errorStatus, setErrorStatus] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const [data, setData] = useState<{
    portal: { slug: string; label: string; description: string; path: string };
    dutyPost: DutyPostDefinition;
    periods: { dailyKey: string; weeklyKey: string; monthlyKey: string };
    user: { id: number; name: string; email: string; isSuperAdmin?: boolean; roles: { slug: string; name: string; portalSlug: string }[] };
    canManagePortal: boolean;
    canAccessAdminStudio: boolean;
    metrics: PortalMetric[];
    records: PortalRecord[];
    dutyItems: DutyItem[];
    dutyChecklogs: DutyChecklog[];
    announcements: AnnouncementItem[];
    staffOptions: { id: number; name: string; email: string }[];
    systemHealth: Record<string, any> | null;
    databaseConnected: boolean;
  } | null>(null);

  const [availablePortals, setAvailablePortals] = useState<{ slug: string; label: string; path: string }[]>([]);
  const [liveVersion, setLiveVersion] = useState<{ buildId?: string; commit?: string; runtime?: string } | null>(null);

  // Filters & UI state
  const [searchTerm, setSearchTerm] = useState('');
  const [taskSearch, setTaskSearch] = useState('');
  const [taskStatusFilter, setTaskStatusFilter] = useState<string>('ALL');
  const [showPortalSwitch, setShowPortalSwitch] = useState(false);
  const [cadenceView, setCadenceView] = useState<DutyCadence>('DAILY');
  const [editingNoteId, setEditingNoteId] = useState<number | null>(null);
  const [noteDraft, setNoteDraft] = useState('');

  // New duty item form
  const [newItem, setNewItem] = useState({
    title: '',
    description: '',
    dutyType: 'TASK',
    priority: 'NORMAL',
    dueDate: '',
    referenceCode: '',
    assignedToEmail: '',
  });

  // New announcement form
  const [newAnn, setNewAnn] = useState({
    title: '',
    content: '',
    priority: 'NORMAL',
    global: false,
  });

  const notify = (type: 'success' | 'error', message: unknown) => {
    const safe = formatErrorText(message, type === 'error' ? 'Action failed.' : 'Saved.');
    setFeedback({ type, message: safe });
    setTimeout(() => {
      setFeedback((cur) => (cur?.message === safe ? null : cur));
    }, 5500);
  };

  const loadPortal = async () => {
    setLoading(true);
    setErrorMsg('');
    setErrorStatus(null);
    try {
      const requests: Promise<Response>[] = [
        fetch(`/api/portal/${encodeURIComponent(portalSlug)}/overview`, {
          credentials: 'include',
          headers: { Accept: 'application/json' },
        }),
        fetch('/api/enterprise-auth/me', {
          credentials: 'include',
          headers: { Accept: 'application/json' },
        }),
      ];
      if (portalSlug === 'it') {
        requests.push(fetch('/api/version', { headers: { Accept: 'application/json' } }));
      }
      const [portalRes, meRes, verRes] = await Promise.all(requests);

      if (meRes.ok) {
        const meJson = await meRes.json().catch(() => null);
        if (meJson?.access?.availablePortals) {
          setAvailablePortals(meJson.access.availablePortals);
        }
      }
      if (verRes && verRes.ok) {
        const verJson = await verRes.json().catch(() => null);
        if (verJson?.ok) setLiveVersion(verJson);
      }

      const json = await portalRes.json().catch(() => ({}));
      if (!portalRes.ok || !json?.success) {
        setErrorStatus(portalRes.status);
        setErrorMsg(
          extractApiError(
            json,
            portalRes.status === 401
              ? 'Please sign in to access this workspace.'
              : 'You do not have permission to view this portal.'
          )
        );
        return;
      }
      setData(json);
      if (json.dutyPost?.dutyTypes?.[0]?.code) {
        setNewItem((cur) => ({
          ...cur,
          dutyType: json.dutyPost.dutyTypes.some((d: any) => d.code === cur.dutyType)
            ? cur.dutyType
            : json.dutyPost.dutyTypes[0].code,
        }));
      }
    } catch {
      setErrorStatus(500);
      setErrorMsg('Unable to reach the server. Please check your connection and retry.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setActiveTab('duties');
    setShowPortalSwitch(false);
    loadPortal();
  }, [portalSlug]);

  const checkedSet = useMemo(() => {
    const s = new Map<string, DutyChecklog>();
    for (const c of data?.dutyChecklogs || []) {
      s.set(`${c.cadence}:${c.duty_index}`, c);
    }
    return s;
  }, [data]);

  const filteredRecords = useMemo(() => {
    const list = data?.records || [];
    const q = searchTerm.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (r) =>
        (r.title || '').toLowerCase().includes(q) ||
        (r.subtitle || '').toLowerCase().includes(q) ||
        (r.status || '').toLowerCase().includes(q)
    );
  }, [data, searchTerm]);

  const filteredTasks = useMemo(() => {
    const list = data?.dutyItems || [];
    const q = taskSearch.trim().toLowerCase();
    return list.filter((item) => {
      if (taskStatusFilter !== 'ALL' && item.status !== taskStatusFilter) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        (item.description || '').toLowerCase().includes(q) ||
        (item.duty_type || '').toLowerCase().includes(q) ||
        (item.assigned_to_name || '').toLowerCase().includes(q) ||
        (item.reference_code || '').toLowerCase().includes(q)
      );
    });
  }, [data, taskSearch, taskStatusFilter]);

  const taskStats = useMemo(() => {
    const list = data?.dutyItems || [];
    return {
      open: list.filter((i) => i.status === 'OPEN').length,
      inProgress: list.filter((i) => i.status === 'IN_PROGRESS').length,
      blocked: list.filter((i) => i.status === 'BLOCKED').length,
      done: list.filter((i) => i.status === 'DONE').length,
    };
  }, [data]);

  const visibleModuleLinks = useMemo(() => {
    const links = data?.dutyPost?.moduleLinks || [];
    return links.filter((l) => !l.requiresAdminStudio || data?.canAccessAdminStudio);
  }, [data]);

  const handleLogout = async () => {
    await fetch('/api/enterprise-auth/logout', {
      method: 'POST',
      credentials: 'include',
      headers: { 'X-Requested-With': 'fetch' },
    }).catch(() => {});
    onSignOut();
    window.history.pushState({}, '', '/login');
    onNavigate('login');
  };

  const handleToggleDuty = async (cadence: DutyCadence, dutyIndex: number) => {
    setBusy(true);
    try {
      const res = await fetch(`/api/portal/${encodeURIComponent(portalSlug)}/checklists/toggle`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-Requested-With': 'fetch',
        },
        body: JSON.stringify({ cadence, dutyIndex }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        notify('error', extractApiError(json, 'Could not update checklist item.'));
        return;
      }
      await loadPortal();
    } finally {
      setBusy(false);
    }
  };

  const handleCreateItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newItem.title.trim()) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/portal/${encodeURIComponent(portalSlug)}/items`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-Requested-With': 'fetch',
        },
        body: JSON.stringify(newItem),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        notify('error', extractApiError(json, 'Could not save duty item.'));
        return;
      }
      setNewItem({
        title: '',
        description: '',
        dutyType: data?.dutyPost?.dutyTypes?.[0]?.code || 'TASK',
        priority: 'NORMAL',
        dueDate: '',
        referenceCode: '',
        assignedToEmail: '',
      });
      notify('success', 'Duty item saved to Neon PostgreSQL.');
      await loadPortal();
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateItem = async (id: number, patch: Record<string, any>) => {
    setBusy(true);
    try {
      const res = await fetch(`/api/portal/${encodeURIComponent(portalSlug)}/items/${id}`, {
        method: 'PATCH',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-Requested-With': 'fetch',
        },
        body: JSON.stringify(patch),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        notify('error', extractApiError(json, 'Could not update duty item.'));
        return;
      }
      setEditingNoteId(null);
      setNoteDraft('');
      notify('success', 'Duty item updated.');
      await loadPortal();
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteItem = async (id: number) => {
    setBusy(true);
    try {
      const res = await fetch(`/api/portal/${encodeURIComponent(portalSlug)}/items/${id}`, {
        method: 'DELETE',
        credentials: 'include',
        headers: { Accept: 'application/json', 'X-Requested-With': 'fetch' },
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        notify('error', extractApiError(json, 'Could not remove duty item.'));
        return;
      }
      notify('success', 'Duty item removed.');
      await loadPortal();
    } finally {
      setBusy(false);
    }
  };

  const handleCreateAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await fetch(`/api/portal/${encodeURIComponent(portalSlug)}/announcements`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-Requested-With': 'fetch',
        },
        body: JSON.stringify(newAnn),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        notify('error', extractApiError(json, 'Could not post announcement.'));
        return;
      }
      setNewAnn({ title: '', content: '', priority: 'NORMAL', global: false });
      notify('success', 'Announcement published to Neon PostgreSQL.');
      await loadPortal();
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteAnnouncement = async (id: number) => {
    setBusy(true);
    try {
      const res = await fetch(`/api/portal/${encodeURIComponent(portalSlug)}/announcements/${id}`, {
        method: 'DELETE',
        credentials: 'include',
        headers: { Accept: 'application/json', 'X-Requested-With': 'fetch' },
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        notify('error', extractApiError(json, 'Could not delete announcement.'));
        return;
      }
      notify('success', 'Announcement deleted.');
      await loadPortal();
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-[70vh] bg-[#0A0A0B] flex flex-col items-center justify-center gap-4 text-slate-200 px-4">
        <Loader2 className="w-10 h-10 text-amber-400 animate-spin" />
        <p className="text-lg font-semibold">Loading duty post workspace...</p>
      </div>
    );
  }

  if (errorStatus || !data) {
    return (
      <div className="min-h-[70vh] bg-[#0A0A0B] text-slate-100 py-14 px-4">
        <div className="max-w-xl mx-auto bg-[#111114] border border-red-500/40 rounded-2xl p-8 text-center space-y-5">
          <AlertCircle className="w-12 h-12 text-red-400 mx-auto" />
          <h1 className="text-2xl font-extrabold">
            {errorStatus === 401 ? 'Sign In Required' : 'Access Restricted'}
          </h1>
          <p className="text-base text-slate-300">{errorMsg}</p>
          <div className="flex flex-wrap justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => navigateToRoute('/login', onNavigate)}
              className="min-h-[46px] px-6 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-base cursor-pointer"
            >
              {errorStatus === 401 ? 'Go to Sign In' : 'Switch Account'}
            </button>
            <button
              type="button"
              onClick={() => navigateToRoute('/', onNavigate)}
              className="min-h-[46px] px-6 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-semibold text-base cursor-pointer"
            >
              Return Home
            </button>
          </div>
        </div>
      </div>
    );
  }

  const dutiesForCadence =
    cadenceView === 'DAILY'
      ? data.dutyPost.dailyDuties
      : cadenceView === 'WEEKLY'
        ? data.dutyPost.weeklyDuties
        : data.dutyPost.monthlyDuties;
  const activePeriodKey =
    cadenceView === 'DAILY'
      ? data.periods.dailyKey
      : cadenceView === 'WEEKLY'
        ? data.periods.weeklyKey
        : data.periods.monthlyKey;
  const dailyCompletedCount = data.dutyPost.dailyDuties.filter((_, idx) =>
    checkedSet.has(`DAILY:${idx}`)
  ).length;
  const cadenceCompletedCount = dutiesForCadence.filter((_, idx) =>
    checkedSet.has(`${cadenceView}:${idx}`)
  ).length;
  const cadencePercent =
    dutiesForCadence.length > 0
      ? Math.round((cadenceCompletedCount / dutiesForCadence.length) * 100)
      : 0;

  const tabs: { id: WorkspaceTab; label: string; icon: React.ComponentType<any>; badge?: number }[] = [
    {
      id: 'duties',
      label: 'Duty Post & Checklists',
      icon: ClipboardCheck,
    },
    {
      id: 'queue',
      label: 'Action Queue & Tasks',
      icon: ListTodo,
      badge: taskStats.open + taskStats.inProgress + taskStats.blocked,
    },
    {
      id: 'records',
      label: 'Live Records',
      icon: Database,
      badge: data.records.length,
    },
    {
      id: 'announcements',
      label: 'Announcements',
      icon: Megaphone,
      badge: data.announcements.length,
    },
  ];

  return (
    <div className="min-h-[85vh] bg-[#0A0A0B] text-slate-100 py-8 px-4 sm:px-6 lg:px-8">
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Duty Post Header */}
        <header className="bg-[#111114] border border-amber-500/30 rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2 text-xs font-mono uppercase tracking-widest text-amber-400 font-bold">
                <span>{data.dutyPost.department} Duty Post</span>
                <span>•</span>
                <span>Reports to: {data.dutyPost.reportingTo}</span>
              </div>
              <h1 className="text-2xl sm:text-3xl font-extrabold text-white">{data.portal.label}</h1>
              <p className="text-base text-slate-300 max-w-3xl leading-relaxed">
                {data.dutyPost.mission}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => navigateToRoute('/', onNavigate)}
                className="inline-flex items-center gap-2 min-h-[44px] px-4 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-sm sm:text-base font-semibold cursor-pointer"
              >
                <Home className="w-4 h-4 text-amber-400" />
                Home
              </button>

              {data.user.isSuperAdmin && (
                <button
                  type="button"
                  onClick={() => navigateToRoute('/enterprise-control', onNavigate)}
                  className="inline-flex items-center gap-2 min-h-[44px] px-4 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-sm sm:text-base font-bold cursor-pointer"
                >
                  <ShieldCheck className="w-4 h-4" />
                  Control Center
                </button>
              )}

              {availablePortals.length > 1 && (
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setShowPortalSwitch((v) => !v)}
                    className="inline-flex items-center gap-2 min-h-[44px] px-4 rounded-xl bg-slate-900 hover:bg-slate-800 border border-amber-500/40 text-amber-300 text-sm sm:text-base font-semibold cursor-pointer"
                  >
                    <LayoutGrid className="w-4 h-4" />
                    Switch Portal
                  </button>
                  {showPortalSwitch && (
                    <div className="absolute right-0 mt-2 w-80 max-h-[65vh] overflow-y-auto bg-[#16161B] border border-slate-700 rounded-xl shadow-2xl z-30 p-2 space-y-1">
                      {availablePortals.map((p) => (
                        <button
                          key={p.slug}
                          type="button"
                          onClick={() => {
                            setShowPortalSwitch(false);
                            navigateToRoute(p.path, onNavigate);
                          }}
                          className="w-full text-left px-3 py-2.5 min-h-[44px] rounded-lg hover:bg-slate-800 text-sm font-semibold text-slate-200 flex items-center justify-between gap-2 cursor-pointer"
                        >
                          <span>{p.label}</span>
                          {p.slug === portalSlug && <CheckCircle2 className="w-4 h-4 text-amber-400 shrink-0" />}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <button
                type="button"
                onClick={loadPortal}
                className="inline-flex items-center gap-2 min-h-[44px] px-4 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-sm sm:text-base font-semibold cursor-pointer"
              >
                <RefreshCw className="w-4 h-4 text-amber-400" />
                Refresh
              </button>
              <button
                type="button"
                onClick={handleLogout}
                className="inline-flex items-center gap-2 min-h-[44px] px-4 rounded-xl bg-red-950/60 hover:bg-red-900/70 border border-red-500/40 text-red-100 text-sm sm:text-base font-semibold cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                Sign Out
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-800 text-sm sm:text-base text-slate-300">
            <span>
              Signed in as <strong className="text-white">{data.user.name}</strong> ({data.user.email})
              {data.user.roles[0]?.name ? ` • ${data.user.roles[0].name}` : ''}
            </span>
            <span className="inline-flex items-center gap-2 text-emerald-400 font-semibold">
              <CheckCircle2 className="w-4 h-4" />
              {data.databaseConnected ? 'Live Neon PostgreSQL Workspace' : 'Database Offline'}
            </span>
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

        {/* KPI Strip */}
        <section aria-label="Workspace Summary" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {data.metrics.map((m) => (
            <div key={m.label} className="bg-[#111114] border border-slate-800 rounded-2xl p-5">
              <p className="text-sm font-semibold text-slate-400">{m.label}</p>
              <p className="text-3xl font-extrabold text-amber-400 mt-1.5">{m.value}</p>
              {m.hint && <p className="text-sm text-slate-400 mt-1">{m.hint}</p>}
            </div>
          ))}
          <div className="bg-[#111114] border border-slate-800 rounded-2xl p-5">
            <p className="text-sm font-semibold text-slate-400">Today&apos;s Duty Checklist</p>
            <p className="text-3xl font-extrabold text-emerald-400 mt-1.5">
              {dailyCompletedCount}/{data.dutyPost.dailyDuties.length}
            </p>
            <p className="text-sm text-slate-400 mt-1">
              {taskStats.open + taskStats.inProgress} active queue items
            </p>
          </div>
        </section>

        {/* Workspace Navigation Tabs */}
        <nav aria-label="Duty Post Sections" className="flex flex-wrap gap-2">
          {tabs.map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`inline-flex items-center gap-2 min-h-[46px] px-4 rounded-xl border text-sm sm:text-base font-bold transition-colors cursor-pointer ${
                  active
                    ? 'bg-amber-500 text-slate-950 border-amber-400'
                    : 'bg-[#111114] text-slate-200 border-slate-800 hover:border-amber-500/40'
                }`}
              >
                <Icon className="w-4 h-4 sm:w-5 sm:h-5" />
                <span>{t.label}</span>
                {typeof t.badge === 'number' && (
                  <span
                    className={`px-2 py-0.5 rounded-md text-xs font-extrabold ${
                      active ? 'bg-slate-950/20 text-slate-950' : 'bg-slate-800 text-amber-300'
                    }`}
                  >
                    {t.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* TAB 1: DUTY POST & CHECKLISTS */}
        {activeTab === 'duties' && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <section className="lg:col-span-2 bg-[#111114] border border-slate-800 rounded-2xl p-5 sm:p-6 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-xl font-bold text-white">Duty Post Responsibilities</h2>
                  <p className="text-sm text-slate-400 mt-0.5">
                    Tick off duties as you complete them. Saved live in Neon PostgreSQL for period{' '}
                    <span className="font-mono text-amber-300">{activePeriodKey}</span>.
                  </p>
                </div>
                <div className="flex items-center gap-1.5 bg-slate-950 p-1 rounded-xl border border-slate-800 self-start">
                  {(['DAILY', 'WEEKLY', 'MONTHLY'] as DutyCadence[]).map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setCadenceView(c)}
                      className={`min-h-[38px] px-3 rounded-lg text-xs sm:text-sm font-bold cursor-pointer ${
                        cadenceView === c
                          ? 'bg-amber-500 text-slate-950'
                          : 'text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      {c.charAt(0) + c.slice(1).toLowerCase()}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex justify-between text-sm font-semibold">
                  <span className="text-slate-300">
                    {cadenceCompletedCount} of {dutiesForCadence.length} completed
                  </span>
                  <span className="text-emerald-400">{cadencePercent}%</span>
                </div>
                <div className="h-3 w-full bg-slate-900 rounded-full overflow-hidden border border-slate-800">
                  <div
                    className="h-full bg-emerald-500 transition-all duration-300"
                    style={{ width: `${cadencePercent}%` }}
                  />
                </div>
              </div>

              <ul className="space-y-3">
                {dutiesForCadence.map((duty, idx) => {
                  const log = checkedSet.get(`${cadenceView}:${idx}`);
                  const done = Boolean(log);
                  return (
                    <li key={`${cadenceView}-${idx}`}>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleToggleDuty(cadenceView, idx)}
                        className={`w-full text-left p-4 rounded-xl border transition-colors flex items-start gap-3.5 min-h-[56px] cursor-pointer ${
                          done
                            ? 'bg-emerald-950/35 border-emerald-500/40'
                            : 'bg-slate-950 hover:bg-slate-900 border-slate-800 hover:border-amber-500/40'
                        }`}
                      >
                        {done ? (
                          <CheckSquare className="w-6 h-6 text-emerald-400 shrink-0 mt-0.5" />
                        ) : (
                          <Square className="w-6 h-6 text-slate-500 shrink-0 mt-0.5" />
                        )}
                        <div className="flex-1 min-w-0">
                          <p
                            className={`text-base font-semibold leading-snug ${
                              done ? 'text-emerald-100 line-through decoration-emerald-500/60' : 'text-white'
                            }`}
                          >
                            {duty}
                          </p>
                          {done && log && (
                            <p className="text-xs text-emerald-300/90 mt-1">
                              Completed by {log.completed_by_name} on{' '}
                              {new Date(log.completed_at).toLocaleString()}
                            </p>
                          )}
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>

            {/* Right Column: Connected Operational Modules */}
            <aside className="space-y-6">
              <section className="bg-[#111114] border border-slate-800 rounded-2xl p-5 sm:p-6 space-y-4">
                <div>
                  <h2 className="text-xl font-bold text-white">Connected Modules</h2>
                  <p className="text-sm text-slate-400 mt-0.5">
                    Open the exact studio tool for this duty post.
                  </p>
                </div>
                <div className="space-y-2.5">
                  {visibleModuleLinks.map((link) => (
                    <button
                      key={link.route + link.label}
                      type="button"
                      onClick={() => navigateToRoute(link.route, onNavigate)}
                      className="w-full text-left p-4 rounded-xl bg-slate-950 hover:bg-slate-900 border border-slate-800 hover:border-amber-500/50 transition-colors cursor-pointer group"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-base font-bold text-white group-hover:text-amber-300">
                          {link.label}
                        </span>
                        <ExternalLink className="w-4 h-4 text-amber-400 shrink-0" />
                      </div>
                      <p className="text-sm text-slate-400 mt-1">{link.description}</p>
                    </button>
                  ))}
                  {visibleModuleLinks.length === 0 && (
                    <p className="text-sm text-slate-400">
                      Use the Action Queue and Announcements tabs for your daily work.
                    </p>
                  )}
                </div>
              </section>

              <section className="bg-[#111114] border border-slate-800 rounded-2xl p-5 space-y-2">
                <p className="text-xs font-mono uppercase tracking-wider text-amber-400 font-bold">
                  Live Data Sources
                </p>
                <p className="text-sm text-slate-300 break-words">{data.dutyPost.recordSources}</p>
                <button
                  type="button"
                  onClick={() => setActiveTab('queue')}
                  className="w-full mt-2 min-h-[44px] px-4 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-sm sm:text-base inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  Create Task or Request
                </button>
              </section>
            </aside>
          </div>
        )}

        {/* TAB 2: ACTION QUEUE & TASKS (Real Neon PostgreSQL CRUD) */}
        {activeTab === 'queue' && (
          <div className="space-y-6">
            <section className="bg-[#111114] border border-slate-800 rounded-2xl p-5 sm:p-6 space-y-4">
              <h2 className="text-xl font-bold text-white">Add Duty Task, Request, or Log Entry</h2>
              <form onSubmit={handleCreateItem} className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                <input
                  type="text"
                  required
                  value={newItem.title}
                  onChange={(e) => setNewItem({ ...newItem, title: e.target.value })}
                  placeholder="Short, clear title *"
                  className="min-h-[46px] px-4 rounded-xl bg-slate-950 border border-slate-700 focus:border-amber-500 focus:outline-none text-base text-white md:col-span-2"
                />
                <select
                  value={newItem.dutyType}
                  onChange={(e) => setNewItem({ ...newItem, dutyType: e.target.value })}
                  className="min-h-[46px] px-4 rounded-xl bg-slate-950 border border-slate-700 text-base text-white"
                >
                  {data.dutyPost.dutyTypes.map((dt) => (
                    <option key={dt.code} value={dt.code}>
                      {dt.label}
                    </option>
                  ))}
                </select>
                <textarea
                  rows={2}
                  value={newItem.description}
                  onChange={(e) => setNewItem({ ...newItem, description: e.target.value })}
                  placeholder="Details, instructions, or site/client context..."
                  className="px-4 py-3 rounded-xl bg-slate-950 border border-slate-700 focus:border-amber-500 focus:outline-none text-base text-white md:col-span-2 lg:col-span-3"
                />
                <select
                  value={newItem.priority}
                  onChange={(e) => setNewItem({ ...newItem, priority: e.target.value })}
                  className="min-h-[46px] px-4 rounded-xl bg-slate-950 border border-slate-700 text-base text-white"
                >
                  <option value="LOW">Priority: Low</option>
                  <option value="NORMAL">Priority: Normal</option>
                  <option value="HIGH">Priority: High</option>
                  <option value="URGENT">Priority: Urgent</option>
                </select>
                <input
                  type="date"
                  value={newItem.dueDate}
                  onChange={(e) => setNewItem({ ...newItem, dueDate: e.target.value })}
                  aria-label="Due Date"
                  className="min-h-[46px] px-4 rounded-xl bg-slate-950 border border-slate-700 text-base text-white"
                />
                <input
                  type="text"
                  value={newItem.referenceCode}
                  onChange={(e) => setNewItem({ ...newItem, referenceCode: e.target.value })}
                  placeholder="Reference # (optional)"
                  className="min-h-[46px] px-4 rounded-xl bg-slate-950 border border-slate-700 text-base text-white"
                />
                {data.canManagePortal && data.staffOptions.length > 0 && (
                  <select
                    value={newItem.assignedToEmail}
                    onChange={(e) => setNewItem({ ...newItem, assignedToEmail: e.target.value })}
                    className="min-h-[46px] px-4 rounded-xl bg-slate-950 border border-slate-700 text-base text-white md:col-span-2"
                  >
                    <option value="">Assign to: Unassigned (team queue)</option>
                    {data.staffOptions.map((u) => (
                      <option key={u.id} value={u.email}>
                        {u.name} ({u.email})
                      </option>
                    ))}
                  </select>
                )}
                <button
                  type="submit"
                  disabled={busy}
                  className="min-h-[46px] px-5 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-slate-950 font-extrabold text-base inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  {busy ? <Loader2 className="w-5 h-5 animate-spin" /> : <Plus className="w-5 h-5" />}
                  Save to Action Queue
                </button>
              </form>
            </section>

            {/* Filter Bar + Items List */}
            <section className="bg-[#111114] border border-slate-800 rounded-2xl overflow-hidden">
              <div className="p-5 sm:p-6 border-b border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="flex flex-wrap gap-2">
                  {[
                    { id: 'ALL', label: `All (${data.dutyItems.length})` },
                    { id: 'OPEN', label: `Open (${taskStats.open})` },
                    { id: 'IN_PROGRESS', label: `In Progress (${taskStats.inProgress})` },
                    { id: 'BLOCKED', label: `Blocked (${taskStats.blocked})` },
                    { id: 'DONE', label: `Done (${taskStats.done})` },
                  ].map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setTaskStatusFilter(f.id)}
                      className={`min-h-[40px] px-3.5 rounded-xl text-sm font-bold border cursor-pointer ${
                        taskStatusFilter === f.id
                          ? 'bg-amber-500 text-slate-950 border-amber-400'
                          : 'bg-slate-950 text-slate-300 border-slate-700 hover:border-amber-500/40'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
                <div className="relative w-full lg:w-72">
                  <Search className="w-5 h-5 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="search"
                    value={taskSearch}
                    onChange={(e) => setTaskSearch(e.target.value)}
                    placeholder="Filter tasks..."
                    className="w-full min-h-[44px] pl-11 pr-4 rounded-xl bg-slate-950 border border-slate-700 text-base text-white"
                  />
                </div>
              </div>

              {filteredTasks.length === 0 ? (
                <div className="p-10 text-center text-base text-slate-400">
                  No duty items match this view yet. Use the form above to log real work items.
                </div>
              ) : (
                <div className="divide-y divide-slate-800">
                  {filteredTasks.map((item) => {
                    const canDelete =
                      data.canManagePortal ||
                      item.created_by_email.toLowerCase() === data.user.email.toLowerCase();
                    return (
                      <article key={item.id} className="p-5 sm:p-6 space-y-3 hover:bg-slate-900/30">
                        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                          <div className="space-y-1.5 flex-1 min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={`px-2.5 py-0.5 rounded-md border text-xs font-bold uppercase ${
                                  STATUS_STYLES[item.status] || STATUS_STYLES.OPEN
                                }`}
                              >
                                {item.status.replace('_', ' ')}
                              </span>
                              <span
                                className={`px-2.5 py-0.5 rounded-md border text-xs font-bold uppercase ${
                                  PRIORITY_STYLES[item.priority] || PRIORITY_STYLES.NORMAL
                                }`}
                              >
                                {item.priority}
                              </span>
                              <span className="px-2 py-0.5 rounded-md bg-slate-900 border border-slate-700 text-xs font-mono text-amber-300">
                                {item.duty_type.replace('_', ' ')}
                              </span>
                              {item.reference_code && (
                                <span className="text-xs font-mono text-slate-400">
                                  Ref: {item.reference_code}
                                </span>
                              )}
                            </div>
                            <h3 className="text-lg font-bold text-white">{item.title}</h3>
                            {item.description && (
                              <p className="text-base text-slate-300 leading-relaxed whitespace-pre-line">
                                {item.description}
                              </p>
                            )}
                            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-slate-400 pt-1">
                              <span>Logged by: {item.created_by_name}</span>
                              {item.assigned_to_name && (
                                <span className="text-amber-300">Assigned: {item.assigned_to_name}</span>
                              )}
                              {item.due_date && (
                                <span className="inline-flex items-center gap-1">
                                  <Clock className="w-3.5 h-3.5" />
                                  Due: {new Date(item.due_date).toLocaleDateString()}
                                </span>
                              )}
                            </div>
                            {item.resolution_note && (
                              <div className="mt-2 p-3 rounded-xl bg-emerald-950/35 border border-emerald-500/35 text-sm text-emerald-100">
                                <strong>Resolution / Handover Note:</strong> {item.resolution_note}
                              </div>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            <select
                              aria-label={`Update status for ${item.title}`}
                              disabled={busy}
                              value={item.status}
                              onChange={(e) => handleUpdateItem(item.id, { status: e.target.value })}
                              className="min-h-[42px] px-3 rounded-xl bg-slate-950 border border-slate-700 text-sm font-semibold text-white cursor-pointer"
                            >
                              <option value="OPEN">Open</option>
                              <option value="IN_PROGRESS">In Progress</option>
                              <option value="BLOCKED">Blocked</option>
                              <option value="DONE">Done</option>
                            </select>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingNoteId(editingNoteId === item.id ? null : item.id);
                                setNoteDraft(item.resolution_note || '');
                              }}
                              className="min-h-[42px] px-3.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-sm font-semibold text-slate-200 cursor-pointer"
                            >
                              Note
                            </button>
                            {canDelete && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleDeleteItem(item.id)}
                                className="min-h-[42px] px-3 rounded-xl bg-red-950/60 hover:bg-red-900/70 border border-red-500/40 text-red-200 text-sm font-semibold cursor-pointer inline-flex items-center gap-1"
                              >
                                <Trash2 className="w-4 h-4" />
                                Remove
                              </button>
                            )}
                          </div>
                        </div>

                        {editingNoteId === item.id && (
                          <div className="flex flex-col sm:flex-row gap-2 pt-2">
                            <input
                              type="text"
                              value={noteDraft}
                              onChange={(e) => setNoteDraft(e.target.value)}
                              placeholder="Add completion summary or handover note..."
                              className="flex-1 min-h-[44px] px-4 rounded-xl bg-slate-950 border border-amber-500/50 text-base text-white"
                            />
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleUpdateItem(item.id, { resolutionNote: noteDraft })}
                              className="min-h-[44px] px-5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-sm cursor-pointer"
                            >
                              Save Note
                            </button>
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )}

        {/* TAB 3: LIVE RECORDS (& IT System Health Probe) */}
        {activeTab === 'records' && (
          <div className="space-y-6">
            {portalSlug === 'it' && data.systemHealth && (
              <section className="bg-[#111114] border border-amber-500/30 rounded-2xl p-5 sm:p-6 space-y-4">
                <div className="flex items-center gap-2.5">
                  <Server className="w-6 h-6 text-amber-400" />
                  <h2 className="text-xl font-bold text-white">Live Infrastructure &amp; Encryption Status</h2>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-sm">
                  {[
                    { label: 'Neon PostgreSQL', ok: Boolean(data.systemHealth.databaseConnected) },
                    { label: 'SMTP Mail Server', ok: Boolean(data.systemHealth.smtpConfigured) },
                    { label: 'Cloudinary Media', ok: Boolean(data.systemHealth.cloudinaryConfigured) },
                    { label: 'Supabase Storage', ok: Boolean(data.systemHealth.supabaseConfigured) },
                    { label: 'Password Hashing', text: String(data.systemHealth.passwordHashing || 'argon2id').toUpperCase() },
                    { label: 'Runtime Host', text: String(data.systemHealth.runtime || 'node').toUpperCase() },
                    { label: 'Live Build ID', text: liveVersion?.buildId || 'Unavailable' },
                    { label: 'Live Commit', text: liveVersion?.commit ? liveVersion.commit.slice(0, 12) : 'Unknown' },
                  ].map((item) => (
                    <div key={item.label} className="p-4 rounded-xl bg-slate-950 border border-slate-800">
                      <p className="text-slate-400 font-semibold">{item.label}</p>
                      {'ok' in item ? (
                        <p className={`text-base font-extrabold mt-1 inline-flex items-center gap-1.5 ${item.ok ? 'text-emerald-400' : 'text-amber-400'}`}>
                          {item.ok ? <CheckCircle2 className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
                          {item.ok ? 'Configured' : 'Not Configured'}
                        </p>
                      ) : (
                        <p className="text-base font-mono font-bold text-amber-300 mt-1 break-all">{item.text}</p>
                      )}
                    </div>
                  ))}
                </div>
              </section>
            )}

            <section className="bg-[#111114] border border-slate-800 rounded-2xl overflow-hidden">
              <div className="p-5 sm:p-6 border-b border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h2 className="text-xl font-bold text-white">Live Neon PostgreSQL Records</h2>
                  <p className="text-sm text-slate-400 mt-0.5">Sources: {data.dutyPost.recordSources}</p>
                </div>
                <div className="relative w-full sm:w-80">
                  <Search className="w-5 h-5 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="search"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="Search records..."
                    className="w-full min-h-[44px] pl-11 pr-4 rounded-xl bg-slate-950 border border-slate-700 focus:border-amber-500 focus:outline-none text-base text-white"
                  />
                </div>
              </div>

              {filteredRecords.length === 0 ? (
                <div className="p-10 text-center text-base text-slate-400">
                  No records found in Neon PostgreSQL for this workspace yet.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-900/70 border-b border-slate-800 text-xs uppercase tracking-wider text-slate-400">
                        <th className="py-3.5 px-5 font-bold">Item</th>
                        <th className="py-3.5 px-5 font-bold">Details</th>
                        <th className="py-3.5 px-5 font-bold">Status</th>
                        <th className="py-3.5 px-5 font-bold">Date</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800 text-base">
                      {filteredRecords.map((rec, idx) => (
                        <tr key={`${rec.title}-${idx}`} className="hover:bg-slate-900/40">
                          <td className="py-4 px-5 font-semibold text-white">{rec.title}</td>
                          <td className="py-4 px-5 text-slate-300">{rec.subtitle}</td>
                          <td className="py-4 px-5">
                            <span className="inline-block px-2.5 py-1 rounded-md bg-amber-500/15 border border-amber-500/35 text-amber-300 text-xs font-bold uppercase">
                              {rec.status}
                            </span>
                          </td>
                          <td className="py-4 px-5 text-sm text-slate-400 whitespace-nowrap">
                            {rec.date ? new Date(rec.date).toLocaleDateString() : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        )}

        {/* TAB 4: ANNOUNCEMENTS */}
        {activeTab === 'announcements' && (
          <div className="space-y-6">
            {data.canManagePortal && (
              <section className="bg-[#111114] border border-slate-800 rounded-2xl p-5 sm:p-6 space-y-4">
                <h2 className="text-xl font-bold text-white">Post Department Notice or Announcement</h2>
                <form onSubmit={handleCreateAnnouncement} className="space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <input
                      type="text"
                      required
                      value={newAnn.title}
                      onChange={(e) => setNewAnn({ ...newAnn, title: e.target.value })}
                      placeholder="Announcement headline *"
                      className="min-h-[46px] px-4 rounded-xl bg-slate-950 border border-slate-700 text-base text-white md:col-span-2"
                    />
                    <select
                      value={newAnn.priority}
                      onChange={(e) => setNewAnn({ ...newAnn, priority: e.target.value })}
                      className="min-h-[46px] px-4 rounded-xl bg-slate-950 border border-slate-700 text-base text-white"
                    >
                      <option value="NORMAL">Normal</option>
                      <option value="HIGH">Important</option>
                      <option value="URGENT">Urgent</option>
                      <option value="LOW">Info</option>
                    </select>
                  </div>
                  <textarea
                    rows={3}
                    required
                    value={newAnn.content}
                    onChange={(e) => setNewAnn({ ...newAnn, content: e.target.value })}
                    placeholder="Write a clear notice for your team..."
                    className="w-full px-4 py-3 rounded-xl bg-slate-950 border border-slate-700 text-base text-white"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    {data.user.isSuperAdmin && (
                      <label className="inline-flex items-center gap-2.5 text-base text-slate-200 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={newAnn.global}
                          onChange={(e) => setNewAnn({ ...newAnn, global: e.target.checked })}
                          className="w-5 h-5 accent-amber-500"
                        />
                        Share across ALL 13 portals
                      </label>
                    )}
                    <button
                      type="submit"
                      disabled={busy}
                      className="min-h-[46px] px-6 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-base inline-flex items-center gap-2 cursor-pointer"
                    >
                      <Megaphone className="w-4 h-4" />
                      Publish Announcement
                    </button>
                  </div>
                </form>
              </section>
            )}

            <section className="space-y-3">
              {data.announcements.map((a) => (
                <article key={a.id} className="bg-[#111114] border border-slate-800 rounded-2xl p-5 sm:p-6 space-y-2">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="px-2.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/35 text-amber-300 text-xs font-bold uppercase">
                          {a.department || 'ALL'}
                        </span>
                        <span className="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-xs font-bold uppercase text-slate-300">
                          {a.priority || 'NORMAL'}
                        </span>
                      </div>
                      <h3 className="text-lg font-bold text-white">{a.title}</h3>
                    </div>
                    {data.canManagePortal && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleDeleteAnnouncement(a.id)}
                        className="min-h-[40px] px-3 rounded-lg bg-red-950/60 hover:bg-red-900/70 border border-red-500/40 text-red-200 text-sm font-semibold cursor-pointer inline-flex items-center gap-1"
                      >
                        <Trash2 className="w-4 h-4" />
                        Delete
                      </button>
                    )}
                  </div>
                  <p className="text-base text-slate-300 whitespace-pre-line leading-relaxed">{a.content}</p>
                  <p className="text-sm text-slate-400">
                    Posted by {a.author} • {new Date(a.created_at).toLocaleString()}
                  </p>
                </article>
              ))}
              {data.announcements.length === 0 && (
                <div className="bg-[#111114] border border-slate-800 rounded-2xl p-10 text-center text-base text-slate-400">
                  No announcements posted for this department yet.
                </div>
              )}
            </section>
          </div>
        )}

        <div>
          <button
            type="button"
            onClick={() => window.history.back()}
            className="inline-flex items-center gap-2 min-h-[44px] px-4 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 text-base font-semibold cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            Back
          </button>
        </div>
      </div>
    </div>
  );
}
