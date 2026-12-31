import React, { useState, useEffect } from 'react';
import {
  Shield,
  FileText,
  Lock,
  CheckCircle2,
  ArrowLeft,
  ExternalLink,
  Building2,
  AlertTriangle,
  Scale,
  HardHat,
  Eye,
  FileCheck,
  Globe2,
  Database,
  Trash2,
  Printer,
  Calendar,
  MapPin,
  Mail,
  Phone,
  HelpCircle,
  Clock,
  ShieldCheck,
  Check
} from 'lucide-react';
import { useSiteSettings } from '../lib/SiteSettingsContext.tsx';
import { usePublicCorporateData } from './CorporatePublicOverview.tsx';
import { sanitizeCmsHtml } from '../lib/sanitizeHtml.ts';
import { useCmsSyncListener } from '../lib/cmsSync.ts';

export type LegalDocRouteType =
  | 'terms'
  | 'privacy'
  | 'safety'
  | 'cookies'
  | 'disclaimer'
  | 'copyright'
  | 'acceptable-use'
  | 'data-protection'
  | 'api-terms'
  | 'investor-disclaimer';

const ALL_LEGAL_LINKS: Array<{ slug: LegalDocRouteType; label: string }> = [
  { slug: 'privacy', label: 'Privacy Policy' },
  { slug: 'terms', label: 'Terms & Conditions' },
  { slug: 'cookies', label: 'Cookie Policy' },
  { slug: 'disclaimer', label: 'Disclaimer' },
  { slug: 'copyright', label: 'Copyright Notice' },
  { slug: 'acceptable-use', label: 'Acceptable Use' },
  { slug: 'data-protection', label: 'Data Protection' },
  { slug: 'api-terms', label: 'API Terms of Use' },
  { slug: 'investor-disclaimer', label: 'Investor & Partnership' },
  { slug: 'safety', label: 'Health & Safety (QHSE)' }
];

interface LegalPageProps {
  type: LegalDocRouteType;
  setCurrentTab: (tab: string) => void;
}

export default function LegalPage({ type, setCurrentTab }: LegalPageProps) {
  const { settings } = useSiteSettings();
  const { profile: corporateProfile } = usePublicCorporateData();
  const [copiedLink, setCopiedLink] = useState(false);
  const [cmsDoc, setCmsDoc] = useState<any | null>(null);
  const [cmsLoaded, setCmsLoaded] = useState(false);

  const fetchLegalDoc = () => {
    setCmsLoaded(false);
    fetch(`/api/cms/legal/${encodeURIComponent(type)}?mode=live`, { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.success && data.published && data.document) {
          setCmsDoc(data.document);
        } else if (data?.unpublished) {
          setCmsDoc(null);
        }
        setCmsLoaded(true);
      })
      .catch(() => {
        setCmsLoaded(true);
      });
  };

  useEffect(() => {
    setCmsDoc(null);
    fetchLegalDoc();
  }, [type]);

  useCmsSyncListener(['legal', 'pages'], () => {
    fetchLegalDoc();
  });

  const handleCopyPageUrl = () => {
    if (typeof window !== 'undefined') {
      navigator.clipboard.writeText(window.location.href);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2500);
    }
  };

  const handlePrint = () => {
    if (typeof window !== 'undefined') {
      window.print();
    }
  };

  const companyName = corporateProfile?.companyName || settings?.siteName || 'MADECC Group';
  const siteUrl = (typeof window !== 'undefined' ? window.location.origin : '') || 'https://madeccgroup.online';
  const officeAddress = corporateProfile?.displayLocation || 'Yaoundé, Centre Region, Republic of Cameroon';
  const primaryEmail = settings?.email || 'kreboya603@gmail.com';
  const secondaryEmail = settings?.secondaryEmail || 'Infomadeccconstruction@gmail.com';
  const primaryPhone = settings?.phone || '+237 671 06 35 11';
  const legalFormText = corporateProfile?.legalStatusBadge || 'Individual establishment registration pending';
  const rccmText = corporateProfile?.registrationNumber || 'Pending formal registration';
  const niuText =
    corporateProfile !== null
      ? corporateProfile.taxpayerNumber || 'Private / Pending disclosure'
      : settings?.niuTaxId || 'P030217852934P';

  return (
    <div className="min-h-screen py-10 px-4 sm:px-6 lg:px-8 max-w-5xl mx-auto">
      {/* Top Header & Navigation Breadcrumb */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          <button
            onClick={() => setCurrentTab('home')}
            className="inline-flex items-center gap-1.5 text-xs font-mono tracking-wider uppercase text-amber-400 hover:text-amber-300 bg-amber-500/10 hover:bg-amber-500/20 px-3.5 py-2 rounded-xl border border-amber-500/30 transition-all cursor-pointer shadow-sm"
            id="legal-back-to-home-btn"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to Home
          </button>

          <button
            onClick={handleCopyPageUrl}
            className="inline-flex items-center gap-1.5 text-xs font-mono text-slate-300 hover:text-white bg-slate-800/80 hover:bg-slate-800 px-3 py-2 rounded-xl border border-slate-700 transition cursor-pointer"
            title="Copy URL for Google AdSense or regulatory verification"
          >
            {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <ExternalLink className="w-3.5 h-3.5" />}
            <span>{copiedLink ? 'URL Copied!' : 'Copy Direct URL'}</span>
          </button>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={handlePrint}
            className="hidden sm:inline-flex items-center gap-1.5 text-xs font-mono text-slate-400 hover:text-white bg-slate-900 border border-slate-800 px-3 py-2 rounded-xl transition cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Print A4</span>
          </button>
          <div className="flex items-center gap-1.5 text-xs text-slate-400 font-mono">
            <Building2 className="w-3.5 h-3.5 text-amber-500" />
            <span className="font-semibold text-slate-300">MADECC GOVERNANCE</span>
          </div>
        </div>
      </div>

      {/* 4-Tab Legal Quick Navigation Switcher */}
      <div className="mb-8 grid grid-cols-2 sm:grid-cols-4 gap-2 p-1.5 bg-slate-950/80 border border-slate-800 rounded-2xl shadow-lg">
        <button
          onClick={() => setCurrentTab('terms')}
          className={`px-3 py-2.5 rounded-xl text-xs font-bold transition flex items-center justify-center gap-2 cursor-pointer ${
            type === 'terms'
              ? 'bg-amber-500 text-slate-950 shadow-md font-extrabold'
              : 'text-slate-400 hover:text-white hover:bg-slate-900'
          }`}
          id="tab-legal-terms"
        >
          <FileText className="w-4 h-4" />
          <span>Terms of Service</span>
        </button>

        <button
          onClick={() => setCurrentTab('privacy')}
          className={`px-3 py-2.5 rounded-xl text-xs font-bold transition flex items-center justify-center gap-2 cursor-pointer ${
            type === 'privacy'
              ? 'bg-amber-500 text-slate-950 shadow-md font-extrabold'
              : 'text-slate-400 hover:text-white hover:bg-slate-900'
          }`}
          id="tab-legal-privacy"
        >
          <Lock className="w-4 h-4" />
          <span>Privacy Policy</span>
        </button>

        <button
          onClick={() => setCurrentTab('safety')}
          className={`px-3 py-2.5 rounded-xl text-xs font-bold transition flex items-center justify-center gap-2 cursor-pointer ${
            type === 'safety'
              ? 'bg-amber-500 text-slate-950 shadow-md font-extrabold'
              : 'text-slate-400 hover:text-white hover:bg-slate-900'
          }`}
          id="tab-legal-safety"
        >
          <HardHat className="w-4 h-4" />
          <span>Health &amp; Safety (QHSE)</span>
        </button>

        <button
          onClick={() => setCurrentTab('data-deletion')}
          className="px-3 py-2.5 rounded-xl text-xs font-bold transition flex items-center justify-center gap-2 text-slate-400 hover:text-white hover:bg-slate-900 cursor-pointer"
          id="tab-legal-data-deletion"
        >
          <Trash2 className="w-4 h-4 text-red-400" />
          <span>Data Deletion</span>
        </button>
      </div>

      {/* Additional Legal & Governance Document Selector (All 10 Policies) */}
      <div className="mb-8 flex flex-wrap gap-1.5 justify-center">
        {ALL_LEGAL_LINKS.map((item) => (
          <button
            key={item.slug}
            onClick={() => setCurrentTab(item.slug)}
            className={`px-3 py-1.5 rounded-lg text-[11px] font-medium border transition cursor-pointer ${
              type === item.slug
                ? 'bg-amber-500/20 border-amber-500/50 text-amber-300 font-bold'
                : 'bg-slate-900/60 border-slate-800 text-slate-400 hover:text-white hover:border-slate-700'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* Main Document Card */}
      <article className="bg-slate-900/70 backdrop-blur-md border border-slate-800 rounded-3xl shadow-2xl overflow-hidden">
        {/* Banner Section */}
        <header className="p-6 sm:p-10 border-b border-slate-800 bg-gradient-to-br from-slate-900 via-slate-900 to-slate-950">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-4">
            <div className="flex items-center gap-4">
              <div className="w-14 h-14 rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400 shadow-inner shrink-0">
                {type === 'terms' ? <FileText className="w-7 h-7" /> : type === 'privacy' ? <Lock className="w-7 h-7" /> : type === 'safety' ? <HardHat className="w-7 h-7" /> : <Scale className="w-7 h-7" />}
              </div>
              <div>
                <span className="text-[11px] font-mono tracking-widest uppercase text-amber-400 font-bold block mb-1">
                  Official Corporate Governance Document
                </span>
                <h1 className="text-2xl sm:text-3xl font-black text-white tracking-tight leading-tight">
                  {cmsDoc?.title ||
                    (type === 'terms'
                      ? 'Terms of Service & Civil Engineering Master Agreement'
                      : type === 'privacy'
                      ? 'Comprehensive Privacy Policy & Advertising Cookie Statement'
                      : type === 'safety'
                      ? 'Quality, Health, Safety & Environmental (QHSE) Directive'
                      : ALL_LEGAL_LINKS.find((l) => l.slug === type)?.label || 'Legal & Compliance Policy')}
                </h1>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-y-2 gap-x-4 text-xs text-slate-400 pt-4 border-t border-slate-800/80 font-mono">
            <span className="flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5 text-amber-400" />
              Jurisdiction: Republic of Cameroon / CEMAC / OHADA
            </span>
            <span>•</span>
            <span className="flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-indigo-400" />
              {cmsDoc?.effectiveDate
                ? `Effective: ${cmsDoc.effectiveDate}${cmsDoc.lastUpdatedDate ? ` • Updated: ${cmsDoc.lastUpdatedDate}` : ''}`
                : 'Effective Date: February 2026 (Annual Review Cycle)'}
            </span>
            <span>•</span>
            <span className="text-emerald-400 flex items-center gap-1 font-bold">
              <CheckCircle2 className="w-3.5 h-3.5" />
              {cmsDoc
                ? `Published Live CMS Version v${cmsDoc.version || 1}`
                : type === 'terms'
                ? 'FIDIC / OHADA Compliant'
                : type === 'privacy'
                ? 'GDPR / Law No. 2010/012 / Google AdSense Compliant'
                : type === 'safety'
                ? 'OHSE & Environmental Policy Aligned (Cameroon Law No. 92/007)'
                : 'MADECC Governance Framework'}
            </span>
          </div>
        </header>

        {/* Content Body */}
        <div className="p-6 sm:p-10 space-y-10 text-slate-300 text-sm leading-relaxed">
          {/* LIVE PUBLISHED CMS LEGAL DOCUMENT OVERRIDE */}
          {cmsDoc?.contentHtml ? (
            <div className="space-y-6">
              {cmsDoc.requiresProfessionalReview && (
                <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200 flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  <div>
                    <strong>Legal Review Notice:</strong>{' '}
                    {cmsDoc.legalReviewWarning ||
                      'Legal documents should be reviewed by qualified legal counsel before public reliance.'}
                  </div>
                </div>
              )}
              {cmsDoc.summary && (
                <div className="p-4 rounded-xl bg-slate-950/70 border border-slate-800 text-xs text-slate-300">
                  {cmsDoc.summary}
                </div>
              )}
              <div
                className="prose prose-invert prose-sm max-w-none text-slate-200 leading-relaxed space-y-4"
                dangerouslySetInnerHTML={{ __html: sanitizeCmsHtml(cmsDoc.contentHtml) }}
              />
            </div>
          ) : (
            <>
              {/* BUILT-IN PLAIN-LANGUAGE FALLBACK FOR COOKIE POLICY */}
              {type === 'cookies' && (
                <div className="space-y-6 text-base leading-relaxed">
                  <div className="p-5 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-sm text-amber-200 leading-relaxed">
                    <strong>Cookie Policy Summary:</strong> This policy explains how {companyName} ({siteUrl}) uses cookies and similar browser storage technologies when you visit our website, read articles, or use our construction calculators.
                  </div>

                  <section className="space-y-3">
                    <h2 className="text-lg font-bold text-white">01. What Cookies Are</h2>
                    <p>
                      Cookies are small text files stored on your phone, tablet, or computer when you visit a website. They help websites remember your preferences, keep your account sign-in secure, measure site performance, and display relevant advertisements.
                    </p>
                  </section>

                  <section className="space-y-3">
                    <h2 className="text-lg font-bold text-white">02. Types of Cookies We Use</h2>
                    <ul className="list-disc pl-6 space-y-2 text-slate-200">
                      <li><strong>Essential &amp; Security Cookies:</strong> Required for core website functions, form submission security, CSRF protection, and authenticated admin or client portal sessions. These cannot be switched off.</li>
                      <li><strong>Preference Cookies:</strong> Remember your cookie consent choice and display settings so you do not have to re-select them on every visit.</li>
                      <li><strong>Analytics Cookies (when enabled):</strong> Help us understand which pages and calculators are most helpful so we can improve usability and speed.</li>
                      <li><strong>Advertising Cookies (Google AdSense):</strong> Third-party vendors, including Google, use cookies to serve ads based on a visitor&apos;s prior visits to this website or other websites. Google&apos;s use of advertising cookies enables it and its partners to serve ads to visitors based on their visits to {siteUrl} and other sites on the Internet.</li>
                    </ul>
                  </section>

                  <section className="space-y-3">
                    <h2 className="text-lg font-bold text-white">03. Managing Your Cookie &amp; Ad Preferences</h2>
                    <p>
                      You can manage or opt out of personalized advertising at any time through{' '}
                      <a href="https://adssettings.google.com/" target="_blank" rel="noopener noreferrer" className="text-amber-400 underline hover:text-amber-300">
                        Google Ads Settings
                      </a>{' '}
                      or{' '}
                      <a href="https://www.aboutads.info/choices/" target="_blank" rel="noopener noreferrer" className="text-amber-400 underline hover:text-amber-300">
                        AboutAds.info
                      </a>
                      . You can also block or delete cookies in your web browser settings. Disabling essential cookies may prevent login sessions or calculators from functioning properly.
                    </p>
                  </section>

                  <section className="space-y-3">
                    <h2 className="text-lg font-bold text-white">04. Authorized Advertising Verification (ads.txt)</h2>
                    <p>
                      {companyName} maintains a public <code>ads.txt</code> file at{' '}
                      <a href={`${siteUrl}/ads.txt`} className="text-amber-400 underline font-mono text-sm">
                        {siteUrl}/ads.txt
                      </a>{' '}
                      identifying authorized digital advertising sellers (Google publisher ID <code>pub-7227721489757915</code>). Ads are never intentionally placed on private login, admin terminal, or client portal screens.
                    </p>
                  </section>

                  <div className="p-5 rounded-2xl bg-slate-950/80 border border-slate-800 text-sm space-y-1.5 text-slate-300">
                    <div><strong>Operator:</strong> {companyName} ({legalFormText})</div>
                    <div><strong>Founder:</strong> {corporateProfile?.founderName || 'Kasah Rodrick Reboya'}</div>
                    <div><strong>Address:</strong> {officeAddress}</div>
                    <div><strong>Taxpayer ID (NIU):</strong> {niuText}</div>
                    <div><strong>Questions:</strong> <a href={`mailto:${primaryEmail}`} className="text-amber-400 underline">{primaryEmail}</a> • {primaryPhone}</div>
                  </div>
                </div>
              )}

              {/* BUILT-IN PLAIN-LANGUAGE FALLBACK FOR DISCLAIMER */}
              {type === 'disclaimer' && (
                <div className="space-y-6 text-base leading-relaxed">
                  <div className="p-5 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-sm text-amber-200 leading-relaxed">
                    <strong>Important Notice:</strong> Content, guides, articles, and automated cost estimators published on {companyName} ({siteUrl}) are provided for general educational and preliminary planning purposes only.
                  </div>

                  <section className="space-y-3">
                    <h2 className="text-lg font-bold text-white">01. Construction Cost Estimates &amp; Calculators</h2>
                    <p>
                      All figures generated by our budget calculators, quantity estimators, and regional cost guides are indicative feasibility ranges based on typical material and labor trends in Cameroon. Actual project costs depend on soil conditions, geotechnical investigations, structural calculations, topography, material price fluctuations, site access, statutory permits, and design revisions. No calculator output constitutes a binding contract or engineering quotation.
                    </p>
                  </section>

                  <section className="space-y-3">
                    <h2 className="text-lg font-bold text-white">02. Professional Engineering &amp; Legal Advice</h2>
                    <p>
                      Website articles and technical references do not replace a formal site inspection, stamped architectural/structural drawings, or counsel from qualified engineers, architects, surveyors, or attorneys. Before starting excavation, construction, or purchasing property, always obtain site-specific professional sign-off and applicable municipal building permits.
                    </p>
                  </section>

                  <section className="space-y-3">
                    <h2 className="text-lg font-bold text-white">03. Business Registration Disclosure</h2>
                    <p>
                      {companyName} operates from {officeAddress} as a founder-led enterprise ({legalFormText}; Taxpayer Identification Number NIU: {niuText}; Trade Register RCCM: {rccmText}). We disclose our current registration status transparently and update this portal as formal corporate milestones are completed.
                    </p>
                  </section>

                  <section className="space-y-3">
                    <h2 className="text-lg font-bold text-white">04. External Links &amp; Third-Party Services</h2>
                    <p>
                      This website may reference or link to third-party resources, software tools, payment channels, or advertisements. {companyName} does not control external websites and is not responsible for their availability, accuracy, or privacy practices.
                    </p>
                  </section>

                  <div className="p-5 rounded-2xl bg-slate-950/80 border border-slate-800 text-sm space-y-1.5 text-slate-300">
                    <div><strong>Contact Desk:</strong> <a href={`mailto:${primaryEmail}`} className="text-amber-400 underline">{primaryEmail}</a> • {primaryPhone}</div>
                    <div><strong>Location:</strong> {officeAddress}</div>
                  </div>
                </div>
              )}

              {/* BUILT-IN FALLBACK FOR OTHER GOVERNANCE ROUTES */}
              {type !== 'terms' &&
                type !== 'privacy' &&
                type !== 'safety' &&
                type !== 'cookies' &&
                type !== 'disclaimer' && (
                  <div className="space-y-6 text-base leading-relaxed">
                    <div className="p-5 rounded-2xl bg-slate-950/80 border border-slate-800 text-sm text-slate-200 leading-relaxed space-y-2">
                      <p className="font-bold text-amber-300">
                        {type === 'copyright' && 'Copyright & Intellectual Property Policy'}
                        {type === 'acceptable-use' && 'Acceptable Use Policy'}
                        {type === 'data-protection' && 'Data Protection & Security Summary'}
                        {type === 'api-terms' && 'Developer & API Usage Guidelines'}
                        {type === 'investor-disclaimer' && 'Investor & Partnership Information Disclaimer'}
                      </p>
                      {type === 'copyright' && (
                        <p>
                          All original text, site photographs, videos, brand marks, software interfaces, and engineering guides published on {siteUrl} belong to {companyName} unless credited otherwise. You may read, share links, and print single copies for personal non-commercial reference. Copying, re-uploading, or reselling our content or site media without written permission is prohibited.
                        </p>
                      )}
                      {type === 'acceptable-use' && (
                        <p>
                          Users agree to interact with {siteUrl} lawfully and respectfully. You must not attempt unauthorized access to admin or client portals, send spam or fraudulent inquiries, upload malicious files, scrape private data, disrupt site availability, or misrepresent your identity when submitting tender or consultation requests.
                        </p>
                      )}
                      {type === 'data-protection' && (
                        <p>
                          {companyName} applies HTTPS transport encryption, role-based access controls, audit logging, and encrypted storage for sensitive administrative credentials. We collect only the contact and project details needed to respond to inquiries, deliver client services, or operate requested accounts. To request access, correction, or deletion of your personal data, use our{' '}
                          <button type="button" onClick={() => setCurrentTab('data-deletion')} className="text-amber-400 underline cursor-pointer">
                            Data Deletion request page
                          </button>{' '}
                          or email <a href={`mailto:${primaryEmail}`} className="text-amber-400 underline">{primaryEmail}</a>.
                        </p>
                      )}
                      {type === 'api-terms' && (
                        <p>
                          Public endpoints and developer integrations provided by {companyName} must be used responsibly, within published rate limits, and solely for lawful applications. Automated abuse, credential sharing, reverse engineering of private portal routes, or bypassing authentication controls is strictly prohibited.
                        </p>
                      )}
                      {type === 'investor-disclaimer' && (
                        <p>
                          Any project concepts, service roadmaps, or market commentary published on {siteUrl} are informational only and do not constitute a public securities offering, solicitation, or guarantee of financial return. Formal commercial partnerships require direct verification and executed written agreements in Cameroon.
                        </p>
                      )}
                    </div>

                    <div className="p-5 rounded-2xl bg-slate-950/80 border border-slate-800 text-sm space-y-1.5 text-slate-300">
                      <div><strong>Enterprise:</strong> {companyName} ({legalFormText})</div>
                      <div><strong>Founder:</strong> {corporateProfile?.founderName || 'Kasah Rodrick Reboya'}</div>
                      <div><strong>Location:</strong> {officeAddress}</div>
                      <div><strong>Taxpayer Identification (NIU):</strong> {niuText}</div>
                      <div><strong>Trade Register (RCCM):</strong> {rccmText}</div>
                      <div><strong>Compliance Desk:</strong> <a href={`mailto:${primaryEmail}`} className="text-amber-400 underline">{primaryEmail}</a> • {primaryPhone}</div>
                    </div>
                  </div>
                )}

              {/* ================================================================= */}
              {/* TERMS OF SERVICE EXPANSION */}
              {/* ================================================================= */}
              {type === 'terms' && (
            <>
              <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200 leading-relaxed">
                <strong>Legal Agreement Overview:</strong> Welcome to the official web portal of {companyName} (<a href={siteUrl} className="text-amber-400 hover:underline font-mono">{siteUrl}</a>). These Terms of Service govern access to our engineering calculators, architectural galleries, tender submissions, and business development services. By accessing or using this website, you accept and agree to comply with these terms.
              </div>

              {/* 01 */}
              <section className="space-y-3">
                <h2 className="text-base font-bold text-white font-mono uppercase tracking-wider flex items-center gap-2">
                  <span className="text-amber-400 font-extrabold">01.</span> Corporate Entity &amp; Registration Disclosure
                </h2>
                <p>
                  {companyName} is a founder-led Cameroonian enterprise headquartered in {officeAddress} ({corporateProfile?.statusHeadline || 'currently undergoing formal business registration'}):
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-4 rounded-xl bg-slate-950/80 border border-slate-800 text-xs font-mono text-slate-300">
                  <div><strong>Legal Status:</strong> {legalFormText}</div>
                  <div><strong>Location:</strong> {officeAddress}</div>
                  <div><strong>Trade &amp; Credit Register (RCCM):</strong> {rccmText}</div>
                  <div><strong>Taxpayer Identification (NIU):</strong> {niuText}</div>
                  <div><strong>Founder / Owner:</strong> {corporateProfile?.founderName || 'Kasah Rodrick Reboya'} (100%)</div>
                  <div><strong>Planned Transition:</strong> {corporateProfile?.plannedLegalStructure || 'SARL'} (upon registration)</div>
                </div>
              </section>

              {/* 02 */}
              <section className="space-y-3">
                <h2 className="text-base font-bold text-white font-mono uppercase tracking-wider flex items-center gap-2">
                  <span className="text-amber-400 font-extrabold">02.</span> Scope of Services &amp; Digital Solutions
                </h2>
                <p>
                  Our digital portal and corporate practice encompass:
                </p>
                <ul className="list-disc pl-5 space-y-1.5 text-slate-300">
                  <li><strong>Structural Civil Engineering:</strong> Reinforced concrete (Eurocode 2, BAEL 91), structural steelwork, foundation engineering, and seismic resilience.</li>
                  <li><strong>Architectural Design &amp; 3D BIM:</strong> Comprehensive spatial planning, Building Information Modeling (BIM), and photorealistic renderings.</li>
                  <li><strong>Quantity Surveying &amp; BoQ Formulation:</strong> Bills of Quantities preparation, cost estimation benchmarks, and tender recap schedules.</li>
                  <li><strong>General Construction &amp; Turnkey Contracting:</strong> Commercial complexes, multi-family residences, industrial facilities, and public works infrastructure.</li>
                  <li><strong>SaaS Construction Tools:</strong> Cloud-based estimators, live project takeoffs, tenant workspaces, and digital contract verification.</li>
                </ul>
              </section>

              {/* 03 */}
              <section className="space-y-3">
                <h2 className="text-base font-bold text-white font-mono uppercase tracking-wider flex items-center gap-2">
                  <span className="text-amber-400 font-extrabold">03.</span> Interactive Estimators &amp; Budget Calculators Disclaimer
                </h2>
                <p>
                  All figures generated by our interactive construction calculators (including the Project Budget Calculator, Construction Cost Guide 2026, and labor cost models) represent preliminary feasibility estimates based on standardized regional metrics in Central Africa (FCFA / XAF).
                </p>
                <p className="text-xs text-slate-400">
                  These automated estimates do not constitute binding engineering quotations until a certified {companyName} engineer has conducted on-site geotechnical borehole analysis, cadastral topography verification, and executed a formal contract instrument.
                </p>
              </section>

              {/* 04 */}
              <section className="space-y-3">
                <h2 className="text-base font-bold text-white font-mono uppercase tracking-wider flex items-center gap-2">
                  <span className="text-amber-400 font-extrabold">04.</span> Commercial Terms, Payments &amp; Document Download Fees
                </h2>
                <p>
                  All commercial financial transactions on this website are conducted in Central African CFA Francs (XAF) or agreed international currencies:
                </p>
                <ul className="list-disc pl-5 space-y-2 text-slate-300">
                  <li><strong>Official Document Downloads (999 XAF &amp; 2,199 XAF):</strong> Specialized technical guides (such as the Navigation Manual and Buyer Brand Handover Manual) require receipt authentication or a nominal administrative fee of 999 XAF prior to PDF generation. Certified BOQ tender receipts carry a verified gate fee of 2,199 XAF.</li>
                  <li><strong>Authorized Payment Channels:</strong> Payments may be remitted via MTN Mobile Money, Orange Money, or direct corporate bank wire to {companyName}'s designated accounts as listed in our secure checkout gate.</li>
                  <li><strong>Invoicing &amp; Receipts:</strong> Every completed payment generates an immutable digital receipt record equipped with a verifiable cryptographic transaction hash.</li>
                  <li><strong>Refund Policy:</strong> Downloadable electronic documents, architectural CAD models, and customized BoQ sheets are deemed delivered upon file generation and are non-refundable. For physical construction milestones, refunds are governed by the specific project milestone escrow clauses.</li>
                </ul>
              </section>

              {/* 05 */}
              <section className="space-y-3">
                <h2 className="text-base font-bold text-white font-mono uppercase tracking-wider flex items-center gap-2">
                  <span className="text-amber-400 font-extrabold">05.</span> Client Responsibilities, Site Access &amp; Permits
                </h2>
                <p>
                  Prior to physical mobilization on any construction site, the Client warrants that:
                </p>
                <ul className="list-disc pl-5 space-y-1.5 text-slate-300">
                  <li>The Client holds unencumbered legal title (Titre Foncier) or registered leasehold rights to the parcel of land.</li>
                  <li>All requisite statutory urban development permits have been secured from the Ministry of Housing and Urban Development (MINDDHU) and municipal councils (Communauté Urbaine).</li>
                  <li>Safe, unobstructed vehicular and heavy machinery access is provided to the site boundary for earthmovers, concrete transit mixers, and delivery cranes.</li>
                </ul>
              </section>

              {/* 06 */}
              <section className="space-y-3">
                <h2 className="text-base font-bold text-white font-mono uppercase tracking-wider flex items-center gap-2">
                  <span className="text-amber-400 font-extrabold">06.</span> Intellectual Property &amp; Technical Rights
                </h2>
                <p>
                  All engineering drawings, structural calculations, CAD blueprints, proprietary software source code, photographic assets, corporate logos, and editorial publications hosted on <a href={siteUrl} className="text-amber-400 hover:underline">{siteUrl}</a> are the exclusive intellectual property of {companyName} and protected under the African Intellectual Property Organization (OAPI) Bangui Agreement.
                </p>
                <p className="text-xs text-slate-400">
                  Users are granted a limited, personal, non-transferable license to view and download technical materials solely for project evaluation. Reproduction, reverse engineering, redistribution, or resale of our proprietary estimation engines or structural designs without written consent is strictly prohibited.
                </p>
              </section>

              {/* 07 */}
              <section className="space-y-3">
                <h2 className="text-base font-bold text-white font-mono uppercase tracking-wider flex items-center gap-2">
                  <span className="text-amber-400 font-extrabold">07.</span> Contractor Warranties &amp; Decennial Liability (Garantie Décennale)
                </h2>
                <p>
                  {companyName} stands behind the structural integrity of its executed projects:
                </p>
                <ul className="list-disc pl-5 space-y-1.5 text-slate-300">
                  <li><strong>Ten-Year Structural Warranty (Article 1792 &amp; 2270 of the Civil Code):</strong> All load-bearing elements, reinforced concrete foundations, columns, beams, and slabs are covered by a mandatory 10-year statutory warranty against structural collapse or fundamental defect.</li>
                  <li><strong>Two-Year Mechanical &amp; Electrical Warranty (Garantie de Bon Fonctionnement):</strong> MEP installations, hydraulic piping, electrical switchboards, and solar PV integrations are guaranteed for 24 months post-commissioning.</li>
                  <li><strong>One-Year Complete Completion Guarantee (Garantie de Parfait Achèvement):</strong> Minor aesthetic, plaster, or paint finishes are repaired promptly upon formal handover notice.</li>
                </ul>
              </section>

              {/* 08 */}
              <section className="space-y-3">
                <h2 className="text-base font-bold text-white font-mono uppercase tracking-wider flex items-center gap-2">
                  <span className="text-amber-400 font-extrabold">08.</span> Third-Party Links, Tools &amp; Advertising Disclosures
                </h2>
                <p>
                  Our digital portal may display hyperlinks to third-party engineering software, government gazettes, regulatory portals (MINDDHU, MINEPDED), and automated advertisements provided by Google AdSense. {companyName} does not endorse or assume liability for the content, privacy practices, or commercial terms of external third-party sites.
                </p>
              </section>

              {/* 09 */}
              <section className="space-y-3">
                <h2 className="text-base font-bold text-white font-mono uppercase tracking-wider flex items-center gap-2">
                  <span className="text-amber-400 font-extrabold">09.</span> Limitation of Liability &amp; Force Majeure
                </h2>
                <p>
                  To the maximum extent permitted under applicable law, {companyName} shall not be held liable for indirect, incidental, consequential, or punitive damages arising out of website usage, temporary service downtime, or delays caused by events of Force Majeure (including catastrophic climatic events, geological earthquakes, national supply chain embargoes, civil unrest, or statutory labor strikes).
                </p>
              </section>

              {/* 10 */}
              <section className="space-y-3">
                <h2 className="text-base font-bold text-white font-mono uppercase tracking-wider flex items-center gap-2">
                  <span className="text-amber-400 font-extrabold">10.</span> Dispute Resolution &amp; Governing Law
                </h2>
                <p>
                  These Terms of Service and any contractual disputes arising therefrom shall be governed by, construed, and enforced in accordance with the substantive laws of the <strong>Republic of Cameroon</strong> and the uniform acts of the <strong>Organisation for the Harmonisation of Business Law in Africa (OHADA)</strong>.
                </p>
                <p className="text-xs text-slate-400">
                  Any controversy or claim that cannot be amicably settled within thirty (30) calendar days through good-faith executive conciliation shall be submitted to the exclusive jurisdiction of the competent Commercial Court of Douala or High Court of Yaoundé.
                </p>
              </section>

              {/* 11 */}
              <section className="space-y-3">
                <h2 className="text-base font-bold text-white font-mono uppercase tracking-wider flex items-center gap-2">
                  <span className="text-amber-400 font-extrabold">11.</span> Official Legal Notice &amp; Contact Information
                </h2>
                <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 text-xs font-mono space-y-1.5 text-slate-300">
                  <p><strong>Enterprise Name:</strong> {companyName} ({legalFormText})</p>
                  <p><strong>Founder / Principal:</strong> {corporateProfile?.founderName || 'Kasah Rodrick Reboya'}</p>
                  <p><strong>Location:</strong> {officeAddress}</p>
                  <p><strong>Official Inquiries:</strong> <a href={`mailto:${primaryEmail}`} className="text-amber-400 underline">{primaryEmail}</a> / <a href={`mailto:${secondaryEmail}`} className="text-amber-400 underline">{secondaryEmail}</a></p>
                  <p><strong>Telephone / WhatsApp Hotline:</strong> {primaryPhone}</p>
                </div>
              </section>
            </>
          )}

          {/* ================================================================= */}
          {/* PRIVACY POLICY EXPANSION (ADSENSE COMPLIANT) */}
          {/* ================================================================= */}
          {type === 'privacy' && (
            <>
              <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200 leading-relaxed">
                <strong>Data Privacy Commitment:</strong> {companyName} ("we", "our", or "us") is dedicated to safeguarding the privacy, confidentiality, and data sovereignty of all visitors, clients, and partners. This Privacy Policy outlines our data handling practices in strict compliance with the <strong>Republic of Cameroon Law No. 2010/012 of 21 December 2010 on Cybersecurity and Cybercriminality</strong>, the <strong>General Data Protection Regulation (GDPR)</strong>, the <strong>ePrivacy Directive</strong>, and <strong>Google Publisher Policies</strong>.
              </div>

              {/* 01 */}
              <section className="space-y-3">
                <h2 className="text-base font-bold text-white font-mono uppercase tracking-wider flex items-center gap-2">
                  <span className="text-amber-400 font-extrabold">01.</span> Data Controller &amp; Contact Information
                </h2>
                <p>
                  The legal entity responsible for the collection, storage, and processing of personal data across <a href={siteUrl} className="text-amber-400 hover:underline">{siteUrl}</a> is:
                </p>
                <div className="p-4 rounded-xl bg-slate-950/80 border border-slate-800 text-xs font-mono space-y-1 text-slate-300">
                  <p><strong>Data Controller:</strong> {companyName} ({legalFormText})</p>
                  <p><strong>Location:</strong> {officeAddress}</p>
                  <p><strong>Data Protection Contact:</strong> {corporateProfile?.founderName || 'Kasah Rodrick Reboya'}</p>
                  <p><strong>Direct Email:</strong> <a href={`mailto:${primaryEmail}`} className="text-amber-400 underline">{primaryEmail}</a></p>
                  <p><strong>Self-Service Erasure Portal:</strong> <button onClick={() => setCurrentTab('data-deletion')} className="text-amber-400 underline cursor-pointer font-bold">https://madeccgroup.online/data-deletion</button></p>
                </div>
              </section>

              {/* 02 */}
              <section className="space-y-3">
                <h2 className="text-base font-bold text-white font-mono uppercase tracking-wider flex items-center gap-2">
                  <span className="text-amber-400 font-extrabold">02.</span> Categories of Personal Data Collected
                </h2>
                <p>
                  We collect only the data necessary to provide structural engineering calculations, quote submissions, client onboarding, and secure platform performance:
                </p>
                <ul className="list-disc pl-5 space-y-2 text-slate-300">
                  <li><strong>Identification &amp; Contact Data:</strong> Full name, professional title, corporate affiliation, email address, telephone/WhatsApp contact details.</li>
                  <li><strong>Engineering &amp; Project Documentation:</strong> Architectural drawings, CAD models, cadastral coordinate boundaries, site photos, geotechnical test findings, and Bill of Quantities (BoQ) parameters.</li>
                  <li><strong>Commercial &amp; Transactional Data:</strong> Payment transaction references, MoMo/Orange Money verification records, billing addresses, and invoice download receipts (we do NOT store credit card CVV codes or Mobile Money PINs).</li>
                  <li><strong>Technical &amp; Telemetry Data:</strong> IP address, browser type and version, language preferences, operating system, referral URLs, time spent per page, and cryptographic CSRF tokens.</li>
                </ul>
              </section>

              {/* 03 */}
              <section className="space-y-3">
                <h2 className="text-base font-bold text-white font-mono uppercase tracking-wider flex items-center gap-2">
                  <span className="text-amber-400 font-extrabold">03.</span> Legal Bases for Processing Under Global Standards
                </h2>
                <p>
                  We process personal data only when authorized by applicable statutory grounds:
                </p>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                  <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-1">
                    <strong className="text-amber-400 font-mono">1. Performance of Contract:</strong>
                    <p className="text-slate-300">Formulating accurate engineering proposals, executing FIDIC construction agreements, and delivering structural calculations.</p>
                  </div>
                  <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-1">
                    <strong className="text-emerald-400 font-mono">2. Statutory Legal Obligations:</strong>
                    <p className="text-slate-300">Complying with civil engineering public safety regulations, tax invoicing, building permit records (MINDDHU), and labour codes.</p>
                  </div>
                  <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-1">
                    <strong className="text-cyan-400 font-mono">3. Legitimate Interests:</strong>
                    <p className="text-slate-300">Securing our network infrastructure against DDoS/CSRF exploits, optimizing estimator performance, and preventing fraudulent tenders.</p>
                  </div>
                  <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-1">
                    <strong className="text-indigo-400 font-mono">4. Explicit Consent:</strong>
                    <p className="text-slate-300">Distributing engineering market newsletters, corporate quarterly magazines, and setting personalized advertising cookies via Google AdSense.</p>
                  </div>
                </div>
              </section>

              {/* 04 - MANDATORY GOOGLE ADSENSE SECTION */}
              <section className="space-y-4 p-5 rounded-2xl bg-slate-950/90 border-2 border-amber-500/40">
                <div className="flex items-center gap-2 text-amber-400 font-mono font-bold text-sm uppercase">
                  <ShieldCheck className="w-5 h-5" />
                  <span>04. Google AdSense, DoubleClick Cookies &amp; Third-Party Advertising</span>
                </div>

                <p className="text-xs text-slate-300 leading-relaxed">
                  To support our free technical resources, engineering budget estimators, and peer-reviewed building code publications, {companyName} partners with Google and third-party advertising networks to display advertisements on <a href={siteUrl} className="text-amber-400 hover:underline">{siteUrl}</a>.
                </p>

                <div className="space-y-3 text-xs text-slate-300">
                  <div className="p-3 rounded-xl bg-slate-900 border border-slate-800 space-y-1.5">
                    <h4 className="font-bold text-white font-mono uppercase tracking-wide">A. Third-Party Vendors &amp; Google:</h4>
                    <p>
                      Google, as a third-party vendor, uses cookies to serve ads on our site. Google's use of advertising cookies (such as the DoubleClick DART cookie) enables it and its advertising partners to serve personalized ads to our users based on their visits to our site and/or other sites across the Internet.
                    </p>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-900 border border-slate-800 space-y-1.5">
                    <h4 className="font-bold text-white font-mono uppercase tracking-wide">B. Personalized Advertising Opt-Out:</h4>
                    <p>
                      Users may opt out of personalized advertising at any time by visiting the official Google Ads Settings portal:
                    </p>
                    <a
                      href="https://www.google.com/settings/ads"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-amber-400 font-bold underline hover:text-amber-300"
                    >
                      <span>https://www.google.com/settings/ads (Google Ads Settings)</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-900 border border-slate-800 space-y-1.5">
                    <h4 className="font-bold text-white font-mono uppercase tracking-wide">C. Network Advertising Initiative &amp; Global Opt-Outs:</h4>
                    <p>
                      Alternatively, visitors can opt out of a third-party vendor's use of cookies for personalized advertising by visiting the industry opt-out portals:
                    </p>
                    <ul className="list-disc pl-5 space-y-1 mt-1">
                      <li>
                        <strong>Network Advertising Initiative (NAI):</strong>{' '}
                        <a href="https://www.aboutads.info" target="_blank" rel="noopener noreferrer" className="text-amber-400 underline">www.aboutads.info</a>
                      </li>
                      <li>
                        <strong>Digital Advertising Alliance (DAA):</strong>{' '}
                        <a href="https://youradchoices.com" target="_blank" rel="noopener noreferrer" className="text-amber-400 underline">youradchoices.com</a>
                      </li>
                      <li>
                        <strong>European Interactive Digital Advertising Alliance (EDAA):</strong>{' '}
                        <a href="https://www.youronlinechoices.eu" target="_blank" rel="noopener noreferrer" className="text-amber-400 underline">www.youronlinechoices.eu</a>
                      </li>
                    </ul>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-900 border border-slate-800 space-y-1.5">
                    <h4 className="font-bold text-white font-mono uppercase tracking-wide">D. Log Files &amp; Web Beacons:</h4>
                    <p>
                      Like most standard web servers, our hosting environment utilizes log files. These files log visitors to the site—usually a standard procedure for hosting companies and part of hosting services' analytics. The information inside the log files includes internet protocol (IP) addresses, browser type, Internet Service Provider (ISP), date/time stamps, referring/exit pages, and possibly the number of clicks. This information is used to analyze trends, administer the site, track user movement around the site, and gather demographic information. IP addresses and other such information are not linked to any information that is personally identifiable.
                    </p>
                  </div>
                </div>
              </section>

              {/* 05 - COOKIE MATRIX */}
              <section className="space-y-3">
                <h2 className="text-base font-bold text-white font-mono uppercase tracking-wider flex items-center gap-2">
                  <span className="text-amber-400 font-extrabold">05.</span> Exhaustive Cookie Classification Table
                </h2>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left border border-slate-800 rounded-xl overflow-hidden">
                    <thead className="bg-slate-950 font-mono text-[11px] uppercase text-slate-300">
                      <tr>
                        <th className="p-3 border-b border-slate-800">Category</th>
                        <th className="p-3 border-b border-slate-800">Purpose</th>
                        <th className="p-3 border-b border-slate-800">Provider</th>
                        <th className="p-3 border-b border-slate-800">Duration</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800 text-slate-300">
                      <tr>
                        <td className="p-3 font-bold text-amber-400">Strictly Necessary</td>
                        <td className="p-3">Session management, CSRF attack prevention, theme preference.</td>
                        <td className="p-3 font-mono">{companyName}</td>
                        <td className="p-3 font-mono">Session / 1 Year</td>
                      </tr>
                      <tr>
                        <td className="p-3 font-bold text-emerald-400">Functional</td>
                        <td className="p-3">Language selection (EN/FR), budget calculator state preservation.</td>
                        <td className="p-3 font-mono">{companyName}</td>
                        <td className="p-3 font-mono">1 Year</td>
                      </tr>
                      <tr>
                        <td className="p-3 font-bold text-cyan-400">Analytics &amp; Performance</td>
                        <td className="p-3">Aggregated traffic analysis, error monitoring, and page load telemetry.</td>
                        <td className="p-3 font-mono">Internal Telemetry</td>
                        <td className="p-3 font-mono">90 Days</td>
                      </tr>
                      <tr>
                        <td className="p-3 font-bold text-indigo-400">Advertising &amp; AdSense</td>
                        <td className="p-3">DoubleClick DART cookies serving relevant ads &amp; frequency capping.</td>
                        <td className="p-3 font-mono">Google LLC</td>
                        <td className="p-3 font-mono">Up to 24 Months</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </section>

              {/* 06 */}
              <section className="space-y-3">
                <h2 className="text-base font-bold text-white font-mono uppercase tracking-wider flex items-center gap-2">
                  <span className="text-amber-400 font-extrabold">06.</span> Statutory Data Retention Schedule
                </h2>
                <p>
                  We store personal and technical records strictly according to statutory retention schedules:
                </p>
                <ul className="list-disc pl-5 space-y-1.5 text-slate-300">
                  <li><strong>Civil Engineering &amp; Structural Archives:</strong> Retained for a minimum of <strong>ten (10) years</strong> post-handover to satisfy decennial liability (Garantie Décennale) under Article 1792 of the Civil Code.</li>
                  <li><strong>Client Quote Inquiries &amp; Communications:</strong> Retained for three (3) years following last active contact.</li>
                  <li><strong>Security &amp; Web Server Logs:</strong> Retained for thirty (30) days and then automatically scrubbed.</li>
                </ul>
              </section>

              {/* 07 */}
              <section className="space-y-3">
                <h2 className="text-base font-bold text-white font-mono uppercase tracking-wider flex items-center gap-2">
                  <span className="text-amber-400 font-extrabold">07.</span> Your Rights &amp; Self-Service Data Deletion Portal
                </h2>
                <p>
                  Under Cameroon Law No. 2010/012 and international data protection regulations (GDPR/CCPA), you retain the following enforceable rights:
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
                    <strong className="text-amber-400">• Right to Access &amp; Portability:</strong> Request a complete copy of all your stored profile data in machine-readable JSON format.
                  </div>
                  <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
                    <strong className="text-emerald-400">• Right to Rectification:</strong> Request correction of inaccurate personal contact numbers, corporate titles, or email records.
                  </div>
                  <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
                    <strong className="text-red-400">• Right to Erasure ("To Be Forgotten"):</strong> Request immediate and permanent purging of your account, consultation history, and contact logs.
                  </div>
                  <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
                    <strong className="text-cyan-400">• Right to Withdraw Consent:</strong> Revoke cookie permissions or unsubscribe from marketing newsletters with 1 click.
                  </div>
                </div>

                <div className="mt-4 p-4 rounded-xl bg-red-500/10 border border-red-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                  <div>
                    <h4 className="font-bold text-white font-mono uppercase">Need to request immediate data deletion?</h4>
                    <p className="text-slate-300">Use our dedicated automated erasure portal to submit and track your request.</p>
                  </div>
                  <button
                    onClick={() => setCurrentTab('data-deletion')}
                    className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white font-bold text-xs flex items-center justify-center gap-1.5 transition shrink-0 cursor-pointer shadow-md"
                    id="btn-goto-data-deletion"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Open Data Deletion Portal (/data-deletion)</span>
                  </button>
                </div>
              </section>
            </>
          )}

          {/* ================================================================= */}
          {/* HEALTH AND SAFETY STATEMENT (QHSE DIRECTIVE) */}
          {/* ================================================================= */}
          {type === 'safety' && (
            <>
              <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-200 leading-relaxed">
                <strong>Executive Zero-Harm Charter:</strong> At {companyName}, the health, safety, and physical well-being of our engineers, construction artisans, subcontractors, clients, and host communities take absolute precedence over commercial milestones. We operate a strict Zero-Harm policy in accordance with the <strong>Republic of Cameroon Labour Code (Law No. 92/007)</strong> and workplace safety and environmental management practices aligned with <strong>ISO 45001</strong> and <strong>ISO 14001</strong> frameworks.
              </div>

              {/* 01 */}
              <section className="space-y-3">
                <h2 className="text-base font-bold text-white font-mono uppercase tracking-wider flex items-center gap-2">
                  <span className="text-amber-400 font-extrabold">01.</span> Statutory Governance &amp; Institutional Oversight
                </h2>
                <p>
                  Our Quality, Health, Safety &amp; Environment (QHSE) Directorate enforces safety compliance across every construction site in Central Africa in direct collaboration with:
                </p>
                <ul className="list-disc pl-5 space-y-1.5 text-slate-300">
                  <li><strong>Ministry of Labour and Social Security (MINTSS):</strong> Workplace safety inspections, labor hygiene decrees, and occupational accident audits.</li>
                  <li><strong>Caisse Nationale de Prévoyance Sociale (CNPS):</strong> Worker social insurance, occupational illness prevention, and hazard risk mitigation.</li>
                  <li><strong>Ministry of Environment, Protection of Nature and Sustainable Development (MINEPDED):</strong> Environmental Impact Assessments (EIA), site water drainage compliance, and eco-auditing.</li>
                  <li><strong>Ministry of Public Works (MINTP) &amp; MINDDHU:</strong> Structural engineering safety norms and urban zoning compliance.</li>
                </ul>
              </section>

              {/* 02 */}
              <section className="space-y-3">
                <h2 className="text-base font-bold text-white font-mono uppercase tracking-wider flex items-center gap-2">
                  <span className="text-amber-400 font-extrabold">02.</span> Mandatory Site Personal Protective Equipment (PPE) Matrix
                </h2>
                <p>
                  No worker, engineer, client representative, or official visitor may cross the access threshold of any {companyName} project site without active, compliant PPE meeting international certified standards:
                </p>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left border border-slate-800 rounded-xl overflow-hidden">
                    <thead className="bg-slate-950 font-mono text-[11px] uppercase text-slate-300">
                      <tr>
                        <th className="p-3 border-b border-slate-800">Equipment Type</th>
                        <th className="p-3 border-b border-slate-800">Certification Standard</th>
                        <th className="p-3 border-b border-slate-800">Operational Application</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800 text-slate-300">
                      <tr>
                        <td className="p-3 font-bold text-white">Safety Hard Hats</td>
                        <td className="p-3 font-mono text-amber-400">EN 397 / ANSI Z89.1</td>
                        <td className="p-3">Mandatory 100% of the time across all operational zones. Color-coded (White: Engineers/Management, Yellow: Artisans, Blue: Visitors).</td>
                      </tr>
                      <tr>
                        <td className="p-3 font-bold text-white">Safety Footwear</td>
                        <td className="p-3 font-mono text-amber-400">EN ISO 20345 (S3/S5)</td>
                        <td className="p-3">Steel-toe or composite cap (200J impact resistance), puncture-proof steel midsole plate, slip-resistant oil-proof sole.</td>
                      </tr>
                      <tr>
                        <td className="p-3 font-bold text-white">Fall Arrest Harness</td>
                        <td className="p-3 font-mono text-amber-400">EN 361 &amp; EN 358</td>
                        <td className="p-3">Full-body harness with energy-absorbing double lanyard and scaffolding hooks for elevation work exceeding 1.8 meters.</td>
                      </tr>
                      <tr>
                        <td className="p-3 font-bold text-white">High-Visibility Apparel</td>
                        <td className="p-3 font-mono text-amber-400">EN ISO 20471 (Class 2/3)</td>
                        <td className="p-3">Reflective fluorescent vests/coveralls required on all civil works near heavy machinery and traffic thoroughfares.</td>
                      </tr>
                      <tr>
                        <td className="p-3 font-bold text-white">Eye &amp; Face Protection</td>
                        <td className="p-3 font-mono text-amber-400">EN 166 (Grade 1B)</td>
                        <td className="p-3">Safety goggles during concrete chiseling, stone cutting, welding shields, and chemical handling.</td>
                      </tr>
                      <tr>
                        <td className="p-3 font-bold text-white">Respiratory Protection</td>
                        <td className="p-3 font-mono text-amber-400">EN 149 (FFP2 / FFP3)</td>
                        <td className="p-3">Particulate respirators during dry cement mixing, demolition, and aggregate batching.</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </section>

              {/* 03 */}
              <section className="space-y-3">
                <h2 className="text-base font-bold text-white font-mono uppercase tracking-wider flex items-center gap-2">
                  <span className="text-amber-400 font-extrabold">03.</span> High-Risk Construction Operations Standards
                </h2>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                  <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-1.5">
                    <h4 className="font-bold text-amber-400 font-mono uppercase flex items-center gap-1.5">
                      <AlertTriangle className="w-4 h-4" /> Work at Elevation &amp; Scaffolding
                    </h4>
                    <p className="text-slate-300">
                      All scaffolds are erected by certified riggers under EN 12811 standards with double guardrails, toe boards, and green "SCAFFTAG" certification tags inspected weekly. 100% tie-off mandatory.
                    </p>
                  </div>

                  <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-1.5">
                    <h4 className="font-bold text-amber-400 font-mono uppercase flex items-center gap-1.5">
                      <AlertTriangle className="w-4 h-4" /> Deep Excavation &amp; Ground Shoring
                    </h4>
                    <p className="text-slate-300">
                      Trenches exceeding 1.2 meters deep must be battered, benched, or shored with structural trench boxes. Daily geotechnical soil stability inspections are conducted after tropical rainfall.
                    </p>
                  </div>

                  <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-1.5">
                    <h4 className="font-bold text-amber-400 font-mono uppercase flex items-center gap-1.5">
                      <AlertTriangle className="w-4 h-4" /> Heavy Machinery &amp; Tower Cranes
                    </h4>
                    <p className="text-slate-300">
                      Crane operators hold verified CACES/ONIGC credentials. Lifting accessories (wire ropes, slings, shackles) undergo statutory load testing every six months. Exclusion swing radius strictly barricaded.
                    </p>
                  </div>

                  <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-1.5">
                    <h4 className="font-bold text-amber-400 font-mono uppercase flex items-center gap-1.5">
                      <AlertTriangle className="w-4 h-4" /> Electrical Safety &amp; Lockout/Tagout
                    </h4>
                    <p className="text-slate-300">
                      Temporary site generators, distribution boards, and transformers feature 30mA residual current circuit breakers (RCCBs). Lockout/Tagout (LOTO) protocols enforced during substation tie-ins.
                    </p>
                  </div>
                </div>
              </section>

              {/* 04 */}
              <section className="space-y-3">
                <h2 className="text-base font-bold text-white font-mono uppercase tracking-wider flex items-center gap-2">
                  <span className="text-amber-400 font-extrabold">04.</span> Daily Toolbox Talks &amp; Worker Inductions
                </h2>
                <p>
                  Before commencing shift work at 07:30 WAT every morning, Site Safety Engineers lead mandatory 15-minute <strong>Toolbox Safety Talks</strong> covering the specific hazard risks of that day's scheduled tasks (concrete pumping, rebar tying, trenching, or crane hoisting).
                </p>
                <p className="text-xs text-slate-400">
                  Every newly arriving artisan, engineer, or subcontractor must complete a 2-hour site safety induction, signed into the statutory site safety registry before receiving their biometric site badge.
                </p>
              </section>

              {/* 05 */}
              <section className="space-y-3">
                <h2 className="text-base font-bold text-white font-mono uppercase tracking-wider flex items-center gap-2">
                  <span className="text-amber-400 font-extrabold">05.</span> Emergency Medical Response &amp; Medevac Protocols
                </h2>
                <p>
                  Every operational construction site is equipped with:
                </p>
                <ul className="list-disc pl-5 space-y-1.5 text-slate-300">
                  <li>Fully stocked First Aid trauma stations staffed by certified first-aid responders (SST - Sauveteur Secouriste du Travail).</li>
                  <li>Dedicated emergency evacuation vehicles (ambulance agreements with regional referral hospitals in Yaoundé and Douala).</li>
                  <li>Chemical eyewash stations and fire suppression equipment (ABC dry powder and CO2 extinguishers) inspected monthly.</li>
                  <li>Automated emergency siren system for site evacuation drills conducted quarterly.</li>
                </ul>
              </section>

              {/* 06 */}
              <section className="space-y-3">
                <h2 className="text-base font-bold text-white font-mono uppercase tracking-wider flex items-center gap-2">
                  <span className="text-amber-400 font-extrabold">06.</span> Environmental Sustainability &amp; Circular Waste Management
                </h2>
                <p>
                  Aligned with ISO 14001 environmental management principles, {companyName} works to minimize ecological disruption:
                </p>
                <ul className="list-disc pl-5 space-y-1.5 text-slate-300">
                  <li><strong>Concrete Crushing &amp; Aggregate Recycling:</strong> Demolition concrete is crushed into aggregate sub-bases for haul roads and foundation leveling.</li>
                  <li><strong>Erosion &amp; Sediment Control:</strong> Silt fences, retention ponds, and sustainable urban drainage systems (SUDS) are deployed to safeguard natural river courses.</li>
                  <li><strong>Hazardous Fluid Containment:</strong> Generator diesel storage, formwork release oils, and chemical admixtures are positioned within 110% capacity secondary bunded retention sumps.</li>
                </ul>
              </section>
            </>
          )}
            </>
          )}
        </div>

        {/* Footer Info & Verification Bar */}
        <footer className="p-6 bg-slate-950 border-t border-slate-800 flex flex-col md:flex-row items-center justify-between gap-4 text-xs text-slate-400">
          <div className="flex flex-wrap items-center gap-2">
            <span>Official Legal Route:</span>
            <span className="font-mono text-amber-400 bg-slate-900 px-2 py-0.5 rounded border border-slate-800">
              {siteUrl}/{type}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            <button
              onClick={() => setCurrentTab('terms')}
              className={`min-h-[44px] px-2 hover:text-amber-400 transition cursor-pointer ${type === 'terms' ? 'text-amber-400 font-bold' : ''}`}
            >
              Terms of Service
            </button>
            <span aria-hidden="true">•</span>
            <button
              onClick={() => setCurrentTab('privacy')}
              className={`min-h-[44px] px-2 hover:text-amber-400 transition cursor-pointer ${type === 'privacy' ? 'text-amber-400 font-bold' : ''}`}
            >
              Privacy Policy
            </button>
            <span aria-hidden="true">•</span>
            <button
              onClick={() => setCurrentTab('cookies')}
              className={`min-h-[44px] px-2 hover:text-amber-400 transition cursor-pointer ${type === 'cookies' ? 'text-amber-400 font-bold' : ''}`}
            >
              Cookie Policy
            </button>
            <span aria-hidden="true">•</span>
            <button
              onClick={() => setCurrentTab('disclaimer')}
              className={`min-h-[44px] px-2 hover:text-amber-400 transition cursor-pointer ${type === 'disclaimer' ? 'text-amber-400 font-bold' : ''}`}
            >
              Disclaimer
            </button>
            <span aria-hidden="true">•</span>
            <button
              onClick={() => setCurrentTab('safety')}
              className={`min-h-[44px] px-2 hover:text-amber-400 transition cursor-pointer ${type === 'safety' ? 'text-amber-400 font-bold' : ''}`}
            >
              Safety Policy
            </button>
            <span aria-hidden="true">•</span>
            <button
              onClick={() => setCurrentTab('data-deletion')}
              className="min-h-[44px] px-2 hover:text-red-400 transition cursor-pointer font-bold"
            >
              Data Deletion
            </button>
          </div>
        </footer>
      </article>
    </div>
  );
}
