import React, { useState, useEffect, useCallback } from 'react';
import {
  Key,
  Tag,
  FolderTree,
  Star,
  LifeBuoy,
  Download,
  BarChart3,
  Settings,
  Plus,
  Trash2,
  CheckCircle2,
  XCircle,
  RefreshCw,
  GitBranch,
  CreditCard,
  RotateCcw,
} from 'lucide-react';
import { safeApiFetch } from '../lib/safeApiFetch.ts';

export type MarketplaceSubSection =
  | 'analytics'
  | 'categories'
  | 'coupons'
  | 'licenses'
  | 'versions'
  | 'reviews'
  | 'support'
  | 'downloads'
  | 'settings';

export const AdminMarketplaceModules: React.FC<{
  section: MarketplaceSubSection;
  products?: Array<{ id: number; title: string; version?: string; sku?: string }>;
  onToast?: (type: 'success' | 'error' | 'info', message: string) => void;
}> = ({ section, products = [], onToast }) => {
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [analytics, setAnalytics] = useState<any>(null);
  const [categories, setCategories] = useState<any[]>([]);
  const [coupons, setCoupons] = useState<any[]>([]);
  const [licenses, setLicenses] = useState<any[]>([]);
  const [reviews, setReviews] = useState<any[]>([]);
  const [refunds, setRefunds] = useState<any[]>([]);
  const [tickets, setTickets] = useState<any[]>([]);
  const [downloads, setDownloads] = useState<any[]>([]);
  const [settings, setSettings] = useState<any>(null);
  const [providers, setProviders] = useState<any[]>([]);

  // Forms
  const [catName, setCatName] = useState('');
  const [catDesc, setCatDesc] = useState('');
  const [couponCode, setCouponCode] = useState('');
  const [couponType, setCouponType] = useState<'PERCENT' | 'FIXED_XAF'>('PERCENT');
  const [couponVal, setCouponVal] = useState('10');
  const [couponMin, setCouponMin] = useState('0');
  const [couponMaxUses, setCouponMaxUses] = useState('');
  const [couponExpiry, setCouponExpiry] = useState('');

  // Version release form
  const [verProductId, setVerProductId] = useState<string>('');
  const [verString, setVerString] = useState('1.1.0');
  const [verNotes, setVerNotes] = useState('');
  const [verFileUrl, setVerFileUrl] = useState('');
  const [verFileName, setVerFileName] = useState('');
  const [verSha256, setVerSha256] = useState('');

  // Support ticket reply map
  const [replyDrafts, setReplyDrafts] = useState<Record<number, string>>({});

  const notify = (type: 'success' | 'error', text: string) => {
    setNotice({ type, text });
    if (onToast) onToast(type, text);
  };

  const loadSection = useCallback(async () => {
    setLoading(true);
    if (section === 'analytics') {
      const r = await safeApiFetch('/api/admin/marketplace/analytics');
      if (r.ok && r.data) {
        setAnalytics(r.data);
        setProviders(r.data.paymentProviders || []);
      } else notify('error', r.message);
    } else if (section === 'categories') {
      const r = await safeApiFetch('/api/admin/marketplace/categories');
      if (r.ok && r.data) setCategories(r.data.categories || []);
      else notify('error', r.message);
    } else if (section === 'coupons') {
      const r = await safeApiFetch('/api/admin/marketplace/coupons');
      if (r.ok && r.data) setCoupons(r.data.coupons || []);
      else notify('error', r.message);
    } else if (section === 'licenses') {
      const r = await safeApiFetch('/api/admin/marketplace/licenses');
      if (r.ok && r.data) setLicenses(r.data.licenses || []);
      else notify('error', r.message);
    } else if (section === 'reviews') {
      const r = await safeApiFetch('/api/admin/marketplace/reviews');
      if (r.ok && r.data) setReviews(r.data.reviews || []);
      else notify('error', r.message);
    } else if (section === 'support') {
      const [rf, tk] = await Promise.all([
        safeApiFetch('/api/admin/marketplace/refunds'),
        safeApiFetch('/api/admin/marketplace/support-tickets'),
      ]);
      if (rf.ok && rf.data) setRefunds(rf.data.refunds || []);
      if (tk.ok && tk.data) setTickets(tk.data.tickets || []);
    } else if (section === 'downloads') {
      const r = await safeApiFetch('/api/admin/marketplace/downloads');
      if (r.ok && r.data) setDownloads(r.data.logs || []);
      else notify('error', r.message);
    } else if (section === 'settings') {
      const r = await safeApiFetch('/api/admin/marketplace/settings');
      if (r.ok && r.data) {
        setSettings(r.data.settings);
        setProviders(r.data.paymentProviders || []);
      } else notify('error', r.message);
    }
    setLoading(false);
  }, [section]);

  useEffect(() => {
    setNotice(null);
    loadSection();
  }, [loadSection]);

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!catName.trim()) return;
    const r = await safeApiFetch('/api/admin/marketplace/categories', {
      method: 'POST',
      json: { name: catName.trim(), description: catDesc.trim() },
    });
    if (!r.ok) return notify('error', r.message);
    setCatName('');
    setCatDesc('');
    notify('success', 'Marketplace category created.');
    loadSection();
  };

  const handleDeleteCategory = async (id: number) => {
    const r = await safeApiFetch(`/api/admin/marketplace/categories/${id}`, { method: 'DELETE' });
    if (!r.ok) return notify('error', r.message);
    notify('success', 'Category removed.');
    loadSection();
  };

  const handleCreateCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!couponCode.trim()) return;
    const r = await safeApiFetch('/api/admin/marketplace/coupons', {
      method: 'POST',
      json: {
        code: couponCode.trim().toUpperCase(),
        discountType: couponType,
        discountValue: Number(couponVal) || 10,
        minOrderXaf: Number(couponMin) || 0,
        maxUses: couponMaxUses ? Number(couponMaxUses) : null,
        expiresAt: couponExpiry || null,
      },
    });
    if (!r.ok) return notify('error', r.message);
    setCouponCode('');
    setCouponVal('10');
    setCouponMin('0');
    setCouponMaxUses('');
    setCouponExpiry('');
    notify('success', 'Coupon created.');
    loadSection();
  };

  const handleToggleCoupon = async (id: number, current: boolean) => {
    const r = await safeApiFetch(`/api/admin/marketplace/coupons/${id}`, {
      method: 'PATCH',
      json: { isActive: !current },
    });
    if (!r.ok) return notify('error', r.message);
    loadSection();
  };

  const handleDeleteCoupon = async (id: number) => {
    const r = await safeApiFetch(`/api/admin/marketplace/coupons/${id}`, { method: 'DELETE' });
    if (!r.ok) return notify('error', r.message);
    loadSection();
  };

  const handleUpdateLicense = async (id: number, patch: Record<string, any>) => {
    const r = await safeApiFetch(`/api/admin/marketplace/licenses/${id}`, {
      method: 'PATCH',
      json: patch,
    });
    if (!r.ok) return notify('error', r.message);
    notify('success', 'Licence updated.');
    loadSection();
  };

  const handleReleaseVersion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!verProductId || !verString.trim()) {
      return notify('error', 'Select a product and enter a version string.');
    }
    const r = await safeApiFetch(`/api/admin/marketplace/products/${verProductId}/versions`, {
      method: 'POST',
      json: {
        version: verString.trim(),
        releaseNotes: verNotes.trim(),
        fileUrl: verFileUrl.trim() || undefined,
        fileName: verFileName.trim() || undefined,
        fileSha256: verSha256.trim() || undefined,
      },
    });
    if (!r.ok) return notify('error', r.message);
    setVerNotes('');
    setVerFileUrl('');
    setVerFileName('');
    setVerSha256('');
    notify('success', r.data?.message || 'New product version released.');
  };

  const handleModerateReview = async (id: number, status: 'APPROVED' | 'REJECTED') => {
    const r = await safeApiFetch(`/api/admin/marketplace/reviews/${id}`, {
      method: 'PATCH',
      json: { status },
    });
    if (!r.ok) return notify('error', r.message);
    notify('success', `Review marked ${status}.`);
    loadSection();
  };

  const handleUpdateRefund = async (id: number, status: string) => {
    const r = await safeApiFetch(`/api/admin/marketplace/refunds/${id}`, {
      method: 'PATCH',
      json: { status },
    });
    if (!r.ok) return notify('error', r.message);
    notify('success', `Refund request updated to ${status}.`);
    loadSection();
  };

  const handleReplyTicket = async (id: number, status = 'RESOLVED') => {
    const reply = (replyDrafts[id] || '').trim();
    if (!reply) return notify('error', 'Enter a reply message first.');
    const r = await safeApiFetch(`/api/admin/marketplace/support-tickets/${id}`, {
      method: 'PATCH',
      json: { status, adminReply: reply },
    });
    if (!r.ok) return notify('error', r.message);
    notify('success', 'Support reply saved & emailed to customer.');
    loadSection();
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    const r = await safeApiFetch('/api/admin/marketplace/settings', {
      method: 'PUT',
      json: settings,
    });
    if (!r.ok) return notify('error', r.message);
    setSettings(r.data?.settings || settings);
    notify('success', 'Marketplace settings & tax config saved.');
  };

  return (
    <div className="space-y-5 text-slate-100">
      <div className="flex items-center justify-between">
        <div className="text-xs font-bold uppercase tracking-wider text-amber-400 flex items-center gap-2">
          {section === 'analytics' && <><BarChart3 className="w-4 h-4" /> Real Verified Revenue &amp; Sales Reports</>}
          {section === 'categories' && <><FolderTree className="w-4 h-4" /> Digital Product Categories</>}
          {section === 'coupons' && <><Tag className="w-4 h-4" /> Coupons &amp; Promo Codes</>}
          {section === 'licenses' && <><Key className="w-4 h-4" /> Software &amp; Template Licences</>}
          {section === 'versions' && <><GitBranch className="w-4 h-4" /> Release Digital Product Version</>}
          {section === 'reviews' && <><Star className="w-4 h-4" /> Verified Buyer Reviews Moderation</>}
          {section === 'support' && <><LifeBuoy className="w-4 h-4" /> Refunds, Disputes &amp; Support Tickets</>}
          {section === 'downloads' && <><Download className="w-4 h-4" /> Secure Download Audit Log</>}
          {section === 'settings' && <><Settings className="w-4 h-4" /> Store Tax, Settings &amp; Payment Gateways</>}
        </div>
        <button
          type="button"
          onClick={loadSection}
          className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs flex items-center gap-1.5"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {notice && (
        <div
          className={`px-4 py-2.5 rounded-xl border text-xs flex items-center justify-between ${
            notice.type === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
              : 'bg-rose-500/10 border-rose-500/30 text-rose-200'
          }`}
        >
          <span>{notice.text}</span>
          <button type="button" onClick={() => setNotice(null)} className="underline opacity-70">
            Close
          </button>
        </div>
      )}

      {/* ANALYTICS */}
      {section === 'analytics' && analytics && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {[
              { label: 'Verified Revenue', value: `${Number(analytics.summary?.totalRevenueXaf || 0).toLocaleString()} XAF`, sub: `${analytics.summary?.verifiedOrdersCount || 0} paid orders` },
              { label: 'Unique Verified Buyers', value: analytics.summary?.uniqueCustomersCount || 0, sub: `${analytics.summary?.pendingOrdersCount || 0} pending orders` },
              { label: 'Active Licence Keys', value: analytics.summary?.activeLicensesCount || 0, sub: `${analytics.summary?.totalDownloadsCount || 0} logged downloads` },
              { label: 'Discounts / Taxes', value: `${Number(analytics.summary?.totalDiscountsXaf || 0).toLocaleString()} XAF`, sub: `Tax collected: ${Number(analytics.summary?.totalTaxXaf || 0).toLocaleString()} XAF` },
            ].map((c) => (
              <div key={c.label} className="bg-slate-900 border border-slate-800 rounded-xl p-4">
                <div className="text-[11px] text-slate-400">{c.label}</div>
                <div className="text-xl font-extrabold text-amber-400 mt-1">{c.value}</div>
                <div className="text-[11px] text-slate-500 mt-1">{c.sub}</div>
              </div>
            ))}
          </div>

          <div className="grid md:grid-cols-2 gap-4">
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
              <h4 className="text-xs font-bold text-white mb-3">Best-Selling Products (Verified Paid Orders Only)</h4>
              {(analytics.topProducts || []).length === 0 ? (
                <p className="text-xs text-slate-500">No verified paid orders yet. Real sales appear here automatically once payments are verified.</p>
              ) : (
                <div className="space-y-2 text-xs">
                  {analytics.topProducts.map((tp: any) => (
                    <div key={`${tp.product_id}-${tp.product_title}`} className="flex items-center justify-between border-b border-slate-800 pb-2">
                      <span className="text-slate-200 truncate pr-2">{tp.product_title}</span>
                      <span className="font-mono text-amber-300 shrink-0">
                        {tp.units_sold} sold · {Number(tp.revenue_xaf).toLocaleString()} XAF
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
              <h4 className="text-xs font-bold text-white mb-3">Revenue by Category</h4>
              {(analytics.revenueByCategory || []).length === 0 ? (
                <p className="text-xs text-slate-500">No verified category revenue recorded yet.</p>
              ) : (
                <div className="space-y-2 text-xs">
                  {analytics.revenueByCategory.map((cr: any) => (
                    <div key={cr.category} className="flex items-center justify-between border-b border-slate-800 pb-2">
                      <span className="text-slate-200">{cr.category}</span>
                      <span className="font-mono text-emerald-300">
                        {cr.units_sold} units · {Number(cr.revenue_xaf).toLocaleString()} XAF
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* CATEGORIES */}
      {section === 'categories' && (
        <div className="space-y-4">
          <form onSubmit={handleCreateCategory} className="bg-slate-900 border border-slate-800 rounded-xl p-4 grid md:grid-cols-3 gap-3">
            <input
              value={catName}
              onChange={(e) => setCatName(e.target.value)}
              placeholder="New category name (e.g. Revit BIM Families)"
              className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white"
              required
            />
            <input
              value={catDesc}
              onChange={(e) => setCatDesc(e.target.value)}
              placeholder="Short description"
              className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white"
            />
            <button type="submit" className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold flex items-center justify-center gap-1.5">
              <Plus className="w-3.5 h-3.5" /> Add Category
            </button>
          </form>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {categories.map((c: any) => (
              <div key={c.id || c.slug} className="bg-slate-900 border border-slate-800 rounded-xl p-3.5 flex items-start justify-between gap-2">
                <div>
                  <div className="text-xs font-bold text-white">{c.name}</div>
                  <div className="text-[10px] font-mono text-amber-400/80">/{c.slug}</div>
                  {c.description && <div className="text-[11px] text-slate-400 mt-1">{c.description}</div>}
                </div>
                {c.id && (
                  <button type="button" onClick={() => handleDeleteCategory(c.id)} className="text-slate-500 hover:text-rose-400 p-1">
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* COUPONS */}
      {section === 'coupons' && (
        <div className="space-y-4">
          <form onSubmit={handleCreateCoupon} className="bg-slate-900 border border-slate-800 rounded-xl p-4 grid sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
            <input value={couponCode} onChange={(e) => setCouponCode(e.target.value.toUpperCase())} placeholder="CODE (e.g. LAUNCH20)" className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs font-mono text-white" required />
            <select value={couponType} onChange={(e) => setCouponType(e.target.value as any)} className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white">
              <option value="PERCENT">% Percent Off</option>
              <option value="FIXED_XAF">Fixed XAF Off</option>
            </select>
            <input type="number" value={couponVal} onChange={(e) => setCouponVal(e.target.value)} placeholder="Value" className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white" required />
            <input type="number" value={couponMin} onChange={(e) => setCouponMin(e.target.value)} placeholder="Min order XAF" className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white" />
            <input type="number" value={couponMaxUses} onChange={(e) => setCouponMaxUses(e.target.value)} placeholder="Max uses (opt)" className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white" />
            <button type="submit" className="px-3 py-2 rounded-lg bg-amber-500 text-slate-950 text-xs font-bold">Create Coupon</button>
            <input type="datetime-local" value={couponExpiry} onChange={(e) => setCouponExpiry(e.target.value)} className="sm:col-span-2 px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-xs text-slate-300" />
          </form>
          <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-950/70 text-slate-400 uppercase text-[10px]">
                <tr>
                  <th className="px-4 py-3">Code</th>
                  <th className="px-4 py-3">Discount</th>
                  <th className="px-4 py-3">Min Order</th>
                  <th className="px-4 py-3">Usage</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {coupons.length === 0 ? (
                  <tr><td colSpan={6} className="px-4 py-6 text-center text-slate-500">No coupons created yet.</td></tr>
                ) : coupons.map((c: any) => (
                  <tr key={c.id}>
                    <td className="px-4 py-3 font-mono font-bold text-amber-300">{c.code}</td>
                    <td className="px-4 py-3">{c.discount_type === 'FIXED_XAF' ? `${Number(c.discount_value).toLocaleString()} XAF` : `${c.discount_value}%`}</td>
                    <td className="px-4 py-3">{Number(c.min_order_xaf || 0).toLocaleString()} XAF</td>
                    <td className="px-4 py-3">{c.used_count} / {c.max_uses || '∞'}</td>
                    <td className="px-4 py-3">
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${c.is_active ? 'bg-emerald-500/15 text-emerald-300' : 'bg-slate-800 text-slate-400'}`}>
                        {c.is_active ? 'ACTIVE' : 'PAUSED'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right space-x-2">
                      <button type="button" onClick={() => handleToggleCoupon(c.id, c.is_active)} className="px-2 py-1 rounded bg-slate-800 text-[11px]">{c.is_active ? 'Pause' : 'Enable'}</button>
                      <button type="button" onClick={() => handleDeleteCoupon(c.id)} className="px-2 py-1 rounded bg-rose-500/20 text-rose-300 text-[11px]">Delete</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* LICENCES */}
      {section === 'licenses' && (
        <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-950/70 text-slate-400 uppercase text-[10px]">
              <tr>
                <th className="px-4 py-3">Licence Key</th>
                <th className="px-4 py-3">Product / Order</th>
                <th className="px-4 py-3">Customer</th>
                <th className="px-4 py-3">Tier / Activations</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Controls</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {licenses.length === 0 ? (
                <tr><td colSpan={6} className="px-4 py-6 text-center text-slate-500">No licence keys issued yet. Keys generate automatically when orders for licensed products are verified paid.</td></tr>
              ) : licenses.map((l: any) => {
                const domains: string[] = Array.isArray(l.active_domains) ? l.active_domains : [];
                return (
                  <tr key={l.id}>
                    <td className="px-4 py-3 font-mono text-amber-300">{l.license_key}</td>
                    <td className="px-4 py-3">
                      <div className="text-white font-medium">{l.product_title}</div>
                      <div className="text-[10px] text-slate-500">{l.order_reference}</div>
                    </td>
                    <td className="px-4 py-3 text-slate-300">{l.customer_email}</td>
                    <td className="px-4 py-3">
                      <div className="text-[11px]">{l.licence_type} ({domains.length}/{l.max_activations})</div>
                      {domains.length > 0 && <div className="text-[10px] text-slate-400 font-mono">{domains.join(', ')}</div>}
                    </td>
                    <td className="px-4 py-3">
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${l.status === 'ACTIVE' ? 'bg-emerald-500/15 text-emerald-300' : 'bg-rose-500/15 text-rose-300'}`}>
                        {l.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right space-x-1.5 whitespace-nowrap">
                      {l.status !== 'ACTIVE' ? (
                        <button type="button" onClick={() => handleUpdateLicense(l.id, { status: 'ACTIVE' })} className="px-2 py-1 rounded bg-emerald-500/20 text-emerald-300 text-[11px]">Activate</button>
                      ) : (
                        <button type="button" onClick={() => handleUpdateLicense(l.id, { status: 'REVOKED' })} className="px-2 py-1 rounded bg-rose-500/20 text-rose-300 text-[11px]">Revoke</button>
                      )}
                      {domains.length > 0 && (
                        <button type="button" onClick={() => handleUpdateLicense(l.id, { clearDomains: true })} className="px-2 py-1 rounded bg-slate-800 text-[11px] inline-flex items-center gap-1">
                          <RotateCcw className="w-3 h-3" /> Reset Domains
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* PRODUCT VERSIONS */}
      {section === 'versions' && (
        <form onSubmit={handleReleaseVersion} className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3 max-w-2xl">
          <p className="text-xs text-slate-400">
            Publish a new software/template/book edition. Verified customers automatically see the changelog inside their customer portal.
          </p>
          <div className="grid sm:grid-cols-2 gap-3">
            <select value={verProductId} onChange={(e) => setVerProductId(e.target.value)} className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white" required>
              <option value="">Select Digital Product...</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>{p.title} (current: v{p.version || '1.0.0'})</option>
              ))}
            </select>
            <input value={verString} onChange={(e) => setVerString(e.target.value)} placeholder="New version (e.g. 2.0.0)" className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white font-mono" required />
          </div>
          <textarea value={verNotes} onChange={(e) => setVerNotes(e.target.value)} rows={3} placeholder="Release notes / changelog..." className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white" />
          <div className="grid sm:grid-cols-2 gap-3">
            <input value={verFileUrl} onChange={(e) => setVerFileUrl(e.target.value)} placeholder="Optional updated Supabase / cloud file URL" className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white" />
            <input value={verFileName} onChange={(e) => setVerFileName(e.target.value)} placeholder="Optional updated filename" className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white" />
          </div>
          <input value={verSha256} onChange={(e) => setVerSha256(e.target.value)} placeholder="Optional SHA-256 package checksum" className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs font-mono text-white" />
          <button type="submit" className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold">
            Release Product Version
          </button>
        </form>
      )}

      {/* REVIEWS */}
      {section === 'reviews' && (
        <div className="bg-slate-900 border border-slate-800 rounded-xl divide-y divide-slate-800">
          {reviews.length === 0 ? (
            <div className="p-6 text-xs text-slate-500">No verified customer reviews submitted yet.</div>
          ) : reviews.map((rv: any) => (
            <div key={rv.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 text-xs">
                  <span className="font-bold text-white">{rv.product_title || `Product #${rv.product_id}`}</span>
                  <span className="text-amber-400">{'★'.repeat(rv.rating)}{'☆'.repeat(5 - rv.rating)}</span>
                  {rv.verified_purchase && <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 text-[10px]">Verified Buyer</span>}
                  <span className="text-[10px] uppercase text-slate-400">{rv.status}</span>
                </div>
                {rv.title && <div className="text-xs font-semibold text-slate-200 mt-1">{rv.title}</div>}
                <p className="text-xs text-slate-300 mt-0.5">{rv.comment}</p>
                <div className="text-[10px] text-slate-500 mt-1">{rv.customer_name} ({rv.customer_email}) · Order {rv.order_reference}</div>
              </div>
              <div className="flex gap-2 shrink-0">
                <button type="button" onClick={() => handleModerateReview(rv.id, 'APPROVED')} className="px-2.5 py-1 rounded bg-emerald-500/20 text-emerald-300 text-xs font-semibold flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5" /> Approve
                </button>
                <button type="button" onClick={() => handleModerateReview(rv.id, 'REJECTED')} className="px-2.5 py-1 rounded bg-rose-500/20 text-rose-300 text-xs font-semibold flex items-center gap-1">
                  <XCircle className="w-3.5 h-3.5" /> Reject
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* REFUNDS & SUPPORT */}
      {section === 'support' && (
        <div className="space-y-5">
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
            <h4 className="text-xs font-bold text-amber-300">Refund &amp; Dispute Requests ({refunds.length})</h4>
            {refunds.length === 0 ? (
              <p className="text-xs text-slate-500">No refund requests submitted.</p>
            ) : refunds.map((rf: any) => (
              <div key={rf.id} className="border border-slate-800 rounded-lg p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-bold text-white">{rf.order_reference} · {Number(rf.amount_xaf).toLocaleString()} XAF · <span className="text-amber-300">{rf.status}</span></div>
                  <div className="text-xs text-slate-300 mt-1">{rf.reason}</div>
                  <div className="text-[10px] text-slate-500 mt-0.5">{rf.customer_email}</div>
                </div>
                <div className="flex gap-1.5 shrink-0">
                  <button type="button" onClick={() => handleUpdateRefund(rf.id, 'APPROVED')} className="px-2 py-1 rounded bg-sky-500/20 text-sky-300 text-[11px]">Approve</button>
                  <button type="button" onClick={() => handleUpdateRefund(rf.id, 'REFUNDED')} className="px-2 py-1 rounded bg-emerald-500/20 text-emerald-300 text-[11px]">Mark Refunded</button>
                  <button type="button" onClick={() => handleUpdateRefund(rf.id, 'REJECTED')} className="px-2 py-1 rounded bg-rose-500/20 text-rose-300 text-[11px]">Reject</button>
                </div>
              </div>
            ))}
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
            <h4 className="text-xs font-bold text-white">Customer Support Tickets ({tickets.length})</h4>
            {tickets.length === 0 ? (
              <p className="text-xs text-slate-500">No support tickets open.</p>
            ) : tickets.map((t: any) => (
              <div key={t.id} className="border border-slate-800 rounded-lg p-3 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-white">{t.ticket_ref}: {t.subject}</span>
                  <span className="text-amber-300 uppercase text-[10px] font-bold">{t.status}</span>
                </div>
                <p className="text-xs text-slate-300">{t.message}</p>
                <div className="text-[10px] text-slate-500">{t.customer_name} ({t.customer_email}) · Order {t.order_reference || 'N/A'}</div>
                {t.admin_reply && (
                  <div className="text-xs bg-slate-950 border-l-2 border-amber-500 px-3 py-2 text-slate-200">
                    Reply: {t.admin_reply}
                  </div>
                )}
                <div className="flex gap-2">
                  <input
                    value={replyDrafts[t.id] || ''}
                    onChange={(e) => setReplyDrafts((prev) => ({ ...prev, [t.id]: e.target.value }))}
                    placeholder="Write official support reply (emailed via SMTP)..."
                    className="flex-1 px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white"
                  />
                  <button type="button" onClick={() => handleReplyTicket(t.id, 'RESOLVED')} className="px-3 py-1.5 rounded-lg bg-amber-500 text-slate-950 text-xs font-bold">
                    Send &amp; Resolve
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* DOWNLOAD LOGS */}
      {section === 'downloads' && (
        <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-950/70 text-slate-400 uppercase text-[10px]">
              <tr>
                <th className="px-4 py-3">Timestamp</th>
                <th className="px-4 py-3">Order Ref</th>
                <th className="px-4 py-3">Product</th>
                <th className="px-4 py-3">Customer Email</th>
                <th className="px-4 py-3">IP Address</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {downloads.length === 0 ? (
                <tr><td colSpan={5} className="px-4 py-6 text-center text-slate-500">No download events logged yet.</td></tr>
              ) : downloads.map((dl: any) => (
                <tr key={dl.id}>
                  <td className="px-4 py-3 text-slate-400 whitespace-nowrap">{new Date(dl.timestamp).toLocaleString()}</td>
                  <td className="px-4 py-3 font-mono text-amber-300">{dl.order_reference}</td>
                  <td className="px-4 py-3 text-white">{dl.product_title || `#${dl.product_id}`}</td>
                  <td className="px-4 py-3 text-slate-300">{dl.customer_email}</td>
                  <td className="px-4 py-3 font-mono text-slate-500">{dl.ip_address || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* SETTINGS & PAYMENT ADAPTERS */}
      {section === 'settings' && (
        <div className="space-y-5">
          {settings && (
            <form onSubmit={handleSaveSettings} className="bg-slate-900 border border-slate-800 rounded-xl p-5 grid sm:grid-cols-2 gap-4">
              <div>
                <label className="text-[11px] text-slate-400 block mb-1">Store Display Name</label>
                <input value={settings.storeName || ''} onChange={(e) => setSettings({ ...settings, storeName: e.target.value })} className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white" />
              </div>
              <div>
                <label className="text-[11px] text-slate-400 block mb-1">Currency</label>
                <input value={settings.currency || 'XAF'} onChange={(e) => setSettings({ ...settings, currency: e.target.value.toUpperCase() })} className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white font-mono" />
              </div>
              <div>
                <label className="text-[11px] text-slate-400 block mb-1">Tax Rate (%) — e.g. 0 or 19.25 for Cameroon TVA</label>
                <input type="number" step="0.01" min="0" max="50" value={settings.taxRatePercent ?? 0} onChange={(e) => setSettings({ ...settings, taxRatePercent: Number(e.target.value) })} className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white" />
              </div>
              <div>
                <label className="text-[11px] text-slate-400 block mb-1">Default Download Limit per Purchase</label>
                <input type="number" min="1" max="100" value={settings.defaultDownloadLimit ?? 5} onChange={(e) => setSettings({ ...settings, defaultDownloadLimit: Number(e.target.value) })} className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white" />
              </div>
              <div className="sm:col-span-2">
                <label className="text-[11px] text-slate-400 block mb-1">Official Receipt Footer</label>
                <input value={settings.invoiceFooter || ''} onChange={(e) => setSettings({ ...settings, invoiceFooter: e.target.value })} className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white" />
              </div>
              <div className="sm:col-span-2">
                <button type="submit" className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold">
                  Save Store &amp; Tax Settings (Primary Admin Only)
                </button>
              </div>
            </form>
          )}

          <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3">
            <h4 className="text-xs font-bold text-white flex items-center gap-2">
              <CreditCard className="w-4 h-4 text-amber-400" />
              Payment Gateway Adapter Status (Truthful Environment Diagnostics)
            </h4>
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {providers.map((p: any) => (
                <div key={p.id} className="bg-slate-950 border border-slate-800 rounded-xl p-3.5 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-white">{p.shortLabel}</span>
                    <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                      p.mode === 'api_configured'
                        ? 'bg-emerald-500/15 text-emerald-300'
                        : p.mode === 'manual_proof_verification'
                          ? 'bg-amber-500/15 text-amber-300'
                          : 'bg-slate-800 text-slate-400'
                    }`}>
                      {p.mode === 'api_configured'
                        ? 'API Connected'
                        : p.mode === 'manual_proof_verification'
                          ? 'Manual Proof'
                          : 'Not Configured'}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400">{p.instructions}</p>
                  {Array.isArray(p.missingEnvVars) && p.missingEnvVars.length > 0 && (
                    <div className="text-[10px] font-mono text-slate-500">
                      Env: {p.missingEnvVars.join(', ')}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
