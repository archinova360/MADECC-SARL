import React, { useEffect, useState, useMemo } from 'react';
import {
  Home,
  ArrowLeft,
  LogOut,
  Shield,
  Search,
  RefreshCw,
  AlertCircle,
  Loader2,
  LayoutGrid,
  FileText,
  Settings,
  Building2,
  CheckCircle2,
} from 'lucide-react';
import { extractApiError } from '../lib/formatApiError.ts';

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

export default function RolePortalShell({
  portalSlug,
  onNavigate,
  onSignOut,
}: RolePortalShellProps) {
  const [loading, setLoading] = useState(true);
  const [errorStatus, setErrorStatus] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [data, setData] = useState<{
    portal: { slug: string; label: string; description: string; path: string };
    user: { name: string; email: string; roles: { slug: string; name: string; portalSlug: string }[] };
    metrics: PortalMetric[];
    records: PortalRecord[];
    databaseConnected: boolean;
  } | null>(null);
  const [availablePortals, setAvailablePortals] = useState<{ slug: string; label: string; path: string }[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [showPortalSwitch, setShowPortalSwitch] = useState(false);

  const loadPortal = async () => {
    setLoading(true);
    setErrorMsg('');
    setErrorStatus(null);
    try {
      const [portalRes, meRes] = await Promise.all([
        fetch(`/api/portal/${encodeURIComponent(portalSlug)}/overview`, {
          credentials: 'include',
          headers: { Accept: 'application/json' },
        }),
        fetch('/api/enterprise-auth/me', {
          credentials: 'include',
          headers: { Accept: 'application/json' },
        }),
      ]);

      if (meRes.ok) {
        const meJson = await meRes.json().catch(() => null);
        if (meJson?.access?.availablePortals) {
          setAvailablePortals(meJson.access.availablePortals);
        }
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
    } catch {
      setErrorStatus(500);
      setErrorMsg('Unable to reach the server. Please check your connection and retry.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadPortal();
  }, [portalSlug]);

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

  const quickTools = [
    { label: 'Main Admin Studio', tab: 'admin', icon: Settings },
    { label: 'Enterprise Control Center', tab: 'enterprise-control', icon: Shield },
    { label: 'Tenders & Procurement', tab: 'tenders', icon: FileText },
    { label: 'Projects Showcase', tab: 'projects', icon: Building2 },
  ];

  if (loading) {
    return (
      <div className="min-h-[70vh] bg-[#0A0A0B] flex flex-col items-center justify-center gap-4 text-slate-200 px-4">
        <Loader2 className="w-10 h-10 text-amber-400 animate-spin" />
        <p className="text-lg font-semibold">Loading your workspace...</p>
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
              onClick={() => {
                window.history.pushState({}, '', '/login');
                onNavigate('login');
              }}
              className="min-h-[46px] px-6 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-base cursor-pointer"
            >
              {errorStatus === 401 ? 'Go to Sign In' : 'Switch Account'}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('home')}
              className="min-h-[46px] px-6 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-semibold text-base cursor-pointer"
            >
              Return Home
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-[85vh] bg-[#0A0A0B] text-slate-100 py-8 px-4 sm:px-6 lg:px-8">
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Top Bar */}
        <header className="bg-[#111114] border border-amber-500/25 rounded-2xl p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-xs font-mono uppercase tracking-widest text-amber-400 font-bold">
              <span>Role Workspace</span>
              <span>•</span>
              <span>{data.user.roles[0]?.name || 'Authorized Staff'}</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-white">{data.portal.label}</h1>
            <p className="text-base text-slate-300">{data.portal.description}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => onNavigate('home')}
              className="inline-flex items-center gap-2 min-h-[44px] px-4 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-sm sm:text-base font-semibold cursor-pointer"
            >
              <Home className="w-4 h-4 text-amber-400" />
              Home
            </button>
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
                  <div className="absolute right-0 mt-2 w-72 bg-[#16161B] border border-slate-700 rounded-xl shadow-2xl z-30 p-2 space-y-1">
                    {availablePortals.map((p) => (
                      <button
                        key={p.slug}
                        type="button"
                        onClick={() => {
                          setShowPortalSwitch(false);
                          const clean = p.path.replace(/^\/+/, '');
                          window.history.pushState({}, '', `/${clean}`);
                          onNavigate(clean);
                        }}
                        className="w-full text-left px-3 py-2.5 rounded-lg hover:bg-slate-800 text-sm font-semibold text-slate-200 flex items-center justify-between cursor-pointer"
                      >
                        <span>{p.label}</span>
                        {p.slug === portalSlug && <CheckCircle2 className="w-4 h-4 text-amber-400" />}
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
        </header>

        {/* Signed-in Identity Summary */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl bg-slate-900/70 border border-slate-800 text-sm sm:text-base text-slate-300">
          <span>
            Signed in as <strong className="text-white">{data.user.name}</strong> ({data.user.email})
          </span>
          <span className="text-emerald-400 font-semibold">
            {data.databaseConnected ? 'Live Neon PostgreSQL Data' : 'Database Offline'}
          </span>
        </div>

        {/* KPI Cards */}
        <section aria-label="Workspace Summary" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {data.metrics.map((m) => (
            <div key={m.label} className="bg-[#111114] border border-slate-800 rounded-2xl p-6">
              <p className="text-sm font-semibold text-slate-400">{m.label}</p>
              <p className="text-3xl font-extrabold text-amber-400 mt-2">{m.value}</p>
              {m.hint && <p className="text-sm text-slate-400 mt-1">{m.hint}</p>}
            </div>
          ))}
        </section>

        {/* Quick Links to Operational Studios */}
        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {quickTools.map((tool) => {
            const Icon = tool.icon;
            return (
              <button
                key={tool.tab}
                type="button"
                onClick={() => {
                  window.history.pushState({}, '', tool.tab === 'enterprise-control' ? '/enterprise-control' : `/${tool.tab}`);
                  onNavigate(tool.tab);
                }}
                className="flex items-center gap-3 p-4 min-h-[52px] rounded-xl bg-[#111114] hover:bg-slate-900 border border-slate-800 hover:border-amber-500/50 text-left text-base font-semibold text-slate-200 transition-colors cursor-pointer"
              >
                <Icon className="w-5 h-5 text-amber-400 shrink-0" />
                <span>{tool.label}</span>
              </button>
            );
          })}
        </section>

        {/* Searchable Live Records */}
        <section className="bg-[#111114] border border-slate-800 rounded-2xl overflow-hidden">
          <div className="p-5 sm:p-6 border-b border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <h2 className="text-xl font-bold text-white">Recent Records</h2>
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
              No records found for this workspace yet.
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
