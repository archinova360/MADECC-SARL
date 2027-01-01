import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bell,
  Building2,
  CheckCircle2,
  Copy,
  CreditCard,
  ExternalLink,
  Eye,
  FileText,
  Globe,
  Headphones,
  KeyRound,
  LayoutDashboard,
  Lock,
  Mail,
  MessageSquare,
  Plus,
  RefreshCw,
  Send,
  Shield,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { extractApiError, formatErrorText } from '../lib/formatApiError.ts';

type TabKey =
  | 'overview'
  | 'billing'
  | 'users'
  | 'records'
  | 'branches'
  | 'website'
  | 'enquiries'
  | 'api'
  | 'communications'
  | 'support'
  | 'notifications';

interface QuotaItem {
  used: number;
  limit: number;
  remaining: number;
  pct: number;
  exhausted: boolean;
}

interface TenantSummary {
  id: number;
  name: string;
  slug: string;
  logoUrl?: string;
  planCode: string;
  status: string;
  subscriptionStatus: string;
  subscriptionExpiresAt: string | null;
  isReadOnly: boolean;
  isFlagship: boolean;
  websitePublished: boolean;
  role: string;
}

interface OverviewSnapshot {
  tenantId: number;
  tenantName: string;
  tenantSlug: string;
  tenantEmail: string;
  planCode: string;
  planName: string;
  subscriptionStatus: string;
  isReadOnly: boolean;
  isFlagship: boolean;
  isSuspendedOrExpired: boolean;
  subscriptionExpiresAt: string | null;
  graceEndsAt: string | null;
  daysUntilExpiry: number | null;
  suspendedReason: string | null;
  enabledModules: string[];
  maxFileUploadsMb: number;
  apiRateLimitPerMin: number;
  quotas: {
    users: QuotaItem;
    records: QuotaItem;
    branches: QuotaItem;
    storageGb: QuotaItem;
    apiRequests: QuotaItem;
    emails: QuotaItem;
    whatsappSms: QuotaItem;
    aiCredits: QuotaItem;
  };
}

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

function fmtLimit(val: number): string {
  return val < 0 ? 'Unlimited' : val.toLocaleString();
}

function QuotaBar({ label, quota, unit = '' }: { label: string; quota: QuotaItem; unit?: string }) {
  const pct = quota.limit < 0 ? 12 : Math.min(100, quota.pct);
  const color = quota.exhausted
    ? 'bg-red-500'
    : quota.pct >= 80
      ? 'bg-amber-400'
      : 'bg-emerald-500';
  return (
    <div className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-4">
      <div className="flex items-center justify-between text-xs mb-2">
        <span className="font-semibold text-zinc-200">{label}</span>
        <span className={`font-mono ${quota.exhausted ? 'text-red-400' : 'text-amber-400'}`}>
          {quota.used.toLocaleString()}{unit} / {fmtLimit(quota.limit)}{quota.limit >= 0 ? unit : ''}
        </span>
      </div>
      <div className="h-2 w-full rounded-full bg-zinc-800 overflow-hidden">
        <div className={`h-full transition-all duration-300 ${color}`} style={{ width: `${pct}%` }} />
      </div>
      <div className="mt-1.5 flex items-center justify-between text-[11px] text-zinc-400">
        <span>{quota.limit < 0 ? 'Unlimited plan allocation' : `${quota.remaining.toLocaleString()}${unit} remaining`}</span>
        <span>{quota.limit < 0 ? '∞' : `${quota.pct}%`}</span>
      </div>
    </div>
  );
}

const NEUTRAL_TEMPLATES = [
  { id: 'modern-corporate', label: 'Modern Corporate', desc: 'Balanced hero, crisp cards, executive layout' },
  { id: 'minimal-editorial', label: 'Minimal Editorial', desc: 'Airy typography, calm reading flow, refined contrast' },
  { id: 'bold-industrial', label: 'Bold Industrial', desc: 'High-contrast dark header, strong structural grid' },
  { id: 'clean-academy', label: 'Clean Academy', desc: 'Warm approachable layout ideal for institutions' },
];

export default function TenantPortal({ onNavigate }: { onNavigate?: (path: string) => void }) {
  const [loading, setLoading] = useState(true);
  const [authRequired, setAuthRequired] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [tenants, setTenants] = useState<TenantSummary[]>([]);
  const [activeTenantId, setActiveTenantId] = useState<number | null>(null);
  const [tab, setTab] = useState<TabKey>(() => {
    const p = new URLSearchParams(window.location.search).get('tab');
    return (p as TabKey) || 'overview';
  });

  const [snapshot, setSnapshot] = useState<OverviewSnapshot | null>(null);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [newEnquiries, setNewEnquiries] = useState(0);
  const [paymentConfig, setPaymentConfig] = useState<any>(null);

  // Module datasets
  const [members, setMembers] = useState<any[]>([]);
  const [records, setRecords] = useState<any[]>([]);
  const [branches, setBranches] = useState<any[]>([]);
  const [website, setWebsite] = useState<any | null>(null);
  const [enquiries, setEnquiries] = useState<any[]>([]);
  const [invoices, setInvoices] = useState<any[]>([]);
  const [plans, setPlans] = useState<any[]>([]);
  const [apiKeys, setApiKeys] = useState<any[]>([]);
  const [apiLogs, setApiLogs] = useState<any[]>([]);
  const [tickets, setTickets] = useState<any[]>([]);
  const [notifications, setNotifications] = useState<any[]>([]);
  const [onceSecret, setOnceSecret] = useState<{ keyId: string; secret: string } | null>(null);

  // Forms
  const [inviteForm, setInviteForm] = useState({ email: '', fullName: '', role: 'MEMBER' });
  const [recordForm, setRecordForm] = useState({ recordType: 'CUSTOMER', fullName: '', email: '', phone: '', notes: '' });
  const [branchForm, setBranchForm] = useState({ name: '', city: '', address: '', phone: '', email: '', managerName: '' });
  const [checkoutForm, setCheckoutForm] = useState({
    planCode: 'PROFESSIONAL',
    billingCycle: 'MONTHLY',
    paymentMethod: 'MTN_MOMO',
    paymentReference: '',
    payerPhone: '',
    proofUrl: '',
  });
  const [apiKeyForm, setApiKeyForm] = useState({ name: '', environment: 'production' });
  const [emailForm, setEmailForm] = useState({ to: '', subject: '', message: '' });
  const [supportForm, setSupportForm] = useState({ subject: '', category: 'BILLING', priority: 'NORMAL', message: '' });
  const [servicesDraft, setServicesDraft] = useState('');
  const [faqsDraft, setFaqsDraft] = useState('');

  const showNotice = (type: 'success' | 'error', text: unknown) => {
    const safeText = formatErrorText(text, type === 'error' ? 'Operation failed.' : 'Completed.');
    setBanner({ type, text: safeText });
    setTimeout(() => setBanner((cur) => (cur?.text === safeText ? null : cur)), 6000);
  };

  const navigate = (path: string) => {
    if (onNavigate) onNavigate(path);
    else {
      window.history.pushState({}, '', path);
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
  };

  const loadMyTenants = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/tenant-portal/my-tenants', { credentials: 'include', headers: getAuthHeaders() });
      if (res.status === 401) {
        setAuthRequired(true);
        setLoading(false);
        return;
      }
      if (!res.ok) throw new Error(extractApiError(await res.json().catch(() => ({})), 'Failed to load workspaces'));
      const data = await res.json();
      setAuthRequired(false);
      setTenants(data.tenants || []);
      if (data.tenants?.length > 0 && !activeTenantId) {
        setActiveTenantId(data.tenants[0].id);
      }
    } catch (err: any) {
      setError(formatErrorText(err, 'Failed to load workspaces'));
    } finally {
      setLoading(false);
    }
  }, [activeTenantId]);

  const loadOverview = useCallback(async (tenantId: number) => {
    const res = await fetch(`/api/tenant-portal/${tenantId}/overview`, { credentials: 'include', headers: getAuthHeaders() });
    if (!res.ok) return;
    const data = await res.json();
    setSnapshot(data.snapshot);
    setUnreadNotifications(data.unreadNotifications || 0);
    setNewEnquiries(data.newEnquiries || 0);
    setPaymentConfig(data.paymentConfig || null);
    if (data.snapshot?.planCode) {
      setCheckoutForm((f) => ({ ...f, planCode: data.snapshot.planCode }));
    }
  }, []);

  const loadTabData = useCallback(async (tenantId: number, currentTab: TabKey) => {
    const hdrs = { credentials: 'include' as const, headers: getAuthHeaders() };
    if (currentTab === 'users') {
      const r = await fetch(`/api/tenant-portal/${tenantId}/members`, hdrs);
      if (r.ok) setMembers((await r.json()).members || []);
    } else if (currentTab === 'records') {
      const r = await fetch(`/api/tenant-portal/${tenantId}/records`, hdrs);
      if (r.ok) setRecords((await r.json()).records || []);
    } else if (currentTab === 'branches') {
      const r = await fetch(`/api/tenant-portal/${tenantId}/branches`, hdrs);
      if (r.ok) setBranches((await r.json()).branches || []);
    } else if (currentTab === 'website') {
      const r = await fetch(`/api/tenant-portal/${tenantId}/website`, hdrs);
      if (r.ok) {
        const w = (await r.json()).website;
        setWebsite(w);
        setServicesDraft(
          (w?.services || []).map((s: any) => `${s.title || ''}|${s.description || ''}`).join('\n')
        );
        setFaqsDraft(
          (w?.faqs || []).map((f: any) => `${f.question || ''}|${f.answer || ''}`).join('\n')
        );
      }
    } else if (currentTab === 'enquiries') {
      const r = await fetch(`/api/tenant-portal/${tenantId}/enquiries`, hdrs);
      if (r.ok) setEnquiries((await r.json()).enquiries || []);
    } else if (currentTab === 'billing') {
      const r = await fetch(`/api/tenant-portal/${tenantId}/billing/invoices`, hdrs);
      if (r.ok) {
        const d = await r.json();
        setInvoices(d.invoices || []);
        setPlans(d.plans || []);
        if (d.paymentConfig) setPaymentConfig(d.paymentConfig);
      }
    } else if (currentTab === 'api') {
      const [kr, lr] = await Promise.all([
        fetch(`/api/tenant-portal/${tenantId}/api/keys`, hdrs),
        fetch(`/api/tenant-portal/${tenantId}/api/logs`, hdrs),
      ]);
      if (kr.ok) setApiKeys((await kr.json()).keys || []);
      if (lr.ok) setApiLogs((await lr.json()).logs || []);
    } else if (currentTab === 'support') {
      const r = await fetch(`/api/tenant-portal/${tenantId}/support`, hdrs);
      if (r.ok) setTickets((await r.json()).tickets || []);
    } else if (currentTab === 'notifications') {
      const r = await fetch(`/api/tenant-portal/${tenantId}/notifications`, hdrs);
      if (r.ok) setNotifications((await r.json()).notifications || []);
    }
  }, []);

  useEffect(() => {
    loadMyTenants();
  }, [loadMyTenants]);

  useEffect(() => {
    if (activeTenantId) {
      loadOverview(activeTenantId);
      loadTabData(activeTenantId, tab);
    }
  }, [activeTenantId, tab, loadOverview, loadTabData]);

  const moduleEnabled = (slug: string) => {
    if (!snapshot) return true;
    if (snapshot.isFlagship) return true;
    const always = ['overview', 'billing', 'support', 'notifications'];
    if (always.includes(slug)) return true;
    return snapshot.enabledModules.includes(slug);
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-zinc-950 text-zinc-100 flex items-center justify-center p-6">
        <div className="flex items-center gap-3 text-amber-400">
          <RefreshCw className="w-5 h-5 animate-spin" />
          <span className="font-medium">Loading Tenant Portal...</span>
        </div>
      </div>
    );
  }

  if (authRequired) {
    return (
      <div className="min-h-screen bg-zinc-950 text-zinc-100 flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-2xl border border-amber-500/30 bg-zinc-900 p-8 text-center">
          <Shield className="w-12 h-12 text-amber-400 mx-auto mb-4" />
          <h1 className="text-2xl font-bold text-white mb-2">Tenant Portal Sign-In Required</h1>
          <p className="text-sm text-zinc-400 mb-6">
            Sign in with your verified workspace account to manage your subscription, quotas, team, API credentials, and public website.
          </p>
          <button
            onClick={() => navigate('/login')}
            className="w-full rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 font-bold py-3 transition"
          >
            Sign In to Workspace
          </button>
          <button
            onClick={() => navigate('/')}
            className="mt-3 w-full rounded-xl border border-zinc-700 text-zinc-300 hover:text-white py-2.5 text-sm transition"
          >
            Back to Home
          </button>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen bg-zinc-950 text-zinc-100 flex items-center justify-center p-6">
        <div className="max-w-md rounded-2xl border border-red-500/40 bg-zinc-900 p-6 text-center">
          <AlertTriangle className="w-10 h-10 text-red-400 mx-auto mb-3" />
          <p className="text-red-300 text-sm mb-4">{error}</p>
          <button onClick={loadMyTenants} className="px-5 py-2 rounded-lg bg-amber-500 text-zinc-950 font-semibold text-sm">
            Retry
          </button>
        </div>
      </div>
    );
  }

  if (tenants.length === 0) {
    return (
      <div className="min-h-screen bg-zinc-950 text-zinc-100 flex items-center justify-center p-6">
        <div className="max-w-lg rounded-2xl border border-zinc-800 bg-zinc-900 p-8 text-center">
          <Building2 className="w-12 h-12 text-amber-400 mx-auto mb-4" />
          <h1 className="text-xl font-bold text-white mb-2">No Tenant Workspace Assigned Yet</h1>
          <p className="text-sm text-zinc-400 mb-6">
            Register a new business workspace from our SaaS plans or ask your organization administrator to invite your email.
          </p>
          <button
            onClick={() => navigate('/saas')}
            className="px-6 py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 font-bold text-sm"
          >
            Explore Subscription Plans
          </button>
        </div>
      </div>
    );
  }

  const navItems: Array<{ id: TabKey; label: string; icon: React.ReactNode; mod?: string; badge?: number }> = [
    { id: 'overview', label: 'Overview & Quotas', icon: <LayoutDashboard className="w-4 h-4" /> },
    { id: 'billing', label: 'Billing & Invoices', icon: <CreditCard className="w-4 h-4" /> },
    { id: 'users', label: 'Team & Staff', icon: <Users className="w-4 h-4" />, mod: 'users' },
    { id: 'records', label: 'Records & Clients', icon: <FileText className="w-4 h-4" />, mod: 'records' },
    { id: 'branches', label: 'Branches', icon: <Building2 className="w-4 h-4" />, mod: 'branches' },
    { id: 'website', label: 'Website Builder', icon: <Globe className="w-4 h-4" />, mod: 'website' },
    { id: 'enquiries', label: 'Enquiries', icon: <MessageSquare className="w-4 h-4" />, mod: 'enquiries', badge: newEnquiries },
    { id: 'api', label: 'API Keys & Docs', icon: <KeyRound className="w-4 h-4" />, mod: 'api' },
    { id: 'communications', label: 'Email Center', icon: <Mail className="w-4 h-4" />, mod: 'communications' },
    { id: 'support', label: 'Support', icon: <Headphones className="w-4 h-4" /> },
    { id: 'notifications', label: 'Notifications', icon: <Bell className="w-4 h-4" />, badge: unreadNotifications },
  ];

  const isLockedTab = !moduleEnabled(
    tab === 'users' || tab === 'records' || tab === 'branches' || tab === 'website' || tab === 'enquiries' || tab === 'api' || tab === 'communications'
      ? tab
      : 'overview'
  );

  const handleInviteMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTenantId) return;
    const res = await fetch(`/api/tenant-portal/${activeTenantId}/members`, {
      method: 'POST',
      credentials: 'include',
      headers: getAuthHeaders(),
      body: JSON.stringify(inviteForm),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) return showNotice('error', d.error || 'Could not invite member');
    setInviteForm({ email: '', fullName: '', role: 'MEMBER' });
    showNotice('success', 'Staff invitation sent via SMTP.');
    loadTabData(activeTenantId, 'users');
    loadOverview(activeTenantId);
  };

  const handleCreateRecord = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTenantId) return;
    const res = await fetch(`/api/tenant-portal/${activeTenantId}/records`, {
      method: 'POST',
      credentials: 'include',
      headers: getAuthHeaders(),
      body: JSON.stringify(recordForm),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) return showNotice('error', d.error || 'Failed to add record');
    setRecordForm({ recordType: 'CUSTOMER', fullName: '', email: '', phone: '', notes: '' });
    showNotice('success', 'Record saved.');
    loadTabData(activeTenantId, 'records');
    loadOverview(activeTenantId);
  };

  const handleCreateBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTenantId) return;
    const res = await fetch(`/api/tenant-portal/${activeTenantId}/branches`, {
      method: 'POST',
      credentials: 'include',
      headers: getAuthHeaders(),
      body: JSON.stringify(branchForm),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) return showNotice('error', d.error || 'Failed to add branch');
    setBranchForm({ name: '', city: '', address: '', phone: '', email: '', managerName: '' });
    showNotice('success', 'Branch created.');
    loadTabData(activeTenantId, 'branches');
    loadOverview(activeTenantId);
  };

  const handleSaveWebsite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTenantId || !website) return;
    const parsedServices = servicesDraft
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const [title, description] = line.split('|');
        return { title: (title || '').trim(), description: (description || '').trim() };
      });
    const parsedFaqs = faqsDraft
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const [question, answer] = line.split('|');
        return { question: (question || '').trim(), answer: (answer || '').trim() };
      });

    const res = await fetch(`/api/tenant-portal/${activeTenantId}/website`, {
      method: 'PUT',
      credentials: 'include',
      headers: getAuthHeaders(),
      body: JSON.stringify({ ...website, services: parsedServices, faqs: parsedFaqs }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) return showNotice('error', d.error || 'Failed to save website settings');
    setWebsite(d.website);
    showNotice('success', 'Website configuration saved.');
  };

  const handleTogglePublish = async (published: boolean) => {
    if (!activeTenantId) return;
    const res = await fetch(`/api/tenant-portal/${activeTenantId}/website/publish`, {
      method: 'POST',
      credentials: 'include',
      headers: getAuthHeaders(),
      body: JSON.stringify({ published }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) return showNotice('error', d.error || 'Could not update publishing status');
    setWebsite(d.website);
    showNotice('success', published ? 'Website published live!' : 'Website unpublished.');
    loadOverview(activeTenantId);
  };

  const handleCheckoutSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTenantId) return;
    const res = await fetch(`/api/tenant-portal/${activeTenantId}/billing/checkout`, {
      method: 'POST',
      credentials: 'include',
      headers: getAuthHeaders(),
      body: JSON.stringify(checkoutForm),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) return showNotice('error', d.error || 'Failed to submit payment verification');
    setCheckoutForm((f) => ({ ...f, paymentReference: '', proofUrl: '' }));
    showNotice('success', d.message || 'Payment submitted for verification.');
    loadTabData(activeTenantId, 'billing');
    loadOverview(activeTenantId);
  };

  const handleCreateApiKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTenantId) return;
    const res = await fetch(`/api/tenant-portal/${activeTenantId}/api/keys`, {
      method: 'POST',
      credentials: 'include',
      headers: getAuthHeaders(),
      body: JSON.stringify(apiKeyForm),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) return showNotice('error', d.error || 'Failed to issue API key');
    setOnceSecret({ keyId: d.apiKey.key_id, secret: d.secretOnce });
    setApiKeyForm({ name: '', environment: 'production' });
    loadTabData(activeTenantId, 'api');
  };

  const handleRevokeKey = async (keyId: number) => {
    if (!activeTenantId) return;
    const res = await fetch(`/api/tenant-portal/${activeTenantId}/api/keys/${keyId}`, {
      method: 'DELETE',
      credentials: 'include',
      headers: getAuthHeaders(),
    });
    if (res.ok) {
      showNotice('success', 'API key revoked.');
      loadTabData(activeTenantId, 'api');
    }
  };

  const handleSendEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTenantId) return;
    const res = await fetch(`/api/tenant-portal/${activeTenantId}/communications/send`, {
      method: 'POST',
      credentials: 'include',
      headers: getAuthHeaders(),
      body: JSON.stringify(emailForm),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) return showNotice('error', d.error || 'Failed to send email');
    setEmailForm({ to: '', subject: '', message: '' });
    showNotice('success', 'Branded email sent and logged.');
    loadOverview(activeTenantId);
  };

  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTenantId) return;
    const res = await fetch(`/api/tenant-portal/${activeTenantId}/support`, {
      method: 'POST',
      credentials: 'include',
      headers: getAuthHeaders(),
      body: JSON.stringify(supportForm),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) return showNotice('error', d.error || 'Failed to submit support ticket');
    setSupportForm({ subject: '', category: 'BILLING', priority: 'NORMAL', message: '' });
    showNotice('success', `Ticket ${d.ticket?.ticket_number} submitted.`);
    loadTabData(activeTenantId, 'support');
  };

  const statusTone = (status?: string) => {
    const s = String(status || '').toUpperCase();
    if (s === 'ACTIVE' || s === 'PAID') return 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30';
    if (s === 'GRACE_PERIOD' || s === 'PENDING_APPROVAL' || s === 'PENDING') return 'bg-amber-500/15 text-amber-300 border-amber-500/30';
    return 'bg-red-500/15 text-red-300 border-red-500/30';
  };

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 flex flex-col lg:flex-row">
      {/* Sidebar */}
      <aside className="w-full lg:w-72 border-b lg:border-b-0 lg:border-r border-zinc-800 bg-zinc-950 p-4 flex flex-col gap-4 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="text-[11px] font-mono uppercase tracking-widest text-amber-400">Tenant Workspace</div>
            <h1 className="text-lg font-bold text-white truncate">{snapshot?.tenantName || 'Workspace Portal'}</h1>
          </div>
          <button
            onClick={() => navigate('/')}
            className="text-xs px-2.5 py-1.5 rounded-lg border border-zinc-800 text-zinc-400 hover:text-white"
          >
            Home
          </button>
        </div>

        {tenants.length > 1 && (
          <select
            value={activeTenantId ?? ''}
            onChange={(e) => setActiveTenantId(Number(e.target.value))}
            className="w-full rounded-xl bg-zinc-900 border border-zinc-700 px-3 py-2 text-sm text-white"
          >
            {tenants.map((t) => (
              <option key={t.id} value={t.id}>{t.name} ({t.planCode})</option>
            ))}
          </select>
        )}

        {snapshot && (
          <div className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-3 text-xs space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-zinc-400">Plan</span>
              <span className="font-bold text-amber-400">{snapshot.planCode}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-zinc-400">Status</span>
              <span className={`px-2 py-0.5 rounded-full border text-[10px] font-semibold ${statusTone(snapshot.subscriptionStatus)}`}>
                {snapshot.subscriptionStatus.replace(/_/g, ' ')}
              </span>
            </div>
            {snapshot.subscriptionExpiresAt && (
              <div className="flex items-center justify-between">
                <span className="text-zinc-400">Expires</span>
                <span className="text-zinc-200 font-mono">{snapshot.subscriptionExpiresAt.slice(0, 10)}</span>
              </div>
            )}
          </div>
        )}

        <nav className="flex lg:flex-col gap-1 overflow-x-auto lg:overflow-visible pb-2 lg:pb-0">
          {navItems.map((item) => {
            const unlocked = !item.mod || moduleEnabled(item.mod);
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setTab(item.id)}
                className={`flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-sm font-medium whitespace-nowrap transition ${
                  active
                    ? 'bg-amber-500 text-zinc-950 font-bold'
                    : 'text-zinc-300 hover:bg-zinc-900 hover:text-white'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  {item.icon}
                  <span>{item.label}</span>
                </span>
                <span className="flex items-center gap-1.5">
                  {!unlocked && <Lock className="w-3.5 h-3.5 opacity-60" />}
                  {item.badge && item.badge > 0 ? (
                    <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${active ? 'bg-zinc-950 text-amber-400' : 'bg-amber-500 text-zinc-950'}`}>
                      {item.badge}
                    </span>
                  ) : null}
                </span>
              </button>
            );
          })}
        </nav>

        {snapshot && (
          <a
            href={`/site/${snapshot.tenantSlug}`}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-auto flex items-center justify-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20 py-2.5 text-xs font-semibold transition"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            Open Public Website
          </a>
        )}
      </aside>

      {/* Main Content */}
      <main className="flex-1 p-5 lg:p-8 max-w-6xl w-full mx-auto space-y-6">
        {banner && (
          <div
            className={`rounded-xl border px-4 py-3 text-sm flex items-center justify-between ${
              banner.type === 'success'
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                : 'border-red-500/40 bg-red-500/10 text-red-200'
            }`}
          >
            <span>{banner.text}</span>
            <button onClick={() => setBanner(null)}><X className="w-4 h-4" /></button>
          </div>
        )}

        {snapshot && (snapshot.isSuspendedOrExpired || snapshot.subscriptionStatus === 'GRACE_PERIOD') && (
          <div className="rounded-2xl border border-amber-500/50 bg-amber-500/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
              <div>
                <h2 className="font-bold text-amber-200 text-sm">
                  {snapshot.subscriptionStatus === 'PENDING_APPROVAL'
                    ? 'Awaiting Payment Verification'
                    : snapshot.subscriptionStatus === 'GRACE_PERIOD'
                      ? 'Subscription Expired — Grace Period Active'
                      : `Workspace in ${snapshot.subscriptionStatus.replace(/_/g, ' ')} Mode`}
                </h2>
                <p className="text-xs text-amber-100/80 mt-0.5">
                  All your data is safely preserved. Editing and API calls resume automatically as soon as your renewal payment is verified.
                </p>
              </div>
            </div>
            <button
              onClick={() => setTab('billing')}
              className="shrink-0 px-4 py-2 rounded-xl bg-amber-500 text-zinc-950 font-bold text-xs"
            >
              Renew in Billing
            </button>
          </div>
        )}

        {isLockedTab ? (
          <div className="rounded-2xl border border-zinc-800 bg-zinc-900 p-10 text-center space-y-4">
            <Lock className="w-10 h-10 text-amber-400 mx-auto" />
            <h2 className="text-xl font-bold text-white">Module Locked on Current Plan</h2>
            <p className="text-sm text-zinc-400 max-w-md mx-auto">
              This feature is not included in your current <strong>{snapshot?.planName}</strong> subscription. Upgrade your plan in Billing to unlock it immediately after verification.
            </p>
            <button
              onClick={() => setTab('billing')}
              className="px-6 py-2.5 rounded-xl bg-amber-500 text-zinc-950 font-bold text-sm"
            >
              View Upgrade Plans
            </button>
          </div>
        ) : null}

        {/* OVERVIEW */}
        {!isLockedTab && tab === 'overview' && snapshot && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="text-2xl font-bold text-white">Workspace Overview & Live Quotas</h2>
                <p className="text-sm text-zinc-400">Real-time subscription consumption enforced directly by the backend.</p>
              </div>
              <button
                onClick={() => activeTenantId && loadOverview(activeTenantId)}
                className="flex items-center gap-2 px-4 py-2 rounded-xl border border-zinc-700 text-xs text-zinc-200 hover:bg-zinc-900"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Refresh Usage
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              <QuotaBar label="Staff & User Accounts" quota={snapshot.quotas.users} />
              <QuotaBar label="Customer / Student Records" quota={snapshot.quotas.records} />
              <QuotaBar label="Branches & Locations" quota={snapshot.quotas.branches} />
              <QuotaBar label="Monthly API Requests" quota={snapshot.quotas.apiRequests} />
              <QuotaBar label="Monthly Branded Emails" quota={snapshot.quotas.emails} />
              <QuotaBar label="Storage Capacity" quota={snapshot.quotas.storageGb} unit=" GB" />
              <QuotaBar label="SMS / WhatsApp Quota" quota={snapshot.quotas.whatsappSms} />
              <QuotaBar label="AI Engineering Credits" quota={snapshot.quotas.aiCredits} />
            </div>

            <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-5">
              <h3 className="text-sm font-bold text-white mb-3 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-400" /> Enabled Modules on {snapshot.planName}
              </h3>
              <div className="flex flex-wrap gap-2">
                {snapshot.enabledModules.map((m) => (
                  <span key={m} className="px-3 py-1 rounded-full bg-zinc-800 border border-zinc-700 text-xs text-zinc-200 uppercase font-mono">
                    {m}
                  </span>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* BILLING */}
        {tab === 'billing' && (
          <div className="space-y-6">
            <h2 className="text-2xl font-bold text-white">Subscription, Renewals & Invoices</h2>
            {paymentConfig && (
              <div className="rounded-2xl border border-amber-500/30 bg-zinc-900 p-5 grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                <div>
                  <div className="font-bold text-amber-400 mb-1">MTN Mobile Money</div>
                  {(paymentConfig.momoNumbers || []).map((n: string) => <div key={n} className="font-mono text-zinc-200">{n}</div>)}
                </div>
                <div>
                  <div className="font-bold text-amber-400 mb-1">Orange Money</div>
                  {(paymentConfig.orangeMoneyNumbers || []).map((n: string) => <div key={n} className="font-mono text-zinc-200">{n}</div>)}
                </div>
                <div>
                  <div className="font-bold text-amber-400 mb-1">Bank Transfer</div>
                  <div className="text-zinc-200">{paymentConfig.bankAccount?.bankName}</div>
                  <div className="font-mono text-zinc-400">{paymentConfig.bankAccount?.accountNumber}</div>
                </div>
              </div>
            )}

            <form onSubmit={handleCheckoutSubmit} className="rounded-2xl border border-zinc-800 bg-zinc-900 p-6 space-y-4">
              <h3 className="text-base font-bold text-white">Submit Renewal / Upgrade Payment Proof</h3>
              <p className="text-xs text-zinc-400">Subscriptions activate only after verified payment confirmation (automatic webhook or admin review).</p>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <select
                  value={checkoutForm.planCode}
                  onChange={(e) => setCheckoutForm({ ...checkoutForm, planCode: e.target.value })}
                  className="rounded-xl bg-zinc-950 border border-zinc-700 px-3 py-2.5 text-sm text-white"
                >
                  {plans.map((p) => (
                    <option key={p.code} value={p.code}>
                      {p.name} — {Number(checkoutForm.billingCycle === 'ANNUAL' ? p.annual_price : p.monthly_price).toLocaleString()} {p.currency}
                    </option>
                  ))}
                </select>
                <select
                  value={checkoutForm.billingCycle}
                  onChange={(e) => setCheckoutForm({ ...checkoutForm, billingCycle: e.target.value })}
                  className="rounded-xl bg-zinc-950 border border-zinc-700 px-3 py-2.5 text-sm text-white"
                >
                  <option value="MONTHLY">Monthly Cycle</option>
                  <option value="ANNUAL">Annual Cycle (Save 2 Months)</option>
                </select>
                <select
                  value={checkoutForm.paymentMethod}
                  onChange={(e) => setCheckoutForm({ ...checkoutForm, paymentMethod: e.target.value })}
                  className="rounded-xl bg-zinc-950 border border-zinc-700 px-3 py-2.5 text-sm text-white"
                >
                  <option value="MTN_MOMO">MTN MoMo</option>
                  <option value="ORANGE_MONEY">Orange Money</option>
                  <option value="BANK_TRANSFER">Bank Transfer</option>
                </select>
                <input
                  required
                  placeholder="Transaction / Receipt Reference"
                  value={checkoutForm.paymentReference}
                  onChange={(e) => setCheckoutForm({ ...checkoutForm, paymentReference: e.target.value })}
                  className="rounded-xl bg-zinc-950 border border-zinc-700 px-3 py-2.5 text-sm text-white"
                />
                <input
                  placeholder="Sender Phone Number"
                  value={checkoutForm.payerPhone}
                  onChange={(e) => setCheckoutForm({ ...checkoutForm, payerPhone: e.target.value })}
                  className="rounded-xl bg-zinc-950 border border-zinc-700 px-3 py-2.5 text-sm text-white"
                />
                <input
                  placeholder="Receipt Screenshot URL (optional)"
                  value={checkoutForm.proofUrl}
                  onChange={(e) => setCheckoutForm({ ...checkoutForm, proofUrl: e.target.value })}
                  className="rounded-xl bg-zinc-950 border border-zinc-700 px-3 py-2.5 text-sm text-white"
                />
              </div>
              <button type="submit" className="px-6 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 font-bold text-sm">
                Submit for Verification
              </button>
            </form>

            <div className="rounded-2xl border border-zinc-800 bg-zinc-900 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-zinc-800 text-zinc-400 uppercase font-mono">
                  <tr>
                    <th className="p-3">Invoice</th>
                    <th className="p-3">Plan</th>
                    <th className="p-3">Amount</th>
                    <th className="p-3">Method / Ref</th>
                    <th className="p-3">Status</th>
                    <th className="p-3">Period End</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/70">
                  {invoices.map((inv) => (
                    <tr key={inv.id}>
                      <td className="p-3 font-mono text-white">{inv.invoice_number}</td>
                      <td className="p-3">{inv.plan_code} ({inv.billing_cycle})</td>
                      <td className="p-3 font-semibold">{Number(inv.amount).toLocaleString()} {inv.currency}</td>
                      <td className="p-3 text-zinc-400">{inv.payment_method} {inv.payment_reference ? `• ${inv.payment_reference}` : ''}</td>
                      <td className="p-3"><span className={`px-2 py-0.5 rounded-full border text-[10px] font-bold ${statusTone(inv.status)}`}>{inv.status}</span></td>
                      <td className="p-3 font-mono text-zinc-400">{inv.period_end ? String(inv.period_end).slice(0, 10) : '—'}</td>
                    </tr>
                  ))}
                  {invoices.length === 0 && <tr><td colSpan={6} className="p-6 text-center text-zinc-500">No invoices yet.</td></tr>}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TEAM & STAFF */}
        {!isLockedTab && tab === 'users' && (
          <div className="space-y-6">
            <h2 className="text-2xl font-bold text-white">Team & Staff Accounts</h2>
            <form onSubmit={handleInviteMember} className="rounded-2xl border border-zinc-800 bg-zinc-900 p-5 grid grid-cols-1 md:grid-cols-4 gap-3">
              <input required placeholder="Full Name" value={inviteForm.fullName} onChange={(e) => setInviteForm({ ...inviteForm, fullName: e.target.value })} className="rounded-xl bg-zinc-950 border border-zinc-700 px-3 py-2 text-sm text-white" />
              <input required type="email" placeholder="Staff Email" value={inviteForm.email} onChange={(e) => setInviteForm({ ...inviteForm, email: e.target.value })} className="rounded-xl bg-zinc-950 border border-zinc-700 px-3 py-2 text-sm text-white" />
              <select value={inviteForm.role} onChange={(e) => setInviteForm({ ...inviteForm, role: e.target.value })} className="rounded-xl bg-zinc-950 border border-zinc-700 px-3 py-2 text-sm text-white">
                <option value="ADMIN">Admin</option>
                <option value="MANAGER">Manager</option>
                <option value="EDITOR">Editor</option>
                <option value="MEMBER">Member</option>
              </select>
              <button type="submit" className="rounded-xl bg-amber-500 text-zinc-950 font-bold text-sm px-4 py-2 flex items-center justify-center gap-2">
                <Plus className="w-4 h-4" /> Invite Staff
              </button>
            </form>
            <div className="rounded-2xl border border-zinc-800 bg-zinc-900 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-zinc-800 text-zinc-400 uppercase font-mono">
                  <tr><th className="p-3">Name</th><th className="p-3">Email</th><th className="p-3">Role</th><th className="p-3">Status</th><th className="p-3"></th></tr>
                </thead>
                <tbody className="divide-y divide-zinc-800">
                  {members.map((m) => (
                    <tr key={m.id}>
                      <td className="p-3 font-medium text-white">{m.full_name || '—'}</td>
                      <td className="p-3 text-zinc-300">{m.email}</td>
                      <td className="p-3 font-mono text-amber-400">{m.role}</td>
                      <td className="p-3">{m.status}</td>
                      <td className="p-3 text-right">
                        {m.role !== 'OWNER' && (
                          <button
                            onClick={async () => {
                              await fetch(`/api/tenant-portal/${activeTenantId}/members/${m.id}`, { method: 'DELETE', credentials: 'include', headers: getAuthHeaders() });
                              if (activeTenantId) { loadTabData(activeTenantId, 'users'); loadOverview(activeTenantId); }
                            }}
                            className="text-red-400 hover:text-red-300"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* RECORDS */}
        {!isLockedTab && tab === 'records' && (
          <div className="space-y-6">
            <h2 className="text-2xl font-bold text-white">Customer / Student Records</h2>
            <form onSubmit={handleCreateRecord} className="rounded-2xl border border-zinc-800 bg-zinc-900 p-5 grid grid-cols-1 md:grid-cols-5 gap-3">
              <select value={recordForm.recordType} onChange={(e) => setRecordForm({ ...recordForm, recordType: e.target.value })} className="rounded-xl bg-zinc-950 border border-zinc-700 px-3 py-2 text-sm text-white">
                <option value="CUSTOMER">Customer</option>
                <option value="STUDENT">Student</option>
                <option value="CLIENT">Client</option>
                <option value="VENDOR">Vendor</option>
              </select>
              <input required placeholder="Full Name" value={recordForm.fullName} onChange={(e) => setRecordForm({ ...recordForm, fullName: e.target.value })} className="rounded-xl bg-zinc-950 border border-zinc-700 px-3 py-2 text-sm text-white" />
              <input placeholder="Email" value={recordForm.email} onChange={(e) => setRecordForm({ ...recordForm, email: e.target.value })} className="rounded-xl bg-zinc-950 border border-zinc-700 px-3 py-2 text-sm text-white" />
              <input placeholder="Phone" value={recordForm.phone} onChange={(e) => setRecordForm({ ...recordForm, phone: e.target.value })} className="rounded-xl bg-zinc-950 border border-zinc-700 px-3 py-2 text-sm text-white" />
              <button type="submit" className="rounded-xl bg-amber-500 text-zinc-950 font-bold text-sm px-4 py-2">Add Record</button>
            </form>
            <div className="rounded-2xl border border-zinc-800 bg-zinc-900 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-zinc-800 text-zinc-400 uppercase font-mono">
                  <tr><th className="p-3">Ref</th><th className="p-3">Type</th><th className="p-3">Name</th><th className="p-3">Email / Phone</th><th className="p-3">Status</th></tr>
                </thead>
                <tbody className="divide-y divide-zinc-800">
                  {records.map((r) => (
                    <tr key={r.id}>
                      <td className="p-3 font-mono text-zinc-400">{r.reference_code}</td>
                      <td className="p-3 text-amber-400 font-mono">{r.record_type}</td>
                      <td className="p-3 font-medium text-white">{r.full_name}</td>
                      <td className="p-3 text-zinc-300">{r.email} {r.phone ? `• ${r.phone}` : ''}</td>
                      <td className="p-3">{r.status}</td>
                    </tr>
                  ))}
                  {records.length === 0 && <tr><td colSpan={5} className="p-6 text-center text-zinc-500">No records stored yet.</td></tr>}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* BRANCHES */}
        {!isLockedTab && tab === 'branches' && (
          <div className="space-y-6">
            <h2 className="text-2xl font-bold text-white">Branches & Departments</h2>
            <form onSubmit={handleCreateBranch} className="rounded-2xl border border-zinc-800 bg-zinc-900 p-5 grid grid-cols-1 md:grid-cols-4 gap-3">
              <input required placeholder="Branch Name" value={branchForm.name} onChange={(e) => setBranchForm({ ...branchForm, name: e.target.value })} className="rounded-xl bg-zinc-950 border border-zinc-700 px-3 py-2 text-sm text-white" />
              <input placeholder="City" value={branchForm.city} onChange={(e) => setBranchForm({ ...branchForm, city: e.target.value })} className="rounded-xl bg-zinc-950 border border-zinc-700 px-3 py-2 text-sm text-white" />
              <input placeholder="Manager Name" value={branchForm.managerName} onChange={(e) => setBranchForm({ ...branchForm, managerName: e.target.value })} className="rounded-xl bg-zinc-950 border border-zinc-700 px-3 py-2 text-sm text-white" />
              <button type="submit" className="rounded-xl bg-amber-500 text-zinc-950 font-bold text-sm px-4 py-2">Add Branch</button>
            </form>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {branches.map((b) => (
                <div key={b.id} className="rounded-2xl border border-zinc-800 bg-zinc-900 p-4 flex justify-between items-start">
                  <div>
                    <div className="font-bold text-white">{b.name}</div>
                    <div className="text-xs text-zinc-400">{b.city} {b.address ? `• ${b.address}` : ''}</div>
                    {b.manager_name && <div className="text-xs text-amber-400 mt-1">Manager: {b.manager_name}</div>}
                  </div>
                  <button
                    onClick={async () => {
                      await fetch(`/api/tenant-portal/${activeTenantId}/branches/${b.id}`, { method: 'DELETE', credentials: 'include', headers: getAuthHeaders() });
                      if (activeTenantId) { loadTabData(activeTenantId, 'branches'); loadOverview(activeTenantId); }
                    }}
                    className="text-red-400"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* INDEPENDENT WHITE-LABEL WEBSITE BUILDER */}
        {!isLockedTab && tab === 'website' && website && (
          <form onSubmit={handleSaveWebsite} className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-2xl font-bold text-white">Independent Public Website Builder</h2>
                <p className="text-xs text-zinc-400">Your branding, content, SEO, and domain are 100% isolated from other tenants.</p>
              </div>
              <div className="flex items-center gap-2">
                <a
                  href={`/site/${website.slug}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-4 py-2 rounded-xl border border-zinc-700 text-xs font-semibold flex items-center gap-1.5 hover:bg-zinc-900"
                >
                  <Eye className="w-3.5 h-3.5" /> Preview
                </a>
                <button
                  type="button"
                  onClick={() => handleTogglePublish(!website.published)}
                  className={`px-4 py-2 rounded-xl text-xs font-bold ${website.published ? 'bg-zinc-800 text-zinc-200 border border-zinc-600' : 'bg-emerald-500 text-zinc-950'}`}
                >
                  {website.published ? 'Unpublish' : 'Publish Live'}
                </button>
                <button type="submit" className="px-5 py-2 rounded-xl bg-amber-500 text-zinc-950 font-bold text-xs">
                  Save Changes
                </button>
              </div>
            </div>

            <div className="rounded-2xl border border-zinc-800 bg-zinc-900 p-6 grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs text-zinc-400 mb-1">Business / Institution Name</label>
                <input value={website.businessName} onChange={(e) => setWebsite({ ...website, businessName: e.target.value })} className="w-full rounded-xl bg-zinc-950 border border-zinc-700 px-3 py-2 text-sm text-white" />
              </div>
              <div>
                <label className="block text-xs text-zinc-400 mb-1">Tagline</label>
                <input value={website.tagline} onChange={(e) => setWebsite({ ...website, tagline: e.target.value })} className="w-full rounded-xl bg-zinc-950 border border-zinc-700 px-3 py-2 text-sm text-white" />
              </div>
              <div>
                <label className="block text-xs text-zinc-400 mb-1">Logo URL</label>
                <input value={website.logoUrl} onChange={(e) => setWebsite({ ...website, logoUrl: e.target.value })} className="w-full rounded-xl bg-zinc-950 border border-zinc-700 px-3 py-2 text-sm text-white" placeholder="https://..." />
              </div>
              <div>
                <label className="block text-xs text-zinc-400 mb-1">Starter Template</label>
                <select value={website.themeTemplate} onChange={(e) => setWebsite({ ...website, themeTemplate: e.target.value })} className="w-full rounded-xl bg-zinc-950 border border-zinc-700 px-3 py-2 text-sm text-white">
                  {NEUTRAL_TEMPLATES.map((t) => <option key={t.id} value={t.id}>{t.label} — {t.desc}</option>)}
                </select>
              </div>
              <div className="flex gap-3">
                <div className="flex-1">
                  <label className="block text-xs text-zinc-400 mb-1">Primary Color</label>
                  <input type="color" value={website.primaryColor} onChange={(e) => setWebsite({ ...website, primaryColor: e.target.value })} className="w-full h-10 rounded-lg bg-zinc-950 border border-zinc-700" />
                </div>
                <div className="flex-1">
                  <label className="block text-xs text-zinc-400 mb-1">Accent Color</label>
                  <input type="color" value={website.secondaryColor} onChange={(e) => setWebsite({ ...website, secondaryColor: e.target.value })} className="w-full h-10 rounded-lg bg-zinc-950 border border-zinc-700" />
                </div>
              </div>
              <div>
                <label className="block text-xs text-zinc-400 mb-1">Custom Domain</label>
                <input value={website.customDomain} onChange={(e) => setWebsite({ ...website, customDomain: e.target.value })} placeholder="www.yourcompany.com" className="w-full rounded-xl bg-zinc-950 border border-zinc-700 px-3 py-2 text-sm text-white" />
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs text-zinc-400 mb-1">Hero Headline</label>
                <input value={website.heroTitle} onChange={(e) => setWebsite({ ...website, heroTitle: e.target.value })} className="w-full rounded-xl bg-zinc-950 border border-zinc-700 px-3 py-2 text-sm text-white" />
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs text-zinc-400 mb-1">Hero Subtitle</label>
                <textarea rows={2} value={website.heroSubtitle} onChange={(e) => setWebsite({ ...website, heroSubtitle: e.target.value })} className="w-full rounded-xl bg-zinc-950 border border-zinc-700 px-3 py-2 text-sm text-white" />
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs text-zinc-400 mb-1">About Us Content</label>
                <textarea rows={4} value={website.aboutContent} onChange={(e) => setWebsite({ ...website, aboutContent: e.target.value })} className="w-full rounded-xl bg-zinc-950 border border-zinc-700 px-3 py-2 text-sm text-white" />
              </div>
              <div>
                <label className="block text-xs text-zinc-400 mb-1">Services (one per line: Title|Description)</label>
                <textarea rows={4} value={servicesDraft} onChange={(e) => setServicesDraft(e.target.value)} className="w-full rounded-xl bg-zinc-950 border border-zinc-700 px-3 py-2 text-xs font-mono text-white" />
              </div>
              <div>
                <label className="block text-xs text-zinc-400 mb-1">FAQs (one per line: Question|Answer)</label>
                <textarea rows={4} value={faqsDraft} onChange={(e) => setFaqsDraft(e.target.value)} className="w-full rounded-xl bg-zinc-950 border border-zinc-700 px-3 py-2 text-xs font-mono text-white" />
              </div>
              <div>
                <label className="block text-xs text-zinc-400 mb-1">Contact Email</label>
                <input value={website.contactEmail} onChange={(e) => setWebsite({ ...website, contactEmail: e.target.value })} className="w-full rounded-xl bg-zinc-950 border border-zinc-700 px-3 py-2 text-sm text-white" />
              </div>
              <div>
                <label className="block text-xs text-zinc-400 mb-1">Contact Phone</label>
                <input value={website.contactPhone} onChange={(e) => setWebsite({ ...website, contactPhone: e.target.value })} className="w-full rounded-xl bg-zinc-950 border border-zinc-700 px-3 py-2 text-sm text-white" />
              </div>
              <div>
                <label className="block text-xs text-zinc-400 mb-1">SEO Title</label>
                <input value={website.seoTitle} onChange={(e) => setWebsite({ ...website, seoTitle: e.target.value })} className="w-full rounded-xl bg-zinc-950 border border-zinc-700 px-3 py-2 text-sm text-white" />
              </div>
              <div>
                <label className="block text-xs text-zinc-400 mb-1">Google AdSense Publisher ID (Optional)</label>
                <input value={website.adsensePublisherId} onChange={(e) => setWebsite({ ...website, adsensePublisherId: e.target.value })} placeholder="ca-pub-..." className="w-full rounded-xl bg-zinc-950 border border-zinc-700 px-3 py-2 text-sm text-white font-mono" />
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs text-zinc-400 mb-1">SEO Meta Description</label>
                <input value={website.seoDescription} onChange={(e) => setWebsite({ ...website, seoDescription: e.target.value })} className="w-full rounded-xl bg-zinc-950 border border-zinc-700 px-3 py-2 text-sm text-white" />
              </div>
              <div className="md:col-span-2 flex items-center gap-3 pt-2">
                <input
                  id="maint-toggle"
                  type="checkbox"
                  checked={Boolean(website.maintenanceMode)}
                  onChange={(e) => setWebsite({ ...website, maintenanceMode: e.target.checked })}
                />
                <label htmlFor="maint-toggle" className="text-sm text-zinc-200">Enable Maintenance Mode (temporarily pauses public access)</label>
              </div>
            </div>
          </form>
        )}

        {/* ENQUIRIES */}
        {!isLockedTab && tab === 'enquiries' && (
          <div className="space-y-4">
            <h2 className="text-2xl font-bold text-white">Website Contact Enquiries</h2>
            {enquiries.map((q) => (
              <div key={q.id} className="rounded-2xl border border-zinc-800 bg-zinc-900 p-5 space-y-2">
                <div className="flex flex-wrap justify-between gap-2">
                  <div className="font-bold text-white">{q.subject}</div>
                  <span className="text-xs font-mono text-amber-400">{q.status}</span>
                </div>
                <div className="text-xs text-zinc-400">{q.sender_name} &lt;{q.sender_email}&gt; {q.sender_phone ? `• ${q.sender_phone}` : ''}</div>
                <p className="text-sm text-zinc-200 whitespace-pre-line">{q.message}</p>
              </div>
            ))}
            {enquiries.length === 0 && <div className="rounded-2xl border border-zinc-800 bg-zinc-900 p-8 text-center text-zinc-500 text-sm">No website enquiries received yet.</div>}
          </div>
        )}

        {/* API KEYS & DOCS */}
        {!isLockedTab && tab === 'api' && (
          <div className="space-y-6">
            <h2 className="text-2xl font-bold text-white">API Keys, Quotas & Integration Docs</h2>
            {onceSecret && (
              <div className="rounded-2xl border border-emerald-500/50 bg-emerald-500/10 p-5 space-y-2">
                <div className="text-sm font-bold text-emerald-300">Copy Your New API Secret (Shown Once Only)</div>
                <div className="font-mono text-xs bg-zinc-950 p-3 rounded-lg flex items-center justify-between gap-2 break-all">
                  <span>{onceSecret.secret}</span>
                  <button
                    type="button"
                    onClick={() => navigator.clipboard?.writeText(onceSecret.secret)}
                    className="shrink-0 text-emerald-400 hover:text-emerald-200"
                  >
                    <Copy className="w-4 h-4" />
                  </button>
                </div>
                <button onClick={() => setOnceSecret(null)} className="text-xs text-zinc-300 underline">Dismiss</button>
              </div>
            )}
            <form onSubmit={handleCreateApiKey} className="rounded-2xl border border-zinc-800 bg-zinc-900 p-5 flex flex-wrap gap-3">
              <input required placeholder="Key label (e.g. ERP Production)" value={apiKeyForm.name} onChange={(e) => setApiKeyForm({ ...apiKeyForm, name: e.target.value })} className="flex-1 min-w-[200px] rounded-xl bg-zinc-950 border border-zinc-700 px-3 py-2 text-sm text-white" />
              <select value={apiKeyForm.environment} onChange={(e) => setApiKeyForm({ ...apiKeyForm, environment: e.target.value })} className="rounded-xl bg-zinc-950 border border-zinc-700 px-3 py-2 text-sm text-white">
                <option value="production">Production</option>
                <option value="sandbox">Sandbox</option>
              </select>
              <button type="submit" className="rounded-xl bg-amber-500 text-zinc-950 font-bold text-sm px-5 py-2">Generate API Key</button>
            </form>

            <div className="rounded-2xl border border-zinc-800 bg-zinc-900 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-zinc-800 text-zinc-400 font-mono uppercase">
                  <tr><th className="p-3">Label</th><th className="p-3">Key ID</th><th className="p-3">Rate / Quota</th><th className="p-3">Status</th><th className="p-3"></th></tr>
                </thead>
                <tbody className="divide-y divide-zinc-800">
                  {apiKeys.map((k) => (
                    <tr key={k.id}>
                      <td className="p-3 font-medium text-white">{k.name}</td>
                      <td className="p-3 font-mono text-zinc-300">{k.key_id}</td>
                      <td className="p-3 text-zinc-400">{k.rate_limit_per_minute}/min • {fmtLimit(k.monthly_quota)}/mo</td>
                      <td className="p-3">{k.status}</td>
                      <td className="p-3 text-right">
                        {k.status === 'ACTIVE' && (
                          <button onClick={() => handleRevokeKey(k.id)} className="text-red-400 hover:underline">Revoke</button>
                        )}
                      </td>
                    </tr>
                  ))}
                  {apiKeys.length === 0 && <tr><td colSpan={5} className="p-6 text-center text-zinc-500">No API keys issued yet.</td></tr>}
                </tbody>
              </table>
            </div>

            <div className="rounded-2xl border border-zinc-800 bg-zinc-900 p-5 space-y-2">
              <div className="text-sm font-bold text-white flex items-center gap-2"><Activity className="w-4 h-4 text-amber-400" /> Quick Integration Example</div>
              <pre className="rounded-xl bg-zinc-950 p-4 text-xs font-mono text-emerald-300 overflow-x-auto">
{`curl -X GET "${window.location.origin}/api/v1/costs/materials" \\
  -H "X-API-Key: <YOUR_SECRET_API_KEY>"`}
              </pre>
            </div>

            {apiLogs.length > 0 && (
              <div className="rounded-2xl border border-zinc-800 bg-zinc-900 p-5">
                <h3 className="text-sm font-bold text-white mb-3">Recent API Request Logs</h3>
                <div className="space-y-1.5 text-xs font-mono">
                  {apiLogs.slice(0, 15).map((l) => (
                    <div key={l.id} className="flex justify-between text-zinc-400">
                      <span>{l.method} {l.endpoint}</span>
                      <span>{l.status_code} • {l.latency_ms}ms</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* COMMUNICATIONS */}
        {!isLockedTab && tab === 'communications' && (
          <form onSubmit={handleSendEmail} className="rounded-2xl border border-zinc-800 bg-zinc-900 p-6 space-y-4">
            <h2 className="text-xl font-bold text-white">Send Tenant-Branded Email (SMTP)</h2>
            <input required type="email" placeholder="Recipient email" value={emailForm.to} onChange={(e) => setEmailForm({ ...emailForm, to: e.target.value })} className="w-full rounded-xl bg-zinc-950 border border-zinc-700 px-3 py-2.5 text-sm text-white" />
            <input required placeholder="Subject" value={emailForm.subject} onChange={(e) => setEmailForm({ ...emailForm, subject: e.target.value })} className="w-full rounded-xl bg-zinc-950 border border-zinc-700 px-3 py-2.5 text-sm text-white" />
            <textarea required rows={5} placeholder="Message content..." value={emailForm.message} onChange={(e) => setEmailForm({ ...emailForm, message: e.target.value })} className="w-full rounded-xl bg-zinc-950 border border-zinc-700 px-3 py-2.5 text-sm text-white" />
            <button type="submit" className="px-6 py-2.5 rounded-xl bg-amber-500 text-zinc-950 font-bold text-sm flex items-center gap-2">
              <Send className="w-4 h-4" /> Send Email
            </button>
          </form>
        )}

        {/* SUPPORT */}
        {tab === 'support' && (
          <div className="space-y-6">
            <h2 className="text-2xl font-bold text-white">Support & Assistance</h2>
            <form onSubmit={handleCreateTicket} className="rounded-2xl border border-zinc-800 bg-zinc-900 p-5 space-y-3">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <input required placeholder="Subject" value={supportForm.subject} onChange={(e) => setSupportForm({ ...supportForm, subject: e.target.value })} className="md:col-span-2 rounded-xl bg-zinc-950 border border-zinc-700 px-3 py-2 text-sm text-white" />
                <select value={supportForm.priority} onChange={(e) => setSupportForm({ ...supportForm, priority: e.target.value })} className="rounded-xl bg-zinc-950 border border-zinc-700 px-3 py-2 text-sm text-white">
                  <option value="NORMAL">Normal</option>
                  <option value="HIGH">High</option>
                  <option value="URGENT">Urgent</option>
                </select>
              </div>
              <textarea required rows={3} placeholder="Describe how we can help..." value={supportForm.message} onChange={(e) => setSupportForm({ ...supportForm, message: e.target.value })} className="w-full rounded-xl bg-zinc-950 border border-zinc-700 px-3 py-2 text-sm text-white" />
              <button type="submit" className="px-5 py-2 rounded-xl bg-amber-500 text-zinc-950 font-bold text-sm">Submit Support Ticket</button>
            </form>
            <div className="space-y-3">
              {tickets.map((t) => (
                <div key={t.id} className="rounded-2xl border border-zinc-800 bg-zinc-900 p-4 space-y-2">
                  <div className="flex justify-between text-xs">
                    <span className="font-mono text-amber-400">{t.ticket_number}</span>
                    <span className="font-semibold text-zinc-300">{t.status}</span>
                  </div>
                  <div className="font-bold text-white">{t.subject}</div>
                  <p className="text-sm text-zinc-300">{t.message}</p>
                  {t.admin_reply && (
                    <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-200">
                      <strong>Support Reply:</strong> {t.admin_reply}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* NOTIFICATIONS */}
        {tab === 'notifications' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-2xl font-bold text-white">Notifications & Alerts</h2>
              <button
                onClick={async () => {
                  if (!activeTenantId) return;
                  await fetch(`/api/tenant-portal/${activeTenantId}/notifications/mark-read`, { method: 'POST', credentials: 'include', headers: getAuthHeaders() });
                  loadTabData(activeTenantId, 'notifications');
                  loadOverview(activeTenantId);
                }}
                className="text-xs text-amber-400 hover:underline"
              >
                Mark all read
              </button>
            </div>
            {notifications.map((n) => (
              <div key={n.id} className={`rounded-2xl border p-4 ${n.is_read ? 'border-zinc-800 bg-zinc-900/50' : 'border-amber-500/40 bg-zinc-900'}`}>
                <div className="flex justify-between text-xs mb-1">
                  <span className="font-mono text-amber-400">{n.category} • {n.severity}</span>
                  <span className="text-zinc-500">{String(n.created_at).slice(0, 10)}</span>
                </div>
                <div className="font-bold text-white text-sm">{n.title}</div>
                <p className="text-xs text-zinc-300 mt-1">{n.message}</p>
              </div>
            ))}
            {notifications.length === 0 && <div className="p-8 text-center text-zinc-500 text-sm rounded-2xl border border-zinc-800 bg-zinc-900">No notifications yet.</div>}
          </div>
        )}
      </main>
    </div>
  );
}
