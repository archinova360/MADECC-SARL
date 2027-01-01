import React, { useState, useEffect, useCallback } from 'react';
import { formatErrorText } from '../lib/formatApiError.ts';
import {
  Rocket,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Clock,
  Globe,
  Database,
  History,
  RotateCcw,
  Search,
  ExternalLink,
  ShieldCheck,
  Activity,
  Layers,
  Play,
  Archive,
  Info,
  Trash2,
} from 'lucide-react';
import { safeApiFetch } from '../lib/safeApiFetch.ts';
import { notifyCmsContentUpdated } from '../lib/cmsSync.ts';

type HubTab = 'overview' | 'history' | 'queue' | 'netlify' | 'verify';

const STATUS_BADGES: Record<string, string> = {
  PUBLISHED_TO_DATABASE: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  PUBLISHED: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  DEPLOYMENT_SUCCESSFUL: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  DEPLOYMENT_PENDING: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  PENDING_PUBLICATION: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  PUBLISHING: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
  SCHEDULED: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
  DEPLOYMENT_FAILED: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
  FAILED: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
  DRAFT: 'bg-slate-800 text-slate-300 border-slate-700',
  IN_REVIEW: 'bg-amber-500/15 text-amber-200 border-amber-500/30',
  PENDING_REVIEW: 'bg-amber-500/15 text-amber-200 border-amber-500/30',
  UNPUBLISHED: 'bg-slate-800 text-slate-400 border-slate-700',
  ARCHIVED: 'bg-slate-900 text-slate-500 border-slate-800',
  CANCELLED: 'bg-slate-900 text-slate-400 border-slate-700',
};

function formatTs(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const AdminPublishingControlCenter: React.FC<{
  onNavigateTab?: (tabId: string) => void;
}> = ({ onNavigateTab }) => {
  const [activeTab, setActiveTab] = useState<HubTab>('overview');
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);

  const [overview, setOverview] = useState<any>(null);
  const [operations, setOperations] = useState<any[]>([]);
  const [queueItems, setQueueItems] = useState<any[]>([]);
  const [failedOps, setFailedOps] = useState<any[]>([]);
  const [netlifyData, setNetlifyData] = useState<any>(null);

  // Filters
  const [moduleFilter, setModuleFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  // Netlify deploy controls
  const [deployTitle, setDeployTitle] = useState('MADECC Admin Production Rebuild');
  const [clearCache, setClearCache] = useState(false);
  const [deploying, setDeploying] = useState(false);
  const [syncingDeployId, setSyncingDeployId] = useState<string | null>(null);
  const [confirmRollbackId, setConfirmRollbackId] = useState<string | null>(null);
  const [rollingBack, setRollingBack] = useState(false);

  // Live website verification
  const [customPath, setCustomPath] = useState('/');
  const [verifyPaths, setVerifyPaths] = useState<string[]>([
    '/',
    '/api/health',
    '/api/sales/products',
    '/api/cms/pages/home',
    '/sitemap.xml',
  ]);
  const [verifying, setVerifying] = useState(false);
  const [verifyResults, setVerifyResults] = useState<any[] | null>(null);
  const [verifyOrigin, setVerifyOrigin] = useState<string>('');

  const [busyActionKey, setBusyActionKey] = useState<string | null>(null);

  const notify = (type: 'success' | 'error' | 'info', text: string) => {
    setBanner({ type, text });
  };

  const loadOverview = useCallback(async () => {
    setLoading(true);
    const res = await safeApiFetch('/api/admin/publishing/overview');
    if (res.ok && res.data) {
      setOverview(res.data);
    } else {
      notify('error', res.message || 'Could not load publishing overview.');
    }
    setLoading(false);
  }, []);

  const loadOperations = useCallback(async () => {
    const qs = new URLSearchParams({
      moduleType: moduleFilter,
      status: statusFilter,
      search: searchQuery,
      limit: '100',
    });
    const res = await safeApiFetch(`/api/admin/publishing/operations?${qs.toString()}`);
    if (res.ok && res.data) {
      setOperations(res.data.operations || []);
    } else {
      notify('error', res.message);
    }
  }, [moduleFilter, statusFilter, searchQuery]);

  const loadQueue = useCallback(async () => {
    const res = await safeApiFetch('/api/admin/publishing/queue');
    if (res.ok && res.data) {
      setQueueItems(res.data.items || []);
      setFailedOps(res.data.failedOperations || []);
    } else {
      notify('error', res.message);
    }
  }, []);

  const loadNetlifyStatus = useCallback(async () => {
    const res = await safeApiFetch('/api/admin/netlify/status');
    if (res.ok && res.data) {
      setNetlifyData(res.data);
    } else {
      notify('error', res.message);
    }
  }, []);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    if (activeTab === 'history') loadOperations();
    if (activeTab === 'queue') loadQueue();
    if (activeTab === 'netlify') loadNetlifyStatus();
  }, [activeTab, loadOperations, loadQueue, loadNetlifyStatus]);

  const handleQuickAction = async (item: any, action: 'PUBLISH' | 'UNPUBLISH' | 'ARCHIVE') => {
    const key = `${item.moduleType}:${item.id}:${action}`;
    setBusyActionKey(key);
    const res = await safeApiFetch('/api/admin/publishing/quick-action', {
      method: 'POST',
      json: {
        moduleType: item.moduleType,
        id: item.id,
        slug: item.slug,
        action,
      },
    });
    setBusyActionKey(null);
    if (!res.ok) {
      notify('error', `[${res.code}] ${res.message}`);
      return;
    }
    notify('success', res.data?.message || `${action} completed.`);
    notifyCmsContentUpdated('all');
    loadQueue();
    loadOverview();
  };

  const handleRetryOperation = async (opId: number) => {
    setBusyActionKey(`retry:${opId}`);
    const res = await safeApiFetch(`/api/admin/publishing/operations/${opId}/retry`, {
      method: 'POST',
    });
    setBusyActionKey(null);
    if (!res.ok) {
      notify('error', `[${res.code}] ${res.message}`);
      return;
    }
    notify('info', res.data?.message || 'Retry requested.');
    loadQueue();
    loadOperations();
  };

  const handleTriggerNetlifyDeploy = async (preferBuildHook = false) => {
    setDeploying(true);
    const idempotencyKey = `deploy-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const res = await safeApiFetch('/api/admin/netlify/deploy', {
      method: 'POST',
      json: {
        title: deployTitle.trim() || 'MADECC Admin Production Rebuild',
        clearCache,
        idempotencyKey,
        preferBuildHook,
      },
    });
    setDeploying(false);
    if (!res.ok) {
      notify('error', `[${res.code}] ${res.message}`);
      loadNetlifyStatus();
      return;
    }
    notify('info', res.data?.message || 'Netlify build queued (status: DEPLOYMENT_PENDING). Poll status to confirm completion.');
    loadNetlifyStatus();
    loadOverview();
  };

  const handleSyncDeploy = async (deployId: string) => {
    setSyncingDeployId(deployId);
    const res = await safeApiFetch(`/api/admin/netlify/deploys/${encodeURIComponent(deployId)}`);
    setSyncingDeployId(null);
    if (!res.ok) {
      notify('error', `[${res.code}] ${res.message}`);
      return;
    }
    notify('info', res.data?.message || `Synced deploy ${deployId}.`);
    loadNetlifyStatus();
  };

  const handleConfirmRollback = async (deployId: string) => {
    setRollingBack(true);
    const res = await safeApiFetch('/api/admin/netlify/rollback', {
      method: 'POST',
      json: { deployId },
    });
    setRollingBack(false);
    setConfirmRollbackId(null);
    if (!res.ok) {
      notify('error', `[${res.code}] ${res.message}`);
      return;
    }
    notify('success', res.data?.message || `Production rolled back to ${deployId}.`);
    loadNetlifyStatus();
    loadOverview();
  };

  const handleVerifyLive = async () => {
    setVerifying(true);
    const res = await safeApiFetch('/api/admin/publishing/verify-live', {
      method: 'POST',
      json: { paths: verifyPaths },
    });
    setVerifying(false);
    if (!res.ok || !res.data) {
      notify('error', `[${res.code}] ${res.message}`);
      return;
    }
    setVerifyResults(res.data.results || []);
    setVerifyOrigin(res.data.liveOrigin || '');
    notify(
      res.data.allHealthy ? 'success' : 'error',
      res.data.allHealthy
        ? `All ${res.data.results?.length || 0} live endpoints returned healthy responses.`
        : 'One or more live endpoints returned an error or non-JSON payload.'
    );
  };

  const netlifyConfig = netlifyData?.config || overview?.netlifyConfig;
  const counts = overview?.counts || {};
  const queueSummary = overview?.queueSummary || {};

  const badge = (status?: string | null) => {
    const key = String(status || 'DRAFT').toUpperCase();
    const cls = STATUS_BADGES[key] || STATUS_BADGES.DRAFT;
    return (
      <span className={`inline-flex items-center px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide rounded border ${cls}`}>
        {key.replace(/_/g, ' ')}
      </span>
    );
  };

  return (
    <div className="space-y-6 text-slate-100">
      {/* Header */}
      <div className="bg-slate-900/90 border border-amber-500/30 rounded-2xl p-6 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-amber-400 text-xs font-bold uppercase tracking-widest mb-1">
            <Rocket className="w-4 h-4" />
            MADECC Enterprise Publishing &amp; Live Deployment Hub
          </div>
          <h2 className="text-2xl font-extrabold text-white">Centralized Publishing Control Center</h2>
          <p className="text-sm text-slate-400 mt-1 max-w-2xl">
            Manage database-driven content publication (Neon PostgreSQL), real Netlify API deployments, status monitoring, rollbacks, and live HTTP verification with zero simulated states.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className={`px-3 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5 ${
            overview?.dbConnected
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
              : 'bg-amber-500/10 border-amber-500/30 text-amber-300'
          }`}>
            <Database className="w-3.5 h-3.5" />
            {overview?.dbConnected ? 'Neon DB Connected' : 'No DATABASE_URL in Runtime'}
          </div>
          <div className={`px-3 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5 ${
            netlifyConfig?.canUseApi
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
              : netlifyConfig?.canUseBuildHook
                ? 'bg-amber-500/10 border-amber-500/30 text-amber-300'
                : 'bg-slate-800 border-slate-700 text-slate-300'
          }`}>
            <Globe className="w-3.5 h-3.5" />
            {netlifyConfig?.canUseApi
              ? `Netlify API Ready (${netlifyConfig.siteIdMasked})`
              : netlifyConfig?.canUseBuildHook
                ? 'Build Hook Only'
                : 'Netlify Credentials Required'}
          </div>
          <button
            type="button"
            onClick={() => {
              loadOverview();
              if (activeTab === 'history') loadOperations();
              if (activeTab === 'queue') loadQueue();
              if (activeTab === 'netlify') loadNetlifyStatus();
            }}
            className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Inline notification banner */}
      {banner && (
        <div
          className={`rounded-xl px-4 py-3 border flex items-start justify-between gap-3 text-sm ${
            banner.type === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
              : banner.type === 'error'
                ? 'bg-rose-500/10 border-rose-500/30 text-rose-200'
                : 'bg-sky-500/10 border-sky-500/30 text-sky-200'
          }`}
        >
          <div className="flex items-start gap-2">
            {banner.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
            ) : banner.type === 'error' ? (
              <XCircle className="w-4 h-4 mt-0.5 shrink-0" />
            ) : (
              <Info className="w-4 h-4 mt-0.5 shrink-0" />
            )}
            <span>{banner.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="text-xs opacity-70 hover:opacity-100 underline shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-2 border-b border-slate-800 pb-3">
        {(
          [
            { id: 'overview', label: 'Overview & Dependency Map', icon: Layers },
            { id: 'history', label: 'Publication History', icon: History },
            {
              id: 'queue',
              label: `Pending / Scheduled / Failed${(queueSummary.failed || 0) > 0 ? ` (${queueSummary.failed} failed)` : ''}`,
              icon: Clock,
            },
            { id: 'netlify', label: 'Netlify Deployments & Rollback', icon: Rocket },
            { id: 'verify', label: 'Live Website Verification', icon: Activity },
          ] as Array<{ id: HubTab; label: string; icon: any }>
        ).map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`px-3.5 py-2 rounded-lg text-xs font-bold flex items-center gap-2 transition ${
                active
                  ? 'bg-amber-500 text-slate-950 shadow'
                  : 'bg-slate-900 text-slate-300 hover:bg-slate-800 border border-slate-800'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: OVERVIEW & DEPENDENCY MAP */}
      {activeTab === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            {[
              { label: 'CMS Pages Published', value: counts.pagesPublished ?? 0, sub: `${counts.pagesDraft ?? 0} draft · ${counts.pagesScheduled ?? 0} scheduled` },
              { label: 'Bookshop Products Live', value: counts.productsPublished ?? 0, sub: `${counts.productsDraft ?? 0} draft · ${counts.productsScheduled ?? 0} scheduled` },
              { label: 'Projects / Services / Blogs', value: `${counts.projectsPublished ?? 0} / ${counts.servicesPublished ?? 0} / ${counts.blogsPublished ?? 0}`, sub: `${counts.bannersActive ?? 0} active hero banners` },
              { label: 'Failed / Pending Ops', value: `${queueSummary.failed ?? 0} / ${queueSummary.pending ?? 0}`, sub: `${queueSummary.publishedToDb ?? 0} recent DB publishes` },
            ].map((card) => (
              <div key={card.label} className="bg-slate-900 border border-slate-800 rounded-xl p-4">
                <div className="text-xs text-slate-400 font-medium">{card.label}</div>
                <div className="text-2xl font-extrabold text-amber-400 mt-1">{card.value}</div>
                <div className="text-[11px] text-slate-500 mt-1">{card.sub}</div>
              </div>
            ))}
          </div>

          {/* Truthful Architecture Clarification */}
          <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-5 space-y-2">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-amber-400" />
              How Dev &amp; Live Netlify Publishing Works (No Hidden Faking)
            </h3>
            <ul className="text-xs text-slate-300 space-y-1.5 list-disc list-inside">
              <li>
                <strong className="text-amber-300">Database-Driven Content:</strong> Publishing CMS pages, blogs, projects, services, site settings, legal docs, or Digital Bookshop products writes directly to Neon PostgreSQL and serves with <code className="text-amber-200">Cache-Control: no-cache</code> so live visitors see updates immediately without rebuilding Netlify.
              </li>
              <li>
                <strong className="text-amber-300">Visual Site Builder Static Exports:</strong> Deploys exported static files to Netlify preview URLs via the genuine SHA-1 file-digest API, or pushes to verified external WordPress/PHP bridges.
              </li>
              <li>
                <strong className="text-amber-300">Application Source Code:</strong> React/Express code changes made in a development container only appear on the live Netlify site after syncing/pushing to the connected Git repository and completing a successful Netlify build.
              </li>
            </ul>
          </div>

          {/* Dependency Map Table */}
          <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-bold text-white">Complete Publishing Dependency Map</h3>
              {onNavigateTab && (
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => onNavigateTab('cms-pages')}
                    className="text-xs text-amber-400 hover:underline"
                  >
                    Open Page Studio →
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigateTab('sales-hub')}
                    className="text-xs text-amber-400 hover:underline"
                  >
                    Open Bookshop Hub →
                  </button>
                </div>
              )}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-950/70 text-slate-400 uppercase text-[10px]">
                  <tr>
                    <th className="px-4 py-3">Module</th>
                    <th className="px-4 py-3">Publish Type</th>
                    <th className="px-4 py-3">Storage / Target</th>
                    <th className="px-4 py-3">Rebuild Needed?</th>
                    <th className="px-4 py-3">Live Delivery / Cache</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80">
                  {(overview?.dependencyMap || []).map((row: any) => (
                    <tr key={row.module} className="hover:bg-slate-800/30">
                      <td className="px-4 py-3 font-semibold text-white">{row.module}</td>
                      <td className="px-4 py-3 text-slate-300">{row.category}</td>
                      <td className="px-4 py-3 text-slate-400">{row.storage}</td>
                      <td className="px-4 py-3">
                        {row.requiresNetlifyRebuild ? (
                          <span className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30 text-[10px] font-semibold">
                            Netlify Deploy
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[10px] font-semibold">
                            Instant DB Live
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-slate-400">{row.cacheBehavior}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: PUBLICATION HISTORY */}
      {activeTab === 'history' && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-3 bg-slate-900 border border-slate-800 rounded-xl p-4">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 text-slate-500 absolute left-3 top-2.5" />
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by title, slug, or admin email..."
                className="w-full pl-9 pr-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white"
              />
            </div>
            <select
              value={moduleFilter}
              onChange={(e) => setModuleFilter(e.target.value)}
              className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white"
            >
              <option value="ALL">All Modules</option>
              <option value="page">CMS Pages</option>
              <option value="product">Bookshop Products</option>
              <option value="blog">Blog Posts</option>
              <option value="project">Projects</option>
              <option value="service">Services</option>
              <option value="netlify_deploy">Netlify Deploys</option>
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white"
            >
              <option value="ALL">All Statuses</option>
              <option value="PUBLISHED_TO_DATABASE">Published to Database</option>
              <option value="DEPLOYMENT_SUCCESSFUL">Deployment Successful</option>
              <option value="DEPLOYMENT_PENDING">Deployment Pending</option>
              <option value="DEPLOYMENT_FAILED">Deployment Failed</option>
              <option value="DRAFT">Draft</option>
              <option value="SCHEDULED">Scheduled</option>
              <option value="ARCHIVED">Archived</option>
            </select>
            <button
              type="button"
              onClick={loadOperations}
              className="px-3 py-2 rounded-lg bg-amber-500 text-slate-950 text-xs font-bold"
            >
              Apply
            </button>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-950/70 text-slate-400 uppercase text-[10px]">
                <tr>
                  <th className="px-4 py-3">Timestamp</th>
                  <th className="px-4 py-3">Module</th>
                  <th className="px-4 py-3">Item</th>
                  <th className="px-4 py-3">Action</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Performed By</th>
                  <th className="px-4 py-3">Error / Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {operations.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                      No publishing operations recorded yet for this filter. Publish or save any CMS page, service, project, or bookshop product to see real audit entries here.
                    </td>
                  </tr>
                ) : (
                  operations.map((op) => (
                    <tr key={op.id} className="hover:bg-slate-800/30">
                      <td className="px-4 py-3 text-slate-400 whitespace-nowrap">{formatTs(op.createdAt)}</td>
                      <td className="px-4 py-3 uppercase text-[10px] font-bold text-amber-300">{op.moduleType}</td>
                      <td className="px-4 py-3 font-medium text-white">
                        {op.entityTitle}
                        {op.entitySlug && <span className="ml-1.5 text-slate-500">/{op.entitySlug}</span>}
                      </td>
                      <td className="px-4 py-3 text-slate-300">{op.action}</td>
                      <td className="px-4 py-3">{badge(op.status)}</td>
                      <td className="px-4 py-3 text-slate-400">{op.performedBy}</td>
                      <td className="px-4 py-3 text-rose-300 max-w-xs truncate" title={op.errorMessage || ''}>
                        {op.errorMessage ? `${op.errorCode ? `[${op.errorCode}] ` : ''}${op.errorMessage}` : op.netlifyDeployId ? `Deploy: ${op.netlifyDeployId}` : '—'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: PENDING, SCHEDULED & FAILED QUEUE */}
      {activeTab === 'queue' && (
        <div className="space-y-6">
          {/* Failed Operations */}
          <div className="bg-slate-900 border border-rose-500/30 rounded-xl overflow-hidden">
            <div className="px-5 py-3 border-b border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-bold text-rose-300 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4" />
                Failed Publishing Operations ({failedOps.length})
              </h3>
            </div>
            {failedOps.length === 0 ? (
              <div className="p-6 text-xs text-slate-400">No failed publishing operations.</div>
            ) : (
              <div className="divide-y divide-slate-800">
                {failedOps.map((op) => (
                  <div key={op.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <div className="text-xs font-bold text-white flex items-center gap-2">
                        <span className="uppercase text-amber-400">{op.moduleType}</span>
                        <span>{op.entityTitle}</span>
                        {badge(op.status)}
                      </div>
                      <div className="text-xs text-rose-300 mt-1">
                        {op.errorCode ? `[${op.errorCode}] ` : ''}
                        {op.errorMessage || 'Unknown failure'}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-1">
                        {formatTs(op.createdAt)} · by {op.performedBy} · retries: {op.retryCount}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={busyActionKey === `retry:${op.id}`}
                      onClick={() => handleRetryOperation(op.id)}
                      className="px-3 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-rose-200 text-xs font-bold flex items-center gap-1.5 shrink-0"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${busyActionKey === `retry:${op.id}` ? 'animate-spin' : ''}`} />
                      Retry
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Unpublished / Draft / Scheduled Content Queue */}
          <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-3 border-b border-slate-800">
              <h3 className="text-sm font-bold text-white">
                Unpublished Drafts, In-Review &amp; Scheduled Items ({queueItems.length})
              </h3>
            </div>
            {queueItems.length === 0 ? (
              <div className="p-6 text-xs text-slate-400">
                {overview?.dbConnected
                  ? 'All tracked pages, blogs, projects, services, and products are currently published.'
                  : 'Connect Neon PostgreSQL (DATABASE_URL) to inspect draft & scheduled content.'}
              </div>
            ) : (
              <div className="divide-y divide-slate-800">
                {queueItems.map((item) => (
                  <div
                    key={`${item.moduleType}-${item.id}`}
                    className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] font-bold uppercase text-amber-400">{item.moduleType}</span>
                        <span className="text-sm font-semibold text-white">{item.title}</span>
                        {badge(item.status)}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-1">
                        Updated: {formatTs(item.updatedAt)}
                        {item.scheduledFor && ` · Scheduled for: ${formatTs(item.scheduledFor)}`}
                      </div>
                      {item.lastError && (
                        <div className="text-[11px] text-rose-300 mt-1">Last error: {formatErrorText(item.lastError, '')}</div>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={Boolean(busyActionKey)}
                        onClick={() => handleQuickAction(item, 'PUBLISH')}
                        className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold flex items-center gap-1"
                      >
                        <Play className="w-3 h-3" />
                        Publish Now
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(busyActionKey)}
                        onClick={() => handleQuickAction(item, 'ARCHIVE')}
                        className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 text-xs flex items-center gap-1"
                      >
                        <Archive className="w-3 h-3" />
                        Archive
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: NETLIFY DEPLOYMENTS & ROLLBACK */}
      {activeTab === 'netlify' && (
        <div className="space-y-6">
          {!netlifyConfig?.configured && (
            <div className="bg-amber-500/10 border border-amber-500/40 rounded-xl p-5 space-y-2">
              <div className="text-sm font-bold text-amber-300 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4" />
                Netlify API Credentials Required (Zero Simulated Deploys)
              </div>
              <p className="text-xs text-slate-300">
                Add these server-side environment variables in your Netlify Site Settings (never prefix with <code>VITE_</code>):
              </p>
              <div className="grid sm:grid-cols-2 gap-2 text-xs font-mono text-amber-200 pt-1">
                <div className="bg-slate-950/80 border border-slate-800 rounded px-3 py-2">NETLIFY_AUTH_TOKEN</div>
                <div className="bg-slate-950/80 border border-slate-800 rounded px-3 py-2">NETLIFY_SITE_ID</div>
                <div className="bg-slate-950/80 border border-slate-800 rounded px-3 py-2">NETLIFY_BUILD_HOOK_URL (optional)</div>
                <div className="bg-slate-950/80 border border-slate-800 rounded px-3 py-2">NETLIFY_LIVE_URL={netlifyConfig?.liveUrl || 'https://madeccgroup.online'}</div>
              </div>
            </div>
          )}

          {/* Trigger Production Rebuild */}
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Rocket className="w-4 h-4 text-amber-400" />
                Trigger Live Netlify Production Rebuild (Primary Admin Only)
              </h3>
              <a
                href={netlifyConfig?.liveUrl || 'https://madeccgroup.online'}
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs text-amber-400 hover:underline flex items-center gap-1"
              >
                {netlifyConfig?.liveUrl || 'https://madeccgroup.online'}
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
            <div className="grid md:grid-cols-3 gap-3">
              <input
                value={deployTitle}
                onChange={(e) => setDeployTitle(e.target.value)}
                placeholder="Deployment description / release title"
                className="md:col-span-2 px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white"
              />
              <label className="flex items-center gap-2 text-xs text-slate-300 bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={clearCache}
                  onChange={(e) => setClearCache(e.target.checked)}
                  className="accent-amber-500"
                />
                Clear Netlify build cache
              </label>
            </div>
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                disabled={deploying}
                onClick={() => handleTriggerNetlifyDeploy(false)}
                className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 text-xs font-extrabold flex items-center gap-2"
              >
                <Rocket className="w-3.5 h-3.5" />
                {deploying ? 'Submitting to Netlify API...' : 'Trigger Production Rebuild'}
              </button>
              {netlifyConfig?.canUseBuildHook && (
                <button
                  type="button"
                  disabled={deploying}
                  onClick={() => handleTriggerNetlifyDeploy(true)}
                  className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-semibold"
                >
                  Trigger via Build Hook
                </button>
              )}
            </div>
          </div>

          {/* Live Netlify Deploys */}
          {netlifyData?.liveDeploys && netlifyData.liveDeploys.length > 0 && (
            <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
              <div className="px-5 py-3 border-b border-slate-800">
                <h3 className="text-sm font-bold text-white">Live Netlify Deploys (Direct from Netlify API)</h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-950/70 text-slate-400 uppercase text-[10px]">
                    <tr>
                      <th className="px-4 py-3">Deploy ID</th>
                      <th className="px-4 py-3">Title / Branch</th>
                      <th className="px-4 py-3">State</th>
                      <th className="px-4 py-3">Duration</th>
                      <th className="px-4 py-3">Created</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800">
                    {netlifyData.liveDeploys.map((d: any) => (
                      <tr key={d.deployId} className="hover:bg-slate-800/30">
                        <td className="px-4 py-3 font-mono text-[11px] text-amber-300">{String(d.deployId).slice(0, 12)}</td>
                        <td className="px-4 py-3">
                          <div className="text-white font-medium truncate max-w-xs">{d.title}</div>
                          <div className="text-[10px] text-slate-500">
                            {d.branch || 'main'} · {d.context || 'production'}
                          </div>
                          {d.errorMessage && <div className="text-[11px] text-rose-300 mt-0.5">{d.errorMessage}</div>}
                        </td>
                        <td className="px-4 py-3">{badge(d.status)}</td>
                        <td className="px-4 py-3 text-slate-400">{d.deployTimeSeconds ? `${d.deployTimeSeconds}s` : '—'}</td>
                        <td className="px-4 py-3 text-slate-400 whitespace-nowrap">{formatTs(d.createdAt)}</td>
                        <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleSyncDeploy(d.deployId)}
                            className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[11px]"
                          >
                            {syncingDeployId === d.deployId ? 'Syncing...' : 'Sync'}
                          </button>
                          {d.state === 'ready' && (
                            confirmRollbackId === d.deployId ? (
                              <span className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  disabled={rollingBack}
                                  onClick={() => handleConfirmRollback(d.deployId)}
                                  className="px-2 py-1 rounded bg-rose-600 text-white text-[11px] font-bold"
                                >
                                  Confirm Restore
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmRollbackId(null)}
                                  className="px-2 py-1 rounded bg-slate-700 text-[11px]"
                                >
                                  Cancel
                                </button>
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmRollbackId(d.deployId)}
                                className="px-2 py-1 rounded bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-300 text-[11px] inline-flex items-center gap-1"
                              >
                                <RotateCcw className="w-3 h-3" />
                                Rollback
                              </button>
                            )
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Stored Admin Deployment Ledger */}
          <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-3 border-b border-slate-800">
              <h3 className="text-sm font-bold text-white">Recorded Deployment Audit Ledger</h3>
            </div>
            <div className="divide-y divide-slate-800">
              {(netlifyData?.storedDeployments || []).length === 0 ? (
                <div className="p-6 text-xs text-slate-500">No deployments have been triggered from this dashboard yet.</div>
              ) : (
                (netlifyData?.storedDeployments || []).map((dep: any) => (
                  <div key={dep.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2 text-xs font-bold text-white">
                        <span>{dep.title}</span>
                        {badge(dep.status)}
                        <span className="text-[10px] text-slate-500 uppercase">{dep.triggerType}</span>
                      </div>
                      <div className="text-[11px] text-slate-400 mt-1">
                        Triggered by {dep.triggeredBy} · {formatTs(dep.createdAt)}
                        {dep.deployId && ` · ID: ${dep.deployId}`}
                      </div>
                      {dep.logSummary && <div className="text-[11px] text-slate-300 mt-1">{dep.logSummary}</div>}
                      {dep.errorMessage && <div className="text-[11px] text-rose-300 mt-1">{dep.errorMessage}</div>}
                    </div>
                    {dep.deployId && (
                      <button
                        type="button"
                        onClick={() => handleSyncDeploy(dep.deployId)}
                        className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs shrink-0"
                      >
                        {syncingDeployId === dep.deployId ? 'Polling...' : 'Poll Status'}
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: LIVE WEBSITE VERIFICATION */}
      {activeTab === 'verify' && (
        <div className="space-y-4">
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-white">Live Production Endpoint &amp; JSON Integrity Probe</h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Performs real server-side HTTP GET checks strictly against{' '}
                  <span className="text-amber-300 font-mono">{netlifyConfig?.liveUrl || 'https://madeccgroup.online'}</span>{' '}
                  and verifies that <code>/api/*</code> routes return <code>application/json</code> (not HTML).
                </p>
              </div>
              <button
                type="button"
                disabled={verifying}
                onClick={handleVerifyLive}
                className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-extrabold flex items-center gap-2 shrink-0"
              >
                <Activity className={`w-3.5 h-3.5 ${verifying ? 'animate-pulse' : ''}`} />
                {verifying ? 'Checking Live Site...' : 'Run Live Verification'}
              </button>
            </div>

            <div className="flex gap-2">
              <input
                value={customPath}
                onChange={(e) => setCustomPath(e.target.value)}
                placeholder="/api/blogs or /store"
                className="flex-1 px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs font-mono text-white"
              />
              <button
                type="button"
                onClick={() => {
                  const p = customPath.trim();
                  if (!p || !p.startsWith('/') || verifyPaths.includes(p) || verifyPaths.length >= 8) return;
                  setVerifyPaths((prev) => [...prev, p]);
                  setCustomPath('/');
                }}
                className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold"
              >
                Add Path
              </button>
            </div>

            <div className="flex flex-wrap gap-2">
              {verifyPaths.map((p) => (
                <span
                  key={p}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-800 text-xs font-mono text-slate-300"
                >
                  {p}
                  {verifyPaths.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setVerifyPaths((prev) => prev.filter((x) => x !== p))}
                      className="text-slate-500 hover:text-rose-400"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </span>
              ))}
            </div>
          </div>

          {verifyResults && (
            <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-x-auto">
              <div className="px-5 py-3 border-b border-slate-800 text-xs text-slate-400">
                Origin tested: <span className="text-white font-mono">{verifyOrigin}</span>
              </div>
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-950/70 text-slate-400 uppercase text-[10px]">
                  <tr>
                    <th className="px-4 py-3">URL</th>
                    <th className="px-4 py-3">Result</th>
                    <th className="px-4 py-3">HTTP</th>
                    <th className="px-4 py-3">Latency</th>
                    <th className="px-4 py-3">Content-Type</th>
                    <th className="px-4 py-3">Cache-Control</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {verifyResults.map((r) => (
                    <tr key={r.url}>
                      <td className="px-4 py-3 font-mono text-[11px] text-white">{r.url}</td>
                      <td className="px-4 py-3">
                        {r.ok ? (
                          <span className="text-emerald-400 font-bold flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5" /> OK
                          </span>
                        ) : (
                          <span className="text-rose-400 font-bold flex items-center gap-1" title={r.error || ''}>
                            <XCircle className="w-3.5 h-3.5" /> {r.error || 'FAIL'}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 font-mono">{r.httpStatus ?? 'ERR'}</td>
                      <td className="px-4 py-3 text-slate-400">{r.latencyMs} ms</td>
                      <td className="px-4 py-3 text-slate-300 truncate max-w-[200px]">{r.contentType || '—'}</td>
                      <td className="px-4 py-3 text-slate-400 truncate max-w-[200px]">{r.cacheControl || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
