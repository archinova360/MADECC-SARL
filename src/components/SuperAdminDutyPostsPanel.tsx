import React, { useEffect, useState } from 'react';
import {
  LayoutGrid,
  Loader2,
  AlertCircle,
  ExternalLink,
  Plus,
  RefreshCw,
  Users,
  ClipboardCheck,
  X,
  CheckCircle2,
} from 'lucide-react';
import { extractApiError } from '../lib/formatApiError.ts';

interface DutyPostSummary {
  slug: string;
  label: string;
  shortLabel: string;
  path: string;
  department: string;
  reportingTo: string;
  requiredPermission: string;
  description: string;
  assignedStaffCount: number;
  domainRecordsCount: number;
  announcementsCount: number;
  tasks: {
    open: number;
    inProgress: number;
    blocked: number;
    done: number;
    total: number;
  };
  checklists: {
    dailyCompleted: number;
    dailyTotal: number;
    weeklyCompleted: number;
    weeklyTotal: number;
    monthlyCompleted: number;
    monthlyTotal: number;
  };
  dutyTypes: { code: string; label: string }[];
}

interface SuperAdminDutyPostsPanelProps {
  onNavigate: (tab: string) => void;
  onNotify: (type: 'success' | 'error', message: string) => void;
}

export default function SuperAdminDutyPostsPanel({
  onNavigate,
  onNotify,
}: SuperAdminDutyPostsPanelProps) {
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [posts, setPosts] = useState<DutyPostSummary[]>([]);
  const [totals, setTotals] = useState<any>(null);
  const [periods, setPeriods] = useState<{ dailyKey: string; weeklyKey: string; monthlyKey: string } | null>(null);
  const [staffOptions, setStaffOptions] = useState<{ id: number; name: string; email: string }[]>([]);

  // Quick dispatch task modal
  const [dispatchPost, setDispatchPost] = useState<DutyPostSummary | null>(null);
  const [dispatchForm, setDispatchForm] = useState({
    title: '',
    description: '',
    dutyType: 'TASK',
    priority: 'NORMAL',
    dueDate: '',
    assignedToEmail: '',
  });
  const [submitting, setSubmitting] = useState(false);

  const loadSummary = async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await fetch('/api/portal/duty-posts/summary', {
        credentials: 'include',
        headers: { Accept: 'application/json' },
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        setErrorMsg(extractApiError(json, 'Could not load the 13 duty posts summary.'));
        return;
      }
      setPosts(json.dutyPosts || []);
      setTotals(json.totals || null);
      setPeriods(json.periods || null);
      setStaffOptions(json.staffOptions || []);
    } catch {
      setErrorMsg('Unable to reach server. Please retry.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSummary();
  }, []);

  const openPortal = (path: string) => {
    const clean = path.replace(/^\/+|\/+$/g, '') || 'home';
    window.history.pushState({}, '', path);
    onNavigate(clean);
  };

  const openDispatchModal = (post: DutyPostSummary) => {
    setDispatchPost(post);
    setDispatchForm({
      title: '',
      description: '',
      dutyType: post.dutyTypes[0]?.code || 'TASK',
      priority: 'NORMAL',
      dueDate: '',
      assignedToEmail: '',
    });
  };

  const handleDispatchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dispatchPost) return;
    setSubmitting(true);
    try {
      const res = await fetch(`/api/portal/${encodeURIComponent(dispatchPost.slug)}/items`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-Requested-With': 'fetch',
        },
        body: JSON.stringify(dispatchForm),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        onNotify('error', extractApiError(json, 'Could not assign task to duty post.'));
        return;
      }
      onNotify('success', `Task assigned to ${dispatchPost.label}.`);
      setDispatchPost(null);
      await loadSummary();
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="bg-[#111114] border border-slate-800 rounded-2xl p-12 flex flex-col items-center justify-center gap-3 text-slate-300">
        <Loader2 className="w-8 h-8 text-amber-400 animate-spin" />
        <p className="text-base font-semibold">Loading live status for all 13 duty posts...</p>
      </div>
    );
  }

  if (errorMsg) {
    return (
      <div className="bg-[#111114] border border-red-500/40 rounded-2xl p-8 text-center space-y-4">
        <AlertCircle className="w-10 h-10 text-red-400 mx-auto" />
        <p className="text-base text-red-100">{errorMsg}</p>
        <button
          type="button"
          onClick={loadSummary}
          className="min-h-[44px] px-5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-base cursor-pointer"
        >
          Retry
        </button>
      </div>
    );
  }

  const dailyPct =
    totals && totals.dailyTotal > 0 ? Math.round((totals.dailyDone / totals.dailyTotal) * 100) : 0;

  return (
    <div className="space-y-6">
      {/* Executive Totals */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#111114] border border-slate-800 rounded-2xl p-5">
          <p className="text-sm text-slate-400 font-semibold">Active Duty Posts</p>
          <p className="text-3xl font-extrabold text-amber-400 mt-1">{totals?.portals ?? posts.length}</p>
          <p className="text-sm text-slate-400 mt-1">All portals backed by Neon</p>
        </div>
        <div className="bg-[#111114] border border-slate-800 rounded-2xl p-5">
          <p className="text-sm text-slate-400 font-semibold">Open &amp; Active Tasks</p>
          <p className="text-3xl font-extrabold text-sky-400 mt-1">
            {(totals?.openTasks ?? 0) + (totals?.inProgressTasks ?? 0)}
          </p>
          <p className="text-sm text-slate-400 mt-1">
            {totals?.blockedTasks ?? 0} blocked • {totals?.doneTasks ?? 0} done
          </p>
        </div>
        <div className="bg-[#111114] border border-slate-800 rounded-2xl p-5">
          <p className="text-sm text-slate-400 font-semibold">Daily Checklist Compliance</p>
          <p className="text-3xl font-extrabold text-emerald-400 mt-1">{dailyPct}%</p>
          <p className="text-sm text-slate-400 mt-1">
            {totals?.dailyDone ?? 0} / {totals?.dailyTotal ?? 0} checked ({periods?.dailyKey})
          </p>
        </div>
        <div className="bg-[#111114] border border-slate-800 rounded-2xl p-5 flex flex-col justify-between gap-2">
          <div>
            <p className="text-sm text-slate-400 font-semibold">Command Refresh</p>
            <p className="text-sm text-slate-300 mt-1">
              Click any duty post below to inspect checklists, records, or assign tasks.
            </p>
          </div>
          <button
            type="button"
            onClick={loadSummary}
            className="min-h-[40px] px-3 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-sm font-bold text-amber-300 inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" />
            Refresh Live Counts
          </button>
        </div>
      </section>

      {/* All 13 Functional Duty Posts Grid */}
      <section className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {posts.map((post) => {
          const pct =
            post.checklists.dailyTotal > 0
              ? Math.round((post.checklists.dailyCompleted / post.checklists.dailyTotal) * 100)
              : 0;
          return (
            <article
              key={post.slug}
              className="bg-[#111114] border border-slate-800 hover:border-amber-500/45 rounded-2xl p-5 flex flex-col justify-between gap-4 transition-colors"
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-xs font-mono uppercase tracking-wider text-amber-400 font-bold">
                      {post.department}
                    </p>
                    <h3 className="text-lg font-extrabold text-white mt-0.5">{post.label}</h3>
                  </div>
                  <LayoutGrid className="w-5 h-5 text-amber-400 shrink-0 mt-1" />
                </div>

                <p className="text-sm text-slate-300 leading-relaxed">{post.description}</p>

                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="p-2.5 rounded-xl bg-slate-950 border border-slate-800">
                    <p className="text-xs text-slate-400">Staff</p>
                    <p className="text-lg font-extrabold text-white inline-flex items-center justify-center gap-1">
                      <Users className="w-3.5 h-3.5 text-amber-400" />
                      {post.assignedStaffCount}
                    </p>
                  </div>
                  <div className="p-2.5 rounded-xl bg-slate-950 border border-slate-800">
                    <p className="text-xs text-slate-400">Records</p>
                    <p className="text-lg font-extrabold text-white">{post.domainRecordsCount}</p>
                  </div>
                  <div className="p-2.5 rounded-xl bg-slate-950 border border-slate-800">
                    <p className="text-xs text-slate-400">Open</p>
                    <p className={`text-lg font-extrabold ${post.tasks.blocked > 0 ? 'text-red-400' : 'text-sky-400'}`}>
                      {post.tasks.open + post.tasks.inProgress + post.tasks.blocked}
                    </p>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-semibold">
                    <span className="inline-flex items-center gap-1 text-slate-300">
                      <ClipboardCheck className="w-3.5 h-3.5 text-emerald-400" />
                      Daily Checklist: {post.checklists.dailyCompleted}/{post.checklists.dailyTotal}
                    </span>
                    <span className="text-emerald-400">{pct}%</span>
                  </div>
                  <div className="h-2 w-full bg-slate-900 rounded-full overflow-hidden border border-slate-800">
                    <div className="h-full bg-emerald-500 transition-all" style={{ width: `${pct}%` }} />
                  </div>
                </div>

                <p className="text-xs text-slate-400 font-mono">
                  Permission: {post.requiredPermission}
                </p>
              </div>

              <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => openPortal(post.slug === 'admin' ? '/portal/admin' : post.path)}
                  className="flex-1 min-h-[42px] px-3.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-sm inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <ExternalLink className="w-4 h-4" />
                  Open Duty Post
                </button>
                <button
                  type="button"
                  onClick={() => openDispatchModal(post)}
                  className="min-h-[42px] px-3.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 font-semibold text-sm inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-4 h-4 text-amber-400" />
                  Assign Task
                </button>
              </div>
            </article>
          );
        })}
      </section>

      {/* Quick Assign Task Modal */}
      {dispatchPost && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="dispatch-modal-title"
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-lg bg-[#111114] border border-amber-500/40 rounded-2xl p-6 space-y-5 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-mono uppercase text-amber-400 font-bold">
                  Dispatch to Duty Post
                </p>
                <h3 id="dispatch-modal-title" className="text-xl font-extrabold text-white mt-0.5">
                  {dispatchPost.label}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setDispatchPost(null)}
                aria-label="Close dialog"
                className="min-w-[40px] min-h-[40px] rounded-xl bg-slate-900 hover:bg-slate-800 flex items-center justify-center text-slate-300 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleDispatchSubmit} className="space-y-4">
              <div>
                <label htmlFor="dp-title" className="block text-sm font-semibold text-slate-200 mb-1">
                  Task Title *
                </label>
                <input
                  id="dp-title"
                  type="text"
                  required
                  value={dispatchForm.title}
                  onChange={(e) => setDispatchForm({ ...dispatchForm, title: e.target.value })}
                  placeholder="Describe the required action..."
                  className="w-full min-h-[46px] px-4 rounded-xl bg-slate-950 border border-slate-700 text-base text-white"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <select
                  aria-label="Duty Type"
                  value={dispatchForm.dutyType}
                  onChange={(e) => setDispatchForm({ ...dispatchForm, dutyType: e.target.value })}
                  className="min-h-[46px] px-3 rounded-xl bg-slate-950 border border-slate-700 text-base text-white"
                >
                  {dispatchPost.dutyTypes.map((dt) => (
                    <option key={dt.code} value={dt.code}>
                      {dt.label}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Priority"
                  value={dispatchForm.priority}
                  onChange={(e) => setDispatchForm({ ...dispatchForm, priority: e.target.value })}
                  className="min-h-[46px] px-3 rounded-xl bg-slate-950 border border-slate-700 text-base text-white"
                >
                  <option value="LOW">Low Priority</option>
                  <option value="NORMAL">Normal Priority</option>
                  <option value="HIGH">High Priority</option>
                  <option value="URGENT">Urgent Priority</option>
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="date"
                  aria-label="Due Date"
                  value={dispatchForm.dueDate}
                  onChange={(e) => setDispatchForm({ ...dispatchForm, dueDate: e.target.value })}
                  className="min-h-[46px] px-3 rounded-xl bg-slate-950 border border-slate-700 text-base text-white"
                />
                <select
                  aria-label="Assign Staff Member"
                  value={dispatchForm.assignedToEmail}
                  onChange={(e) => setDispatchForm({ ...dispatchForm, assignedToEmail: e.target.value })}
                  className="min-h-[46px] px-3 rounded-xl bg-slate-950 border border-slate-700 text-base text-white"
                >
                  <option value="">Team Queue (Unassigned)</option>
                  {staffOptions.map((u) => (
                    <option key={u.id} value={u.email}>
                      {u.name} ({u.email})
                    </option>
                  ))}
                </select>
              </div>

              <textarea
                rows={3}
                value={dispatchForm.description}
                onChange={(e) => setDispatchForm({ ...dispatchForm, description: e.target.value })}
                placeholder="Instructions or handover context..."
                className="w-full px-4 py-3 rounded-xl bg-slate-950 border border-slate-700 text-base text-white"
              />

              <div className="flex flex-wrap justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setDispatchPost(null)}
                  className="min-h-[46px] px-5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="min-h-[46px] px-6 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-slate-950 font-extrabold inline-flex items-center gap-2 cursor-pointer"
                >
                  {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                  Assign Task
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
