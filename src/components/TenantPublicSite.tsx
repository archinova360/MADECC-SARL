import React, { useEffect, useState } from 'react';
import { Globe, Mail, MapPin, Phone, Send, CheckCircle2, Wrench } from 'lucide-react';
import { extractApiError, formatErrorText } from '../lib/formatApiError.ts';

interface PublicWebsite {
  slug: string;
  businessName: string;
  tagline: string;
  logoUrl: string;
  faviconUrl: string;
  themeTemplate: string;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  fontFamily: string;
  heroTitle: string;
  heroSubtitle: string;
  heroCtaText: string;
  heroCtaLink: string;
  heroImageUrl: string;
  aboutContent: string;
  services: Array<{ title?: string; description?: string }>;
  gallery: Array<{ url?: string; caption?: string }>;
  blog: Array<{ title?: string; summary?: string; date?: string }>;
  testimonials: Array<{ author?: string; quote?: string; role?: string }>;
  faqs: Array<{ question?: string; answer?: string }>;
  contactEmail: string;
  contactPhone: string;
  whatsappNumber: string;
  address: string;
  city: string;
  country: string;
  socialLinks: Record<string, string>;
  navLinks: Array<{ label?: string; href?: string }>;
  footerText: string;
  seoTitle: string;
  seoDescription: string;
  adsensePublisherId: string;
}

function safeUrl(raw?: string): string {
  const s = String(raw || '').trim();
  if (/^https?:\/\//i.test(s) || (s.startsWith('/') && !s.startsWith('//')) || s.startsWith('#')) return s;
  return '#';
}

export default function TenantPublicSite({ slug }: { slug: string }) {
  const [site, setSite] = useState<PublicWebsite | null>(null);
  const [maintenance, setMaintenance] = useState<{ businessName?: string; message?: string; logoUrl?: string; primaryColor?: string } | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [loading, setLoading] = useState(true);

  const [form, setForm] = useState({ name: '', email: '', phone: '', subject: '', message: '', website_hp: '' });
  const [submitting, setSubmitting] = useState(false);
  const [submitState, setSubmitState] = useState<{ ok: boolean; msg: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setNotFound(false);
    setMaintenance(null);

    fetch(`/api/public/site/${encodeURIComponent(slug)}`)
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (res.status === 503 && data.maintenance) {
          setMaintenance(data);
        } else if (!res.ok || !data.website) {
          setNotFound(true);
        } else {
          setSite(data.website);
          document.title = data.website.seoTitle || data.website.businessName;
          const descMeta = document.querySelector('meta[name="description"]');
          if (descMeta && data.website.seoDescription) {
            descMeta.setAttribute('content', data.website.seoDescription);
          }
        }
      })
      .catch(() => !cancelled && setNotFound(true))
      .finally(() => !cancelled && setLoading(false));

    return () => {
      cancelled = true;
    };
  }, [slug]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setSubmitState(null);
    try {
      const res = await fetch(`/api/public/site/${encodeURIComponent(slug)}/enquiry`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setSubmitState({ ok: false, msg: extractApiError(data, 'Could not send enquiry.') });
      } else {
        setSubmitState({ ok: true, msg: formatErrorText(data.message, 'Thank you! Your message has been sent.') });
        setForm({ name: '', email: '', phone: '', subject: '', message: '', website_hp: '' });
      }
    } catch {
      setSubmitState({ ok: false, msg: 'Network error while sending message.' });
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-slate-600">
        Loading website...
      </div>
    );
  }

  if (maintenance) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-950 text-white p-6">
        <div className="max-w-md w-full rounded-2xl border border-slate-800 bg-slate-900 p-8 text-center space-y-4">
          <Wrench className="w-10 h-10 text-amber-400 mx-auto" />
          <h1 className="text-2xl font-bold">{maintenance.businessName || 'Website Update'}</h1>
          <p className="text-sm text-slate-300">{maintenance.message}</p>
        </div>
      </div>
    );
  }

  if (notFound || !site) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-slate-900 p-6">
        <div className="max-w-md text-center space-y-3">
          <Globe className="w-12 h-12 text-slate-400 mx-auto" />
          <h1 className="text-2xl font-bold">Website Not Available</h1>
          <p className="text-sm text-slate-600">This website has not been published yet or does not exist.</p>
        </div>
      </div>
    );
  }

  const primary = /^#[0-9a-f]{3,8}$/i.test(site.primaryColor) ? site.primaryColor : '#0f172a';
  const accent = /^#[0-9a-f]{3,8}$/i.test(site.secondaryColor) ? site.secondaryColor : '#f59e0b';
  const isDarkHero = site.themeTemplate === 'bold-industrial' || site.themeTemplate === 'modern-corporate';

  return (
    <div className="min-h-screen bg-white text-slate-900">
      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between gap-4">
          <a href="#top" className="flex items-center gap-3 font-extrabold text-lg tracking-tight" style={{ color: primary }}>
            {site.logoUrl ? (
              <img src={safeUrl(site.logoUrl)} alt={site.businessName} className="h-9 w-9 rounded-lg object-cover" />
            ) : null}
            <span>{site.businessName}</span>
          </a>
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            <a href="#about" className="hover:text-slate-950">About</a>
            {site.services?.length > 0 && <a href="#services" className="hover:text-slate-950">Services</a>}
            {site.faqs?.length > 0 && <a href="#faqs" className="hover:text-slate-950">FAQs</a>}
            <a href="#contact" className="px-4 py-2 rounded-lg font-bold text-slate-950" style={{ backgroundColor: accent }}>
              Contact
            </a>
          </nav>
        </div>
      </header>

      {/* Hero */}
      <section
        id="top"
        className="py-20 px-6"
        style={{
          backgroundColor: isDarkHero ? primary : '#f8fafc',
          color: isDarkHero ? '#ffffff' : '#0f172a',
        }}
      >
        <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-2 gap-12 items-center">
          <div className="space-y-5">
            {site.tagline && (
              <div className="text-xs uppercase tracking-widest font-semibold" style={{ color: accent }}>
                {site.tagline}
              </div>
            )}
            <h1 className="text-4xl md:text-5xl font-extrabold leading-tight">
              {site.heroTitle || site.businessName}
            </h1>
            <p className={`text-base md:text-lg leading-relaxed ${isDarkHero ? 'text-slate-300' : 'text-slate-600'}`}>
              {site.heroSubtitle}
            </p>
            <a
              href={safeUrl(site.heroCtaLink)}
              className="inline-block px-7 py-3.5 rounded-xl font-bold text-slate-950 shadow-sm hover:opacity-90 transition"
              style={{ backgroundColor: accent }}
            >
              {site.heroCtaText || 'Get in Touch'}
            </a>
          </div>
          {site.heroImageUrl && safeUrl(site.heroImageUrl) !== '#' && (
            <div className="rounded-2xl overflow-hidden shadow-2xl border border-white/10">
              <img src={safeUrl(site.heroImageUrl)} alt={site.businessName} className="w-full h-80 object-cover" />
            </div>
          )}
        </div>
      </section>

      {/* About */}
      {site.aboutContent && (
        <section id="about" className="py-16 px-6 max-w-5xl mx-auto">
          <h2 className="text-3xl font-bold mb-4" style={{ color: primary }}>About {site.businessName}</h2>
          <p className="text-slate-700 leading-relaxed whitespace-pre-line">{site.aboutContent}</p>
        </section>
      )}

      {/* Services */}
      {site.services?.length > 0 && (
        <section id="services" className="py-16 px-6 bg-slate-50">
          <div className="max-w-6xl mx-auto">
            <h2 className="text-3xl font-bold mb-8" style={{ color: primary }}>Our Services</h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {site.services.map((s, idx) => (
                <div key={idx} className="rounded-2xl bg-white border border-slate-200 p-6 shadow-sm">
                  <div className="h-1.5 w-12 rounded-full mb-4" style={{ backgroundColor: accent }} />
                  <h3 className="text-lg font-bold mb-2">{s.title}</h3>
                  <p className="text-sm text-slate-600">{s.description}</p>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Gallery */}
      {site.gallery?.length > 0 && (
        <section className="py-16 px-6 max-w-6xl mx-auto">
          <h2 className="text-3xl font-bold mb-8" style={{ color: primary }}>Gallery</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {site.gallery.map((g, idx) => (
              <figure key={idx} className="rounded-2xl overflow-hidden border border-slate-200">
                {g.url && <img src={safeUrl(g.url)} alt={g.caption || site.businessName} className="w-full h-56 object-cover" />}
                {g.caption && <figcaption className="p-3 text-xs text-slate-600">{g.caption}</figcaption>}
              </figure>
            ))}
          </div>
        </section>
      )}

      {/* Testimonials */}
      {site.testimonials?.length > 0 && (
        <section className="py-16 px-6 bg-slate-50">
          <div className="max-w-6xl mx-auto">
            <h2 className="text-3xl font-bold mb-8" style={{ color: primary }}>Testimonials</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {site.testimonials.map((t, idx) => (
                <blockquote key={idx} className="rounded-2xl bg-white border border-slate-200 p-6">
                  <p className="text-slate-700 italic mb-3">"{t.quote}"</p>
                  <footer className="text-sm font-bold">{t.author} {t.role ? <span className="text-slate-500 font-normal">— {t.role}</span> : null}</footer>
                </blockquote>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* FAQs */}
      {site.faqs?.length > 0 && (
        <section id="faqs" className="py-16 px-6 max-w-4xl mx-auto">
          <h2 className="text-3xl font-bold mb-8" style={{ color: primary }}>Frequently Asked Questions</h2>
          <div className="space-y-4">
            {site.faqs.map((f, idx) => (
              <div key={idx} className="rounded-2xl border border-slate-200 p-5">
                <h3 className="font-bold text-slate-900">{f.question}</h3>
                <p className="text-sm text-slate-600 mt-1.5">{f.answer}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Contact Form */}
      <section id="contact" className="py-16 px-6 bg-slate-900 text-white">
        <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-2 gap-12">
          <div className="space-y-4">
            <h2 className="text-3xl font-bold">Contact {site.businessName}</h2>
            <p className="text-slate-300 text-sm">Send us a message and our team will respond directly to your email.</p>
            <div className="space-y-3 text-sm pt-2 text-slate-300">
              {site.contactEmail && (
                <div className="flex items-center gap-3"><Mail className="w-4 h-4" style={{ color: accent }} /> {site.contactEmail}</div>
              )}
              {site.contactPhone && (
                <div className="flex items-center gap-3"><Phone className="w-4 h-4" style={{ color: accent }} /> {site.contactPhone}</div>
              )}
              {(site.address || site.city || site.country) && (
                <div className="flex items-center gap-3"><MapPin className="w-4 h-4" style={{ color: accent }} /> {[site.address, site.city, site.country].filter(Boolean).join(', ')}</div>
              )}
            </div>
          </div>
          <form onSubmit={handleSubmit} className="rounded-2xl bg-slate-950 border border-slate-800 p-6 space-y-4">
            <input type="text" name="website_hp" value={form.website_hp} onChange={(e) => setForm({ ...form, website_hp: e.target.value })} className="hidden" tabIndex={-1} autoComplete="off" />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input required placeholder="Your Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="rounded-xl bg-slate-900 border border-slate-700 px-3 py-2.5 text-sm text-white" />
              <input required type="email" placeholder="Your Email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="rounded-xl bg-slate-900 border border-slate-700 px-3 py-2.5 text-sm text-white" />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input placeholder="Phone (optional)" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="rounded-xl bg-slate-900 border border-slate-700 px-3 py-2.5 text-sm text-white" />
              <input placeholder="Subject" value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} className="rounded-xl bg-slate-900 border border-slate-700 px-3 py-2.5 text-sm text-white" />
            </div>
            <textarea required rows={4} placeholder="How can we assist you?" value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} className="w-full rounded-xl bg-slate-900 border border-slate-700 px-3 py-2.5 text-sm text-white" />
            {submitState && (
              <div className={`text-xs rounded-lg p-3 flex items-center gap-2 ${submitState.ok ? 'bg-emerald-500/15 text-emerald-300' : 'bg-red-500/15 text-red-300'}`}>
                {submitState.ok && <CheckCircle2 className="w-4 h-4 shrink-0" />}
                <span>{submitState.msg}</span>
              </div>
            )}
            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-xl py-3 font-bold text-slate-950 flex items-center justify-center gap-2 transition hover:opacity-90 disabled:opacity-60"
              style={{ backgroundColor: accent }}
            >
              <Send className="w-4 h-4" />
              {submitting ? 'Sending...' : 'Send Message'}
            </button>
          </form>
        </div>
      </section>

      {/* Footer — 100% independent tenant copyright */}
      <footer className="py-8 px-6 text-center text-xs text-slate-400" style={{ backgroundColor: primary }}>
        {site.footerText || `© ${new Date().getFullYear()} ${site.businessName}. All rights reserved.`}
      </footer>
    </div>
  );
}
