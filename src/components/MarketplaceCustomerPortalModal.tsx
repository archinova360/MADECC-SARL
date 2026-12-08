import React, { useState, useEffect, useCallback } from 'react';
import {
  X,
  Download,
  Key,
  Star,
  LifeBuoy,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Copy,
  Check,
  Printer,
  Globe,
  Trash2,
  Plus,
  GitBranch,
  RotateCcw,
  ShieldCheck,
  Receipt,
  Lock,
} from 'lucide-react';
import { safeApiFetch } from '../lib/safeApiFetch.ts';

interface MarketplaceCustomerPortalModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialOrderRef?: string;
  initialAccessToken?: string;
}

type PortalTab = 'downloads' | 'licenses' | 'updates' | 'reviews' | 'support';

export const MarketplaceCustomerPortalModal: React.FC<MarketplaceCustomerPortalModalProps> = ({
  isOpen,
  onClose,
  initialOrderRef = '',
  initialAccessToken = '',
}) => {
  const [orderRefInput, setOrderRefInput] = useState(initialOrderRef);
  const [tokenInput, setTokenInput] = useState(initialAccessToken);
  const [activeTab, setActiveTab] = useState<PortalTab>('downloads');

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [portalData, setPortalData] = useState<any | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Domain activation per license
  const [domainInputs, setDomainInputs] = useState<Record<number, string>>({});
  const [busyLicenseId, setBusyLicenseId] = useState<number | null>(null);

  // Verified review form
  const [reviewProductId, setReviewProductId] = useState<number | ''>('');
  const [reviewRating, setReviewRating] = useState<number>(5);
  const [reviewTitle, setReviewTitle] = useState('');
  const [reviewComment, setReviewComment] = useState('');
  const [submittingReview, setSubmittingReview] = useState(false);

  // Support ticket form
  const [ticketProductId, setTicketProductId] = useState<string>('');
  const [ticketSubject, setTicketSubject] = useState('');
  const [ticketMessage, setTicketMessage] = useState('');
  const [submittingTicket, setSubmittingTicket] = useState(false);

  // Refund request form
  const [refundReason, setRefundReason] = useState('');
  const [submittingRefund, setSubmittingRefund] = useState(false);

  const loadPortal = useCallback(async (refVal: string, tokVal: string) => {
    const cleanRef = refVal.trim();
    const cleanTok = tokVal.trim();
    if (!cleanRef || !cleanTok) {
      setErrorMsg('Enter both your Order Reference and Secure Access Token.');
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    setNotice(null);
    const params = new URLSearchParams({ order: cleanRef, token: cleanTok });
    const res = await safeApiFetch<any>(`/api/sales/customer/portal?${params.toString()}`, {
      method: 'GET',
      includeAuth: false,
    });
    setLoading(false);
    if (!res.ok || !res.data?.order) {
      setPortalData(null);
      setErrorMsg(res.message || 'Could not locate an order matching those credentials.');
      return;
    }
    setPortalData(res.data);
    const items = Array.isArray(res.data.items) ? res.data.items : [];
    if (items.length > 0 && items[0].product_id) {
      setReviewProductId(items[0].product_id);
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    if (initialOrderRef && initialAccessToken) {
      setOrderRefInput(initialOrderRef);
      setTokenInput(initialAccessToken);
      void loadPortal(initialOrderRef, initialAccessToken);
      return;
    }
    try {
      const qs = new URLSearchParams(window.location.search);
      const qOrder = qs.get('order') || '';
      const qToken = qs.get('token') || '';
      if (qOrder && qToken && !portalData) {
        setOrderRefInput(qOrder);
        setTokenInput(qToken);
        void loadPortal(qOrder, qToken);
      }
    } catch {
      // ignore URL parsing errors
    }
  }, [isOpen, initialOrderRef, initialAccessToken, loadPortal, portalData]);

  if (!isOpen) return null;

  const copyValue = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      setNotice({ type: 'error', text: 'Clipboard access blocked. Please select and copy manually.' });
    }
  };

  const handleLookupSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void loadPortal(orderRefInput, tokenInput);
  };

  const handleActivateDomain = async (lic: any) => {
    const rawDomain = (domainInputs[lic.id] || '').trim();
    if (!rawDomain) {
      setNotice({ type: 'error', text: 'Enter a domain or hostname (e.g. client-site.cm) first.' });
      return;
    }
    setBusyLicenseId(lic.id);
    setNotice(null);
    const res = await safeApiFetch('/api/sales/licenses/activate', {
      method: 'POST',
      includeAuth: false,
      json: {
        licenseKey: lic.license_key,
        domain: rawDomain,
        orderReference: portalData.order.orderReference,
        accessToken: tokenInput.trim(),
      },
    });
    setBusyLicenseId(null);
    if (!res.ok) {
      setNotice({ type: 'error', text: res.message || 'Domain activation failed.' });
      return;
    }
    setDomainInputs((prev) => ({ ...prev, [lic.id]: '' }));
    setNotice({ type: 'success', text: res.data?.message || 'Domain activated.' });
    await loadPortal(portalData.order.orderReference, tokenInput.trim());
  };

  const handleDeactivateDomain = async (lic: any, domain: string) => {
    setBusyLicenseId(lic.id);
    setNotice(null);
    const res = await safeApiFetch('/api/sales/licenses/deactivate', {
      method: 'POST',
      includeAuth: false,
      json: {
        licenseKey: lic.license_key,
        domain,
        orderReference: portalData.order.orderReference,
        accessToken: tokenInput.trim(),
      },
    });
    setBusyLicenseId(null);
    if (!res.ok) {
      setNotice({ type: 'error', text: res.message || 'Could not deactivate domain.' });
      return;
    }
    setNotice({ type: 'success', text: res.data?.message || `Domain ${domain} removed.` });
    await loadPortal(portalData.order.orderReference, tokenInput.trim());
  };

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewProductId) {
      setNotice({ type: 'error', text: 'Select a purchased product to review.' });
      return;
    }
    setSubmittingReview(true);
    setNotice(null);
    const res = await safeApiFetch(`/api/sales/products/${reviewProductId}/reviews`, {
      method: 'POST',
      includeAuth: false,
      json: {
        orderReference: portalData.order.orderReference,
        accessToken: tokenInput.trim(),
        rating: reviewRating,
        title: reviewTitle.trim(),
        comment: reviewComment.trim(),
      },
    });
    setSubmittingReview(false);
    if (!res.ok) {
      setNotice({ type: 'error', text: res.message || 'Failed to submit review.' });
      return;
    }
    setReviewTitle('');
    setReviewComment('');
    setNotice({
      type: 'success',
      text: res.data?.message || 'Verified buyer review submitted for moderation.',
    });
  };

  const handleSubmitTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmittingTicket(true);
    setNotice(null);
    const res = await safeApiFetch('/api/sales/support-tickets', {
      method: 'POST',
      includeAuth: false,
      json: {
        orderReference: portalData.order.orderReference,
        accessToken: tokenInput.trim(),
        productId: ticketProductId ? Number(ticketProductId) : null,
        subject: ticketSubject.trim(),
        message: ticketMessage.trim(),
      },
    });
    setSubmittingTicket(false);
    if (!res.ok) {
      setNotice({ type: 'error', text: res.message || 'Could not create support ticket.' });
      return;
    }
    setTicketSubject('');
    setTicketMessage('');
    setNotice({ type: 'success', text: res.data?.message || 'Support ticket submitted.' });
    await loadPortal(portalData.order.orderReference, tokenInput.trim());
  };

  const handleSubmitRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmittingRefund(true);
    setNotice(null);
    const res = await safeApiFetch('/api/sales/refund-requests', {
      method: 'POST',
      includeAuth: false,
      json: {
        orderReference: portalData.order.orderReference,
        accessToken: tokenInput.trim(),
        reason: refundReason.trim(),
      },
    });
    setSubmittingRefund(false);
    if (!res.ok) {
      setNotice({ type: 'error', text: res.message || 'Could not submit refund request.' });
      return;
    }
    setRefundReason('');
    setNotice({ type: 'success', text: res.data?.message || 'Refund request submitted.' });
    await loadPortal(portalData.order.orderReference, tokenInput.trim());
  };

  const order = portalData?.order;
  const items: any[] = Array.isArray(portalData?.items) ? portalData.items : [];
  const licenses: any[] = Array.isArray(portalData?.licenses) ? portalData.licenses : [];
  const updates: any[] = Array.isArray(portalData?.availableUpdates) ? portalData.availableUpdates : [];
  const tickets: any[] = Array.isArray(portalData?.supportTickets) ? portalData.supportTickets : [];
  const refunds: any[] = Array.isArray(portalData?.refundRequests) ? portalData.refundRequests : [];
  const isPaid = order?.paymentStatus === 'VERIFIED_PAID';

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-4">
      <div className="bg-slate-900 border border-slate-800 rounded-3xl max-w-4xl w-full max-h-[92vh] overflow-y-auto p-6 sm:p-8 shadow-2xl relative text-slate-100">
        <button
          onClick={onClose}
          className="absolute top-5 right-5 p-2 rounded-full bg-slate-800 text-slate-300 hover:text-white cursor-pointer"
          aria-label="Close customer portal"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Header */}
        <div className="pr-10 pb-5 border-b border-slate-800">
          <div className="flex items-center gap-2 text-[11px] font-mono text-amber-400 uppercase tracking-widest mb-1">
            <ShieldCheck className="w-4 h-4" />
            <span>Scoped Digital Purchases Portal</span>
          </div>
          <h2 className="text-xl sm:text-2xl font-black text-white">
            My Purchases, Downloads, Licences &amp; Support
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            Access is strictly scoped to your order reference and private access token sent at checkout.
          </p>
        </div>

        {/* Lookup Form */}
        {!order ? (
          <form onSubmit={handleLookupSubmit} className="mt-6 space-y-4 max-w-lg mx-auto py-4">
            <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-3">
              <div>
                <label className="text-[11px] font-mono text-slate-400 block mb-1">Order Reference *</label>
                <input
                  type="text"
                  required
                  value={orderRefInput}
                  onChange={(e) => setOrderRefInput(e.target.value.toUpperCase())}
                  placeholder="e.g. KRR-2026-AB12CD"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-xs font-mono text-white focus:outline-none focus:ring-2 focus:ring-amber-500"
                />
              </div>
              <div>
                <label className="text-[11px] font-mono text-slate-400 block mb-1">Private Access Token *</label>
                <input
                  type="password"
                  required
                  value={tokenInput}
                  onChange={(e) => setTokenInput(e.target.value)}
                  placeholder="Paste the secret access token from your order confirmation"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-xs font-mono text-white focus:outline-none focus:ring-2 focus:ring-amber-500"
                />
              </div>
              {errorMsg && (
                <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}
              <button
                type="submit"
                disabled={loading}
                className="w-full flex items-center justify-center gap-2 bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold py-3 rounded-xl text-xs cursor-pointer disabled:opacity-50"
              >
                {loading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Lock className="w-4 h-4" />}
                <span>{loading ? 'Verifying Credentials...' : 'Unlock Order Portal'}</span>
              </button>
            </div>
          </form>
        ) : (
          <div className="mt-5 space-y-5">
            {/* Order Summary Strip */}
            <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono font-black text-amber-400 text-sm">{order.orderReference}</span>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-800 text-slate-300">
                    Receipt: {order.receiptNumber}
                  </span>
                  <span
                    className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded ${
                      isPaid
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'bg-amber-500/20 text-amber-300'
                    }`}
                  >
                    {order.paymentStatus}
                  </span>
                </div>
                <p className="text-xs text-slate-400 mt-1">
                  {order.customerName} &bull; {order.customerEmail} &bull; Total:{' '}
                  <strong className="text-white font-mono">
                    {Number(order.grandTotal || 0).toLocaleString()} {order.currency || 'XAF'}
                  </strong>
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-mono cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print Receipt</span>
                </button>
                <button
                  type="button"
                  onClick={() => void loadPortal(order.orderReference, tokenInput.trim())}
                  className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
                  title="Refresh order"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPortalData(null);
                    setNotice(null);
                  }}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-700 text-slate-400 hover:text-white text-xs font-mono cursor-pointer"
                >
                  Switch Order
                </button>
              </div>
            </div>

            {notice && (
              <div
                className={`p-3 rounded-xl border text-xs flex items-start gap-2 ${
                  notice.type === 'success'
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                    : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
                }`}
              >
                {notice.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                )}
                <span>{notice.text}</span>
              </div>
            )}

            {/* Tabs */}
            <div className="flex flex-wrap gap-1.5 p-1.5 rounded-xl bg-slate-950 border border-slate-800">
              {[
                { id: 'downloads', label: `Downloads & Receipt (${items.length})`, icon: Download },
                { id: 'licenses', label: `Licence Keys (${licenses.length})`, icon: Key },
                { id: 'updates', label: `Version Updates (${updates.length})`, icon: GitBranch },
                { id: 'reviews', label: 'Write Verified Review', icon: Star },
                { id: 'support', label: `Support & Refunds (${tickets.length + refunds.length})`, icon: LifeBuoy },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(t.id as PortalTab);
                    setNotice(null);
                  }}
                  className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-mono font-bold transition-all cursor-pointer ${
                    activeTab === t.id
                      ? 'bg-amber-500 text-slate-950'
                      : 'text-slate-400 hover:text-white hover:bg-slate-900'
                  }`}
                >
                  <t.icon className="w-3.5 h-3.5" />
                  <span>{t.label}</span>
                </button>
              ))}
            </div>

            {/* TAB 1: DOWNLOADS & RECEIPT */}
            {activeTab === 'downloads' && (
              <div className="space-y-4">
                {!isPaid && (
                  <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs">
                    Downloads and licence keys unlock automatically once your payment is verified ({order.paymentStatus}).
                  </div>
                )}

                <div className="space-y-3">
                  {items.map((item) => {
                    const count = Number(item.download_count || 0);
                    const limit = Number(item.download_limit || 5);
                    const limitReached = limit > 0 && count >= limit;
                    const isDigital = item.product_format === 'DIGITAL' || item.product_format === 'BUNDLE';
                    const downloadHref = `/api/sales/orders/${encodeURIComponent(
                      order.orderReference
                    )}/download/${encodeURIComponent(String(item.product_id))}?token=${encodeURIComponent(
                      tokenInput.trim()
                    )}`;

                    return (
                      <div
                        key={item.id}
                        className="p-4 rounded-2xl bg-slate-950 border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <h4 className="text-sm font-bold text-white">{item.product_title}</h4>
                            <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-800 text-slate-300">
                              {item.product_format}
                            </span>
                            {item.latest_version && (
                              <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-cyan-500/15 text-cyan-300">
                                v{item.latest_version}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] font-mono text-slate-400">
                            SKU: {item.product_sku} &bull; Qty: {item.quantity} &bull;{' '}
                            {Number(item.total_price || 0).toLocaleString()} {order.currency || 'XAF'}
                            {item.digital_file_size_mb ? ` • ${item.digital_file_size_mb} MB` : ''}
                          </div>
                          {isDigital && (
                            <div className="text-[10px] font-mono text-slate-500 flex flex-wrap items-center gap-3">
                              <span>
                                Downloads used: <strong className={limitReached ? 'text-rose-400' : 'text-slate-300'}>{count} / {limit}</strong>
                              </span>
                              {item.file_sha256 && (
                                <span className="truncate max-w-xs" title={item.file_sha256}>
                                  SHA-256: {String(item.file_sha256).slice(0, 18)}…
                                </span>
                              )}
                            </div>
                          )}
                        </div>

                        {isDigital && (
                          <div className="shrink-0">
                            {isPaid && !limitReached ? (
                              <a
                                href={downloadHref}
                                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-xs shadow-md"
                              >
                                <Download className="w-4 h-4" />
                                <span>Download File</span>
                              </a>
                            ) : (
                              <span className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 text-slate-400 text-xs font-mono">
                                <Lock className="w-3.5 h-3.5" />
                                {limitReached ? 'Limit Reached' : 'Locked (Unpaid)'}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Printable Receipt Breakdown */}
                <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 text-xs font-mono space-y-1.5">
                  <div className="flex items-center gap-2 text-amber-400 font-bold mb-2">
                    <Receipt className="w-4 h-4" />
                    <span>Official Receipt Breakdown</span>
                  </div>
                  <div className="flex justify-between text-slate-400">
                    <span>Subtotal</span>
                    <span>{Number(order.subtotal || 0).toLocaleString()} {order.currency || 'XAF'}</span>
                  </div>
                  {Number(order.discountAmount || 0) > 0 && (
                    <div className="flex justify-between text-emerald-400">
                      <span>Discount {order.couponCode ? `(${order.couponCode})` : ''}</span>
                      <span>-{Number(order.discountAmount).toLocaleString()} {order.currency || 'XAF'}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-slate-400">
                    <span>Tax</span>
                    <span>{Number(order.taxAmount || 0).toLocaleString()} {order.currency || 'XAF'}</span>
                  </div>
                  <div className="flex justify-between text-slate-400">
                    <span>Delivery ({order.deliveryMethod})</span>
                    <span>{Number(order.deliveryFee || 0).toLocaleString()} {order.currency || 'XAF'}</span>
                  </div>
                  <div className="flex justify-between text-white font-black text-sm pt-2 border-t border-slate-800">
                    <span>Grand Total</span>
                    <span className="text-amber-400">
                      {Number(order.grandTotal || 0).toLocaleString()} {order.currency || 'XAF'}
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* TAB 2: LICENCE KEYS */}
            {activeTab === 'licenses' && (
              <div className="space-y-4">
                {licenses.length === 0 ? (
                  <div className="p-10 rounded-2xl border border-dashed border-slate-800 text-center text-slate-500 text-xs">
                    {isPaid
                      ? 'No software or template licence keys are associated with items in this order.'
                      : 'Licence keys are issued automatically once payment is verified.'}
                  </div>
                ) : (
                  licenses.map((lic) => {
                    const domains: string[] = Array.isArray(lic.active_domains) ? lic.active_domains : [];
                    const maxAct = Number(lic.max_activations || 1);
                    return (
                      <div key={lic.id} className="p-5 rounded-2xl bg-slate-950 border border-slate-800 space-y-4">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div>
                            <h4 className="text-sm font-bold text-white">{lic.product_title}</h4>
                            <div className="flex flex-wrap items-center gap-2 mt-1">
                              <code className="px-2.5 py-1 rounded bg-slate-900 border border-amber-500/30 text-amber-300 font-mono text-xs font-bold">
                                {lic.license_key}
                              </code>
                              <button
                                type="button"
                                onClick={() => void copyValue(lic.license_key, `lic-${lic.id}`)}
                                className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[10px] font-mono inline-flex items-center gap-1 cursor-pointer"
                              >
                                {copiedId === `lic-${lic.id}` ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                                {copiedId === `lic-${lic.id}` ? 'Copied' : 'Copy'}
                              </button>
                            </div>
                          </div>
                          <div className="text-right text-[11px] font-mono">
                            <span
                              className={`px-2 py-0.5 rounded font-bold ${
                                lic.status === 'ACTIVE'
                                  ? 'bg-emerald-500/20 text-emerald-300'
                                  : 'bg-rose-500/20 text-rose-300'
                              }`}
                            >
                              {lic.status}
                            </span>
                            <div className="text-slate-400 mt-1">
                              {lic.licence_type} &bull; {domains.length}/{maxAct} domains
                            </div>
                          </div>
                        </div>

                        {/* Active Domains */}
                        <div className="space-y-2 pt-3 border-t border-slate-800">
                          <span className="text-[11px] font-mono text-slate-400 block">Activated Domains</span>
                          {domains.length === 0 ? (
                            <p className="text-xs text-slate-500">No domains activated yet.</p>
                          ) : (
                            <div className="flex flex-wrap gap-2">
                              {domains.map((dom) => (
                                <span
                                  key={dom}
                                  className="inline-flex items-center gap-2 px-3 py-1 rounded-lg bg-slate-900 border border-slate-700 text-xs font-mono text-slate-200"
                                >
                                  <Globe className="w-3 h-3 text-cyan-400" />
                                  <span>{dom}</span>
                                  <button
                                    type="button"
                                    disabled={busyLicenseId === lic.id}
                                    onClick={() => void handleDeactivateDomain(lic, dom)}
                                    className="text-rose-400 hover:text-rose-300 cursor-pointer disabled:opacity-40"
                                    title="Deactivate domain"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                  </button>
                                </span>
                              ))}
                            </div>
                          )}

                          {lic.status === 'ACTIVE' && domains.length < maxAct && (
                            <div className="flex gap-2 mt-2">
                              <input
                                type="text"
                                value={domainInputs[lic.id] || ''}
                                onChange={(e) =>
                                  setDomainInputs((prev) => ({ ...prev, [lic.id]: e.target.value }))
                                }
                                placeholder="yourdomain.com"
                                className="flex-grow px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs font-mono text-white"
                              />
                              <button
                                type="button"
                                disabled={busyLicenseId === lic.id}
                                onClick={() => void handleActivateDomain(lic)}
                                className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                              >
                                <Plus className="w-3.5 h-3.5" />
                                <span>Activate</span>
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            )}

            {/* TAB 3: VERSION UPDATES */}
            {activeTab === 'updates' && (
              <div className="space-y-3">
                {updates.length === 0 ? (
                  <div className="p-10 rounded-2xl border border-dashed border-slate-800 text-center text-slate-500 text-xs">
                    {isPaid
                      ? 'No additional version releases have been published yet for products in this order.'
                      : 'Release history and update notes unlock once payment is verified.'}
                  </div>
                ) : (
                  updates.map((u) => (
                    <div key={u.id} className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-mono font-bold text-cyan-300">Release v{u.version}</span>
                        <span className="text-[10px] font-mono text-slate-500">
                          {new Date(u.created_at).toLocaleDateString()}
                        </span>
                      </div>
                      <p className="text-xs text-slate-300 whitespace-pre-line">
                        {u.release_notes || 'Maintenance and compatibility update.'}
                      </p>
                      {u.file_name && (
                        <div className="text-[10px] font-mono text-slate-500">
                          Package: {u.file_name} {u.file_size_mb ? `(${u.file_size_mb} MB)` : ''}
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            )}

            {/* TAB 4: WRITE VERIFIED REVIEW */}
            {activeTab === 'reviews' && (
              <form onSubmit={handleSubmitReview} className="p-5 rounded-2xl bg-slate-950 border border-slate-800 space-y-4">
                <div>
                  <h4 className="text-sm font-bold text-white">Submit a Verified Purchase Review</h4>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Only verified paid orders can post reviews. Submissions are reviewed by admins before publishing.
                  </p>
                </div>

                {!isPaid ? (
                  <p className="text-xs text-amber-300">
                    Reviews become available once your order payment is verified.
                  </p>
                ) : (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="text-[11px] font-mono text-slate-400 block mb-1">Purchased Product</label>
                        <select
                          value={reviewProductId}
                          onChange={(e) => setReviewProductId(Number(e.target.value))}
                          className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
                        >
                          {items.map((it) => (
                            <option key={it.id} value={it.product_id}>
                              {it.product_title}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="text-[11px] font-mono text-slate-400 block mb-1">Rating</label>
                        <div className="flex items-center gap-1.5 pt-1">
                          {[1, 2, 3, 4, 5].map((n) => (
                            <button
                              key={n}
                              type="button"
                              onClick={() => setReviewRating(n)}
                              className="p-1 cursor-pointer"
                              aria-label={`${n} stars`}
                            >
                              <Star
                                className={`w-5 h-5 ${
                                  n <= reviewRating ? 'text-amber-400 fill-amber-400' : 'text-slate-600'
                                }`}
                              />
                            </button>
                          ))}
                          <span className="text-xs font-mono text-slate-400 ml-1">{reviewRating}/5</span>
                        </div>
                      </div>
                    </div>

                    <div>
                      <label className="text-[11px] font-mono text-slate-400 block mb-1">Headline (Optional)</label>
                      <input
                        type="text"
                        value={reviewTitle}
                        onChange={(e) => setReviewTitle(e.target.value)}
                        maxLength={120}
                        placeholder="e.g. Clean architecture and accurate Eurocode calculations"
                        className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
                      />
                    </div>

                    <div>
                      <label className="text-[11px] font-mono text-slate-400 block mb-1">Your Review *</label>
                      <textarea
                        required
                        minLength={8}
                        rows={4}
                        value={reviewComment}
                        onChange={(e) => setReviewComment(e.target.value)}
                        placeholder="Share how this publication, template, or plugin helped your project..."
                        className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={submittingReview}
                      className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-xs cursor-pointer disabled:opacity-50"
                    >
                      {submittingReview ? 'Submitting...' : 'Submit Verified Review'}
                    </button>
                  </>
                )}
              </form>
            )}

            {/* TAB 5: SUPPORT & REFUNDS */}
            {activeTab === 'support' && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                {/* Support Ticket Form & History */}
                <div className="space-y-4">
                  <form onSubmit={handleSubmitTicket} className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-3">
                    <h4 className="text-sm font-bold text-white flex items-center gap-2">
                      <LifeBuoy className="w-4 h-4 text-cyan-400" />
                      <span>Open Product Support Ticket</span>
                    </h4>
                    <select
                      value={ticketProductId}
                      onChange={(e) => setTicketProductId(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
                    >
                      <option value="">General Order Support</option>
                      {items.map((it) => (
                        <option key={it.id} value={it.product_id}>
                          {it.product_title}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      required
                      value={ticketSubject}
                      onChange={(e) => setTicketSubject(e.target.value)}
                      placeholder="Subject *"
                      className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
                    />
                    <textarea
                      required
                      rows={3}
                      value={ticketMessage}
                      onChange={(e) => setTicketMessage(e.target.value)}
                      placeholder="Describe the installation, download, or licence issue *"
                      className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
                    />
                    <button
                      type="submit"
                      disabled={submittingTicket}
                      className="w-full py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs cursor-pointer disabled:opacity-50"
                    >
                      {submittingTicket ? 'Sending...' : 'Submit Support Ticket'}
                    </button>
                  </form>

                  {tickets.length > 0 && (
                    <div className="space-y-2">
                      {tickets.map((t) => (
                        <div key={t.id} className="p-3 rounded-xl bg-slate-950 border border-slate-800 text-xs space-y-1">
                          <div className="flex justify-between font-mono">
                            <span className="text-cyan-300 font-bold">{t.ticket_ref}</span>
                            <span className="text-slate-400">{t.status}</span>
                          </div>
                          <div className="font-bold text-white">{t.subject}</div>
                          <p className="text-slate-400">{t.message}</p>
                          {t.admin_reply && (
                            <div className="mt-2 p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-emerald-200">
                              <span className="text-[10px] font-mono uppercase block text-emerald-400 mb-0.5">Staff Reply</span>
                              {t.admin_reply}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Refund Request Form & History */}
                <div className="space-y-4">
                  <form onSubmit={handleSubmitRefund} className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-3">
                    <h4 className="text-sm font-bold text-white flex items-center gap-2">
                      <RotateCcw className="w-4 h-4 text-rose-400" />
                      <span>Request Order Refund</span>
                    </h4>
                    <p className="text-[11px] text-slate-400">
                      Refund requests are reviewed by MADECC finance. Approved refunds automatically revoke issued licence keys.
                    </p>
                    <textarea
                      required
                      minLength={10}
                      rows={4}
                      disabled={!isPaid}
                      value={refundReason}
                      onChange={(e) => setRefundReason(e.target.value)}
                      placeholder={
                        isPaid
                          ? 'Explain the reason for your refund request (min. 10 characters) *'
                          : 'Only verified paid orders are eligible for refund requests.'
                      }
                      className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white disabled:opacity-50"
                    />
                    <button
                      type="submit"
                      disabled={!isPaid || submittingRefund}
                      className="w-full py-2.5 rounded-xl bg-rose-500/90 hover:bg-rose-500 text-white font-bold text-xs cursor-pointer disabled:opacity-40"
                    >
                      {submittingRefund ? 'Submitting...' : 'Submit Refund Request'}
                    </button>
                  </form>

                  {refunds.length > 0 && (
                    <div className="space-y-2">
                      {refunds.map((rf) => (
                        <div key={rf.id} className="p-3 rounded-xl bg-slate-950 border border-slate-800 text-xs space-y-1">
                          <div className="flex justify-between font-mono">
                            <span className="text-amber-300 font-bold">
                              {Number(rf.amount_xaf || 0).toLocaleString()} {order.currency || 'XAF'}
                            </span>
                            <span className="text-slate-300">{rf.status}</span>
                          </div>
                          <p className="text-slate-400">{rf.reason}</p>
                          {rf.admin_notes && (
                            <p className="text-[11px] text-slate-300 border-t border-slate-800 pt-1">
                              Finance note: {rf.admin_notes}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default MarketplaceCustomerPortalModal;
