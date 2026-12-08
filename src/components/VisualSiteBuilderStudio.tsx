import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Copy,
  Download,
  ExternalLink,
  Laptop,
  Loader2,
  Plus,
  RefreshCw,
  Save,
  Send,
  Smartphone,
  Tablet,
  Trash2,
} from 'lucide-react';
import { getAuthToken } from '../lib/firebase.ts';
import { parseSafeJsonResponse } from '../lib/safeApiFetch.ts';

export type BuilderBlockType =
  | 'hero'
  | 'editorial'
  | 'features'
  | 'metrics'
  | 'split_media'
  | 'cta'
  | 'pricing'
  | 'faq'
  | 'contact';

export interface BuilderBlockItem {
  title: string;
  value?: string;
  description: string;
  highlight?: boolean;
}

export interface BuilderBlock {
  id: string;
  type: BuilderBlockType;
  heading: string;
  subheading?: string;
  body?: string;
  eyebrow?: string;
  ctaLabel?: string;
  ctaUrl?: string;
  secondaryCtaLabel?: string;
  secondaryCtaUrl?: string;
  imageUrl?: string;
  imageAlt?: string;
  alignment?: 'left' | 'center';
  items?: BuilderBlockItem[];
}

export interface BuilderThemeTokens {
  brandName: string;
  accentColor: string;
  surfaceMode: 'light' | 'dark';
  fontHeading: string;
  fontBody: string;
  radius: 'sharp' | 'balanced' | 'soft';
}

export interface BuilderSeo {
  metaTitle: string;
  metaDescription: string;
  canonicalUrl?: string;
  language?: string;
}

export interface SavedBuilderSite {
  id: number;
  name: string;
  slug: string;
  description: string;
  target_integration_id: number | null;
  target_platform: string;
  theme_tokens_json: Partial<BuilderThemeTokens>;
  blocks_json: BuilderBlock[];
  seo_json: Partial<BuilderSeo>;
  status: string;
  last_published_at: string | null;
  last_remote_id: string | null;
  last_remote_url: string | null;
  updated_at: string;
}

export interface PublishableIntegrationOption {
  id: number;
  name: string;
  adapterType: string;
  status: string;
  baseUrl: string;
}

interface Props {
  integrations: PublishableIntegrationOption[];
  onNotify: (kind: 'success' | 'error' | 'info', message: string) => void;
  onOpenInternalCms?: () => void;
  onOpenConflicts?: () => void;
}

const BLOCK_LIBRARY: Array<{ type: BuilderBlockType; label: string; description: string }> = [
  { type: 'hero', label: 'Hero Section', description: 'Main headline, lead copy, and primary actions' },
  { type: 'metrics', label: 'Metrics Strip', description: 'Up to 4 tabular performance indicators' },
  { type: 'features', label: 'Capabilities Grid', description: '3-column structured service or feature cards' },
  { type: 'split_media', label: 'Split Content & Media', description: 'Two-column text paired with photography' },
  { type: 'editorial', label: 'Editorial Block', description: 'Focused narrow-measure copy section' },
  { type: 'pricing', label: 'Pricing Tiers', description: 'Transparent plan comparison matrix' },
  { type: 'faq', label: 'FAQ Accordion', description: 'Expandable questions and clear answers' },
  { type: 'cta', label: 'Call To Action', description: 'High-contrast conversion section' },
  { type: 'contact', label: 'Contact Details', description: 'Office channels and inquiry link' },
];

const DEFAULT_THEME: BuilderThemeTokens = {
  brandName: 'MADECC GROUP',
  accentColor: '#F59E0B',
  surfaceMode: 'dark',
  fontHeading: 'system-ui',
  fontBody: 'system-ui',
  radius: 'balanced',
};

function makeId(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 9)}`;
}

function createDefaultBlock(type: BuilderBlockType): BuilderBlock {
  switch (type) {
    case 'hero':
      return {
        id: makeId('hero'),
        type: 'hero',
        eyebrow: 'Civil Engineering & Infrastructure',
        heading: 'Precision delivery for commercial and public works',
        subheading: 'Integrated structural engineering, quantity surveying, and turnkey construction management across Central Africa.',
        ctaLabel: 'Request Technical Proposal',
        ctaUrl: '#contact',
        secondaryCtaLabel: 'Explore Capabilities',
        secondaryCtaUrl: '#capabilities',
        alignment: 'left',
        items: [],
      };
    case 'metrics':
      return {
        id: makeId('metrics'),
        type: 'metrics',
        eyebrow: 'Delivery Record',
        heading: 'Measured site performance',
        alignment: 'left',
        items: [
          { title: 'Standards Compliance', value: 'Eurocode 2', description: 'Full structural calculation documentation' },
          { title: 'Regional Presence', value: 'Yaoundé · Douala', description: 'Active field supervision teams' },
          { title: 'Reporting Cadence', value: 'Weekly', description: 'Quantified progress and BOQ tracking' },
          { title: 'Quality Assurance', value: 'ISO Aligned', description: 'Material testing on every pour' },
        ],
      };
    case 'features':
      return {
        id: makeId('features'),
        type: 'features',
        eyebrow: 'Core Disciplines',
        heading: 'Engineering & construction scope',
        subheading: 'Delivered directly by licensed civil engineers and site superintendents.',
        alignment: 'left',
        items: [
          { title: 'Structural Design', description: 'Reinforced concrete frames, foundations, and retaining structures compliant with Eurocode standards.' },
          { title: 'Turnkey Building', description: 'Commercial headquarters, industrial warehouses, and residential estates managed end-to-end.' },
          { title: 'BOQ & Cost Control', description: 'Detailed quantity takeoffs, supplier benchmarking, and transparent stage valuations.' },
        ],
      };
    case 'split_media':
      return {
        id: makeId('split'),
        type: 'split_media',
        eyebrow: 'Site Supervision',
        heading: 'Built for durability in demanding climates',
        subheading: 'Every drawing revision, rebar inspection, and concrete cube test is logged before sign-off.',
        body: 'Our project controls team keeps owners informed with structured milestone reports, photographic logs, and verifiable expenditure summaries.',
        imageUrl: '',
        imageAlt: 'Civil engineering construction site overview',
        ctaLabel: 'Schedule Site Visit',
        ctaUrl: '#contact',
        alignment: 'left',
        items: [],
      };
    case 'pricing':
      return {
        id: makeId('pricing'),
        type: 'pricing',
        eyebrow: 'Engagement Models',
        heading: 'Transparent advisory packages',
        subheading: 'All figures can be tailored to project gross floor area and regulatory scope.',
        alignment: 'center',
        items: [
          { title: 'Preliminary Study', value: 'Fixed Fee', description: 'Site feasibility, concept layout, and order-of-magnitude budget estimate.' },
          { title: 'Full Design & BOQ', value: 'Milestone', description: 'Complete structural drawings, calculation notes, and tender-ready bill of quantities.', highlight: true },
          { title: 'Turnkey EPC', value: 'Contract', description: 'Design, procurement, construction execution, and handover dossier.' },
        ],
      };
    case 'faq':
      return {
        id: makeId('faq'),
        type: 'faq',
        eyebrow: 'Frequently Asked Questions',
        heading: 'Project planning & execution',
        alignment: 'left',
        items: [
          { title: 'How do we initiate a quotation?', description: 'Share your site location, approximate footprint, and intended building use via our contact channel.' },
          { title: 'Can this page be published to WordPress or PHP hosting?', description: 'Yes. Export directly as standalone HTML5, PHP, WordPress Gutenberg JSON, or publish to a verified integration.' },
        ],
      };
    case 'cta':
      return {
        id: makeId('cta'),
        type: 'cta',
        eyebrow: 'Start A Conversation',
        heading: 'Ready to brief our engineering desk?',
        subheading: 'Receive a structured scope outline and timeline within two business days.',
        ctaLabel: 'Contact Engineering Desk',
        ctaUrl: 'mailto:contact@madeccgroup.online',
        alignment: 'center',
        items: [],
      };
    case 'contact':
      return {
        id: makeId('contact'),
        type: 'contact',
        eyebrow: 'Headquarters',
        heading: 'Direct project inquiries',
        subheading: 'Reach our coordination office for tenders, technical audits, and partnership briefings.',
        alignment: 'left',
        items: [
          { title: 'Email', value: 'contact@madeccgroup.online', description: 'Response within 1–2 business days' },
          { title: 'Location', value: 'Yaoundé, Cameroon', description: 'Central Operations Office' },
        ],
      };
    case 'editorial':
    default:
      return {
        id: makeId('editorial'),
        type: 'editorial',
        eyebrow: 'Overview',
        heading: 'Independent platform portability',
        subheading: 'Author once inside MADECC Admin, deploy cleanly anywhere.',
        body: 'Pages authored here generate clean, semantic HTML5 and CSS with zero external runtime dependencies. They run smoothly on shared PHP hosting, WordPress, or static CDNs while remaining versioned in Neon PostgreSQL.',
        alignment: 'left',
        items: [],
      };
  }
}

function isSafePreviewUrl(raw?: string): string {
  const val = String(raw || '').trim();
  if (!val) return '';
  if (val.startsWith('/') && !val.startsWith('//')) return val;
  try {
    const parsed = new URL(val);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return parsed.toString();
  } catch {
    return '';
  }
  return '';
}

function triggerDownload(filename: string, mimeType: string, content: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function authHeaders(): Promise<Record<string, string>> {
  const token = await getAuthToken();
  const h: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) h['Authorization'] = `Bearer ${token}`;
  return h;
}

export default function VisualSiteBuilderStudio({
  integrations,
  onNotify,
  onOpenInternalCms,
  onOpenConflicts,
}: Props) {
  const [sites, setSites] = useState<SavedBuilderSite[]>([]);
  const [loadingSites, setLoadingSites] = useState(true);
  const [activeSiteId, setActiveSiteId] = useState<number | null>(null);

  const [name, setName] = useState('MADECC Partner Microsite');
  const [slug, setSlug] = useState('madecc-partner-microsite');
  const [description, setDescription] = useState('Portable landing page ready for WordPress, PHP/InfinityFree, or standalone HTML hosting.');
  const [targetPlatform, setTargetPlatform] = useState('standalone_html');
  const [targetIntegrationId, setTargetIntegrationId] = useState<string>('');
  const [themeTokens, setThemeTokens] = useState<BuilderThemeTokens>(DEFAULT_THEME);
  const [seo, setSeo] = useState<BuilderSeo>({
    metaTitle: 'MADECC GROUP — Engineering & Construction',
    metaDescription: 'Turnkey civil engineering, BOQ preparation, and construction delivery across Central Africa.',
    canonicalUrl: '',
    language: 'en',
  });
  const [blocks, setBlocks] = useState<BuilderBlock[]>(() => [
    createDefaultBlock('hero'),
    createDefaultBlock('metrics'),
    createDefaultBlock('features'),
    createDefaultBlock('cta'),
    createDefaultBlock('contact'),
  ]);

  const [selectedBlockId, setSelectedBlockId] = useState<string>('');
  const [inspectorTab, setInspectorTab] = useState<'block' | 'theme' | 'seo' | 'publish'>('block');
  const [viewport, setViewport] = useState<'desktop' | 'tablet' | 'mobile'>('desktop');
  const [saving, setSaving] = useState(false);
  const [exportingFmt, setExportingFmt] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [publishMode, setPublishMode] = useState<'draft' | 'publish'>('draft');
  const [lastPublishMeta, setLastPublishMeta] = useState<{ status?: string; remoteUrl?: string | null; at?: string | null } | null>(null);
  const [showAddMenu, setShowAddMenu] = useState(false);

  const selectedBlock = useMemo(
    () => blocks.find((b) => b.id === selectedBlockId) || blocks[0] || null,
    [blocks, selectedBlockId]
  );

  const pushCapableIntegrations = useMemo(
    () =>
      integrations.filter((i) =>
        ['wordpress_rest', 'wordpress_plugin', 'php_bridge', 'generic_rest'].includes(i.adapterType)
      ),
    [integrations]
  );

  const loadSites = async () => {
    setLoadingSites(true);
    try {
      const headers = await authHeaders();
      const res = await fetch('/api/admin/integrations/builder-sites', { headers });
      const parsed = await parseSafeJsonResponse<any>(res);
      if (parsed.ok && Array.isArray(parsed.data?.sites)) {
        setSites(parsed.data.sites);
      }
    } catch {
      // Non-blocking on initial mount
    } finally {
      setLoadingSites(false);
    }
  };

  useEffect(() => {
    void loadSites();
  }, []);

  useEffect(() => {
    if (blocks.length > 0 && !blocks.some((b) => b.id === selectedBlockId)) {
      setSelectedBlockId(blocks[0].id);
    }
  }, [blocks, selectedBlockId]);

  const hydrateFromSite = (site: SavedBuilderSite) => {
    setActiveSiteId(site.id);
    setName(site.name);
    setSlug(site.slug);
    setDescription(site.description || '');
    setTargetPlatform(site.target_platform || 'standalone_html');
    setTargetIntegrationId(site.target_integration_id ? String(site.target_integration_id) : '');
    setThemeTokens({ ...DEFAULT_THEME, ...(site.theme_tokens_json || {}) });
    setSeo({
      metaTitle: site.seo_json?.metaTitle || site.name,
      metaDescription: site.seo_json?.metaDescription || site.description || '',
      canonicalUrl: site.seo_json?.canonicalUrl || '',
      language: site.seo_json?.language || 'en',
    });
    const loadedBlocks = Array.isArray(site.blocks_json) && site.blocks_json.length > 0
      ? site.blocks_json
      : [createDefaultBlock('hero')];
    setBlocks(loadedBlocks);
    setSelectedBlockId(loadedBlocks[0].id);
    setLastPublishMeta({
      status: site.status,
      remoteUrl: site.last_remote_url,
      at: site.last_published_at,
    });
  };

  const resetToNewSite = () => {
    setActiveSiteId(null);
    const stamp = new Date().toISOString().slice(5, 10).replace('-', '');
    setName('New Portable Site');
    setSlug(`madecc-site-${stamp}`);
    setDescription('');
    setTargetPlatform('standalone_html');
    setTargetIntegrationId('');
    setThemeTokens(DEFAULT_THEME);
    setSeo({ metaTitle: 'New Portable Site', metaDescription: '', canonicalUrl: '', language: 'en' });
    const starter = [createDefaultBlock('hero'), createDefaultBlock('features'), createDefaultBlock('contact')];
    setBlocks(starter);
    setSelectedBlockId(starter[0].id);
    setLastPublishMeta(null);
  };

  const applyTemplate = (preset: 'corporate' | 'services' | 'handover') => {
    if (preset === 'corporate') {
      setThemeTokens({ ...DEFAULT_THEME, surfaceMode: 'dark', accentColor: '#F59E0B' });
      const next = [createDefaultBlock('hero'), createDefaultBlock('metrics'), createDefaultBlock('split_media'), createDefaultBlock('features'), createDefaultBlock('cta'), createDefaultBlock('contact')];
      setBlocks(next);
      setSelectedBlockId(next[0].id);
    } else if (preset === 'services') {
      setThemeTokens({ ...DEFAULT_THEME, surfaceMode: 'light', accentColor: '#D97706' });
      const next = [createDefaultBlock('hero'), createDefaultBlock('features'), createDefaultBlock('pricing'), createDefaultBlock('faq'), createDefaultBlock('contact')];
      setBlocks(next);
      setSelectedBlockId(next[0].id);
    } else {
      setThemeTokens({ ...DEFAULT_THEME, surfaceMode: 'light', accentColor: '#0F766E' });
      const next = [createDefaultBlock('hero'), createDefaultBlock('editorial'), createDefaultBlock('metrics'), createDefaultBlock('faq'), createDefaultBlock('cta')];
      setBlocks(next);
      setSelectedBlockId(next[0].id);
    }
    onNotify('info', 'Starter layout applied. Customize sections and save to Neon PostgreSQL.');
  };

  const updateSelectedBlock = (patch: Partial<BuilderBlock>) => {
    if (!selectedBlock) return;
    setBlocks((prev) => prev.map((b) => (b.id === selectedBlock.id ? { ...b, ...patch } : b)));
  };

  const addBlock = (type: BuilderBlockType) => {
    const created = createDefaultBlock(type);
    setBlocks((prev) => [...prev, created]);
    setSelectedBlockId(created.id);
    setInspectorTab('block');
    setShowAddMenu(false);
  };

  const duplicateBlock = (id: string) => {
    const idx = blocks.findIndex((b) => b.id === id);
    if (idx === -1) return;
    const orig = blocks[idx];
    const copy: BuilderBlock = {
      ...orig,
      id: makeId(orig.type),
      heading: `${orig.heading} (Copy)`,
      items: (orig.items || []).map((it) => ({ ...it })),
    };
    const next = [...blocks];
    next.splice(idx + 1, 0, copy);
    setBlocks(next);
    setSelectedBlockId(copy.id);
  };

  const moveBlock = (id: string, dir: -1 | 1) => {
    const idx = blocks.findIndex((b) => b.id === id);
    const target = idx + dir;
    if (idx === -1 || target < 0 || target >= blocks.length) return;
    const next = [...blocks];
    const [removed] = next.splice(idx, 1);
    next.splice(target, 0, removed);
    setBlocks(next);
  };

  const deleteBlock = (id: string) => {
    if (blocks.length <= 1) {
      onNotify('info', 'A page must keep at least one section.');
      return;
    }
    setBlocks((prev) => prev.filter((b) => b.id !== id));
  };

  const handleSave = async (): Promise<SavedBuilderSite | null> => {
    if (!name.trim()) {
      onNotify('error', 'Enter a site or page name before saving.');
      return null;
    }
    setSaving(true);
    try {
      const headers = await authHeaders();
      const payload = {
        name: name.trim(),
        slug: slug.trim() || name.trim(),
        description: description.trim(),
        targetPlatform,
        targetIntegrationId: targetIntegrationId ? Number(targetIntegrationId) : null,
        themeTokens,
        blocks,
        seo,
      };
      const url = activeSiteId
        ? `/api/admin/integrations/builder-sites/${activeSiteId}`
        : '/api/admin/integrations/builder-sites';
      const res = await fetch(url, {
        method: activeSiteId ? 'PUT' : 'POST',
        headers,
        body: JSON.stringify(payload),
      });
      const parsed = await parseSafeJsonResponse<any>(res);
      if (!parsed.ok || !parsed.data?.site) {
        onNotify('error', parsed.message || 'Could not save builder site.');
        return null;
      }
      const saved: SavedBuilderSite = parsed.data.site;
      setActiveSiteId(saved.id);
      setSlug(saved.slug);
      await loadSites();
      onNotify('success', `Saved "${saved.name}" to central Neon PostgreSQL.`);
      return saved;
    } catch (err: any) {
      onNotify('error', err?.message || 'Save request failed.');
      return null;
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteSite = async () => {
    if (!activeSiteId) return;
    try {
      const headers = await authHeaders();
      const res = await fetch(`/api/admin/integrations/builder-sites/${activeSiteId}`, {
        method: 'DELETE',
        headers,
      });
      const parsed = await parseSafeJsonResponse<any>(res);
      if (!parsed.ok) {
        onNotify('error', parsed.message || 'Failed to delete site.');
        return;
      }
      onNotify('success', 'Builder site deleted.');
      resetToNewSite();
      await loadSites();
    } catch (err: any) {
      onNotify('error', err?.message || 'Delete request failed.');
    }
  };

  const handleExport = async (format: 'html' | 'php' | 'wordpress_gutenberg' | 'sync_package') => {
    setExportingFmt(format);
    try {
      const headers = await authHeaders();
      const res = await fetch(`/api/admin/integrations/builder-sites/draft/export`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          format,
          site: { name, slug, description, themeTokens, blocks, seo },
        }),
      });
      const parsed = await parseSafeJsonResponse<any>(res);
      if (!parsed.ok || !parsed.data?.artifact) {
        onNotify('error', parsed.message || 'Export failed.');
        return;
      }
      const artifact = parsed.data.artifact;
      triggerDownload(artifact.filename, artifact.mimeType, artifact.content);
      onNotify(
        'success',
        `Downloaded ${artifact.filename} (${(artifact.byteLength / 1024).toFixed(1)} KB · SHA ${artifact.contentHash.slice(0, 10)}).`
      );
    } catch (err: any) {
      onNotify('error', err?.message || 'Export request failed.');
    } finally {
      setExportingFmt(null);
    }
  };

  const handlePublish = async () => {
    if (!targetIntegrationId) {
      onNotify('error', 'Select a verified connected target integration first.');
      return;
    }
    setPublishing(true);
    try {
      const saved = await handleSave();
      const siteId = saved?.id || activeSiteId;
      if (!siteId) return;
      const headers = await authHeaders();
      const res = await fetch(`/api/admin/integrations/builder-sites/${siteId}/publish`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          integrationId: Number(targetIntegrationId),
          status: publishMode,
        }),
      });
      const parsed = await parseSafeJsonResponse<any>(res);
      const data = parsed.data || {};
      if (res.status === 409 && data.conflict) {
        onNotify('info', data.message || 'Remote change detected — queued in Sync & Conflicts for review.');
        if (onOpenConflicts) onOpenConflicts();
        return;
      }
      if (!parsed.ok) {
        onNotify('error', parsed.message || 'Publish failed.');
        return;
      }
      setLastPublishMeta({
        status: data.site?.status,
        remoteUrl: data.remoteUrl,
        at: data.site?.last_published_at || new Date().toISOString(),
      });
      onNotify('success', data.message || 'Published to external platform.');
      await loadSites();
    } catch (err: any) {
      onNotify('error', err?.message || 'Publish request failed.');
    } finally {
      setPublishing(false);
    }
  };

  const previewIsDark = themeTokens.surfaceMode === 'dark';
  const previewRadius =
    themeTokens.radius === 'sharp' ? 'rounded' : themeTokens.radius === 'soft' ? 'rounded-2xl' : 'rounded-lg';
  const previewWidthClass =
    viewport === 'mobile' ? 'max-w-[390px]' : viewport === 'tablet' ? 'max-w-[768px]' : 'max-w-full';

  const selectedIntegration = pushCapableIntegrations.find((i) => String(i.id) === targetIntegrationId) || null;

  return (
    <div className="space-y-4">
      {/* Compact Workspace Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border border-slate-800 bg-slate-900/70 rounded-xl px-4 py-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <label className="text-xs font-medium text-slate-400" htmlFor="builder-site-select">
              Project
            </label>
            <select
              id="builder-site-select"
              value={activeSiteId ? String(activeSiteId) : ''}
              onChange={(e) => {
                const v = e.target.value;
                if (!v) return resetToNewSite();
                const found = sites.find((s) => String(s.id) === v);
                if (found) hydrateFromSite(found);
              }}
              className="bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-sm text-slate-100 focus:outline-none focus:border-amber-500"
            >
              <option value="">
                {loadingSites ? 'Loading saved projects…' : 'Unsaved Draft (New)'}
              </option>
              {sites.map((s) => (
                <option key={s.id} value={String(s.id)}>
                  {s.name} ({s.slug}) · {s.status}
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            onClick={resetToNewSite}
            className="px-2.5 py-1.5 text-xs font-medium text-slate-200 border border-slate-700 rounded-lg hover:bg-slate-800 transition-colors"
          >
            New Draft
          </button>
          <div className="hidden xl:flex items-center gap-1.5 text-xs text-slate-400 border-l border-slate-800 pl-3">
            <span>Presets:</span>
            <button type="button" onClick={() => applyTemplate('corporate')} className="hover:text-amber-400 transition-colors">
              Corporate
            </button>
            <span>·</span>
            <button type="button" onClick={() => applyTemplate('services')} className="hover:text-amber-400 transition-colors">
              Services
            </button>
            <span>·</span>
            <button type="button" onClick={() => applyTemplate('handover')} className="hover:text-amber-400 transition-colors">
              Handover
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onOpenInternalCms && (
            <button
              type="button"
              onClick={onOpenInternalCms}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-300 border border-slate-700 rounded-lg hover:bg-slate-800 transition-colors"
            >
              Internal Pages Studio
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
          )}
          <div className="inline-flex items-center border border-slate-700 rounded-lg overflow-hidden bg-slate-950">
            <button
              type="button"
              onClick={() => setViewport('desktop')}
              title="Desktop preview"
              className={`p-1.5 ${viewport === 'desktop' ? 'bg-slate-800 text-amber-400' : 'text-slate-400 hover:text-slate-200'}`}
            >
              <Laptop className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setViewport('tablet')}
              title="Tablet preview"
              className={`p-1.5 ${viewport === 'tablet' ? 'bg-slate-800 text-amber-400' : 'text-slate-400 hover:text-slate-200'}`}
            >
              <Tablet className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setViewport('mobile')}
              title="Mobile preview"
              className={`p-1.5 ${viewport === 'mobile' ? 'bg-slate-800 text-amber-400' : 'text-slate-400 hover:text-slate-200'}`}
            >
              <Smartphone className="w-4 h-4" />
            </button>
          </div>
          {activeSiteId && (
            <button
              type="button"
              onClick={handleDeleteSite}
              className="p-1.5 text-slate-400 hover:text-rose-400 border border-slate-700 rounded-lg hover:bg-slate-800 transition-colors"
              title="Delete saved site"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-amber-500 text-slate-950 rounded-lg hover:bg-amber-400 disabled:opacity-50 transition-colors"
          >
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
            Save Draft
          </button>
        </div>
      </div>

      {/* Main 3-Pane Studio */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left: Section Outline */}
        <div className="lg:col-span-3 border border-slate-800 bg-slate-900/70 rounded-xl overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800">
            <div>
              <h3 className="text-sm font-semibold text-slate-100">Sections</h3>
              <p className="text-xs text-slate-400 tabular-nums">{blocks.length} block{blocks.length === 1 ? '' : 's'}</p>
            </div>
            <div className="relative">
              <button
                type="button"
                onClick={() => setShowAddMenu((v) => !v)}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-amber-400 border border-amber-500/40 rounded-lg hover:bg-amber-500/10"
              >
                <Plus className="w-3.5 h-3.5" />
                Add
              </button>
              {showAddMenu && (
                <div className="absolute right-0 mt-1.5 w-60 z-30 border border-slate-700 bg-slate-950 rounded-xl shadow-2xl divide-y divide-slate-800/80 max-h-80 overflow-y-auto">
                  {BLOCK_LIBRARY.map((item) => (
                    <button
                      key={item.type}
                      type="button"
                      onClick={() => addBlock(item.type)}
                      className="w-full text-left px-3 py-2.5 hover:bg-slate-900 transition-colors"
                    >
                      <div className="text-xs font-semibold text-slate-100">{item.label}</div>
                      <div className="text-[11px] text-slate-400 mt-0.5">{item.description}</div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="divide-y divide-slate-800/80 max-h-[580px] overflow-y-auto">
            {blocks.map((block, idx) => {
              const active = selectedBlock?.id === block.id;
              return (
                <div
                  key={block.id}
                  onClick={() => {
                    setSelectedBlockId(block.id);
                    setInspectorTab('block');
                  }}
                  className={`px-3.5 py-2.5 cursor-pointer transition-colors ${
                    active ? 'bg-slate-800/90 text-slate-100' : 'hover:bg-slate-800/40 text-slate-300'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[11px] text-amber-400/90 font-medium capitalize">
                        {idx + 1}. {block.type.replace('_', ' ')}
                      </div>
                      <div className="text-xs font-medium truncate mt-0.5">
                        {block.heading || 'Untitled section'}
                      </div>
                    </div>
                    <div className="flex items-center gap-0.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        onClick={() => moveBlock(block.id, -1)}
                        disabled={idx === 0}
                        className="p-1 text-slate-400 hover:text-slate-100 disabled:opacity-30"
                        title="Move up"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveBlock(block.id, 1)}
                        disabled={idx === blocks.length - 1}
                        className="p-1 text-slate-400 hover:text-slate-100 disabled:opacity-30"
                        title="Move down"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => duplicateBlock(block.id)}
                        className="p-1 text-slate-400 hover:text-slate-100"
                        title="Duplicate section"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteBlock(block.id)}
                        className="p-1 text-slate-400 hover:text-rose-400"
                        title="Delete section"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Quick Export Bar */}
          <div className="p-3.5 border-t border-slate-800 space-y-2">
            <div className="text-xs font-semibold text-slate-200">Export Portable Artifact</div>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  { id: 'html', label: 'HTML5 Page' },
                  { id: 'php', label: 'PHP (InfinityFree)' },
                  { id: 'wordpress_gutenberg', label: 'WP Gutenberg' },
                  { id: 'sync_package', label: 'Sync JSON' },
                ] as const
              ).map((fmt) => (
                <button
                  key={fmt.id}
                  type="button"
                  disabled={exportingFmt !== null}
                  onClick={() => void handleExport(fmt.id)}
                  className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium text-slate-200 border border-slate-700 rounded-lg hover:border-amber-500/60 hover:bg-slate-800 disabled:opacity-50 transition-colors"
                >
                  {exportingFmt === fmt.id ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <Download className="w-3 h-3" />
                  )}
                  {fmt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Center: Safe Live JSX Preview */}
        <div className="lg:col-span-5 border border-slate-800 bg-slate-950 rounded-xl p-3 overflow-x-auto">
          <div className="flex items-center justify-between text-[11px] text-slate-400 pb-2 mb-2 border-b border-slate-800">
            <span className="font-mono truncate">/{slug || 'madecc-page'}</span>
            <span className="capitalize">{viewport} preview · {themeTokens.surfaceMode} surface</span>
          </div>

          <div
            className={`mx-auto transition-all duration-200 border overflow-hidden ${previewWidthClass} ${previewRadius} ${
              previewIsDark ? 'bg-[#0B1120] text-slate-100 border-slate-800' : 'bg-slate-50 text-slate-900 border-slate-200'
            }`}
          >
            <div
              className={`px-5 py-3 border-b flex items-center justify-between ${
                previewIsDark ? 'bg-slate-900/90 border-slate-800' : 'bg-white border-slate-200'
              }`}
            >
              <span className="text-xs font-bold tracking-tight">{themeTokens.brandName || name}</span>
              <span className="text-[11px] opacity-60">Portable Preview</span>
            </div>

            <div className={`divide-y ${previewIsDark ? 'divide-slate-800' : 'divide-slate-200'}`}>
              {blocks.map((block) => {
                const isSelected = selectedBlock?.id === block.id;
                const safeImg = isSafePreviewUrl(block.imageUrl);
                const centered = block.alignment === 'center';
                const mutedCls = previewIsDark ? 'text-slate-400' : 'text-slate-600';
                const surfaceCls = previewIsDark
                  ? 'bg-slate-900 border-slate-800'
                  : 'bg-white border-slate-200';
                return (
                  <section
                    key={block.id}
                    onClick={() => {
                      setSelectedBlockId(block.id);
                      setInspectorTab('block');
                    }}
                    className={`px-6 py-8 cursor-pointer transition-colors relative ${
                      centered ? 'text-center' : 'text-left'
                    } ${isSelected ? 'ring-2 ring-inset ring-amber-500/80' : 'hover:opacity-95'}`}
                  >
                    {block.eyebrow && (
                      <p
                        className="text-[10px] font-semibold uppercase tracking-wider mb-1.5"
                        style={{ color: themeTokens.accentColor }}
                      >
                        {block.eyebrow}
                      </p>
                    )}
                    {block.type === 'hero' ? (
                      <h1 className="text-xl font-bold tracking-tight leading-tight mb-2">
                        {block.heading}
                      </h1>
                    ) : (
                      <h2 className="text-base font-bold tracking-tight leading-snug mb-1.5">
                        {block.heading}
                      </h2>
                    )}
                    {block.subheading && (
                      <p className={`text-xs leading-relaxed mb-3 ${mutedCls} ${centered ? 'mx-auto max-w-md' : ''}`}>
                        {block.subheading}
                      </p>
                    )}
                    {block.body && (
                      <p className="text-xs leading-relaxed whitespace-pre-line mb-3 opacity-90">
                        {block.body}
                      </p>
                    )}

                    {block.type === 'metrics' && Array.isArray(block.items) && block.items.length > 0 && (
                      <div className="grid grid-cols-2 gap-3 mt-4 text-left">
                        {block.items.map((it, i) => (
                          <div key={i} className={`pt-2 border-t ${previewIsDark ? 'border-slate-800' : 'border-slate-200'}`}>
                            <div className="text-sm font-bold tabular-nums">{it.value || it.title}</div>
                            <div className="text-[11px] font-medium" style={{ color: themeTokens.accentColor }}>
                              {it.title}
                            </div>
                            {it.description && <div className={`text-[10px] mt-0.5 ${mutedCls}`}>{it.description}</div>}
                          </div>
                        ))}
                      </div>
                    )}

                    {(block.type === 'features' || block.type === 'pricing' || block.type === 'contact') &&
                      Array.isArray(block.items) &&
                      block.items.length > 0 && (
                        <div className={`grid gap-2.5 mt-4 text-left ${viewport === 'mobile' ? 'grid-cols-1' : 'grid-cols-2'}`}>
                          {block.items.map((it, i) => (
                            <div
                              key={i}
                              className={`p-3 border ${previewRadius} ${surfaceCls}`}
                              style={it.highlight ? { borderColor: themeTokens.accentColor } : undefined}
                            >
                              <div className="text-xs font-semibold">{it.title}</div>
                              {it.value && <div className="text-sm font-bold mt-0.5 tabular-nums">{it.value}</div>}
                              {it.description && <div className={`text-[11px] mt-1 ${mutedCls}`}>{it.description}</div>}
                            </div>
                          ))}
                        </div>
                      )}

                    {block.type === 'faq' && Array.isArray(block.items) && block.items.length > 0 && (
                      <div className="space-y-2 mt-4 text-left">
                        {block.items.map((it, i) => (
                          <div key={i} className={`p-3 border ${previewRadius} ${surfaceCls}`}>
                            <div className="text-xs font-semibold">{it.title}</div>
                            <div className={`text-[11px] mt-1 ${mutedCls}`}>{it.description}</div>
                          </div>
                        ))}
                      </div>
                    )}

                    {safeImg && (
                      <div className="mt-4">
                        <img
                          src={safeImg}
                          alt={block.imageAlt || block.heading}
                          className={`w-full max-h-48 object-cover ${previewRadius}`}
                        />
                      </div>
                    )}

                    {(block.ctaLabel || block.secondaryCtaLabel) && (
                      <div className={`flex flex-wrap gap-2 mt-4 ${centered ? 'justify-center' : ''}`}>
                        {block.ctaLabel && (
                          <span
                            className={`px-3 py-1.5 text-[11px] font-semibold text-slate-950 ${previewRadius}`}
                            style={{ backgroundColor: themeTokens.accentColor }}
                          >
                            {block.ctaLabel}
                          </span>
                        )}
                        {block.secondaryCtaLabel && (
                          <span
                            className={`px-3 py-1.5 text-[11px] font-medium border ${previewRadius} ${
                              previewIsDark ? 'border-slate-700 text-slate-200' : 'border-slate-300 text-slate-800'
                            }`}
                          >
                            {block.secondaryCtaLabel}
                          </span>
                        )}
                      </div>
                    )}
                  </section>
                );
              })}
            </div>

            <div className={`px-5 py-3 border-t text-[10px] ${previewIsDark ? 'border-slate-800 text-slate-500' : 'border-slate-200 text-slate-500'}`}>
              © {new Date().getFullYear()} {themeTokens.brandName || name}
            </div>
          </div>
        </div>

        {/* Right: Inspector Panel */}
        <div className="lg:col-span-4 border border-slate-800 bg-slate-900/70 rounded-xl overflow-hidden">
          <div className="flex border-b border-slate-800 text-xs font-medium">
            {(
              [
                { id: 'block', label: 'Block' },
                { id: 'theme', label: 'Theme' },
                { id: 'seo', label: 'SEO' },
                { id: 'publish', label: 'Publish' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setInspectorTab(t.id)}
                className={`flex-1 py-2.5 text-center border-b-2 transition-colors ${
                  inspectorTab === t.id
                    ? 'border-amber-500 text-amber-400 bg-slate-900'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="p-4 space-y-3.5 max-h-[640px] overflow-y-auto text-xs">
            {inspectorTab === 'block' && selectedBlock && (
              <>
                <div className="flex items-center justify-between text-slate-400 pb-2 border-b border-slate-800">
                  <span className="font-semibold text-slate-200 capitalize">
                    {selectedBlock.type.replace('_', ' ')} Section
                  </span>
                  <select
                    value={selectedBlock.alignment || 'left'}
                    onChange={(e) => updateSelectedBlock({ alignment: e.target.value === 'center' ? 'center' : 'left' })}
                    className="bg-slate-950 border border-slate-700 rounded px-2 py-1 text-[11px] text-slate-200"
                  >
                    <option value="left">Align Left</option>
                    <option value="center">Align Center</option>
                  </select>
                </div>

                <div>
                  <label className="block text-slate-400 mb-1">Eyebrow Label</label>
                  <input
                    type="text"
                    value={selectedBlock.eyebrow || ''}
                    onChange={(e) => updateSelectedBlock({ eyebrow: e.target.value })}
                    className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-slate-100 focus:outline-none focus:border-amber-500"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">Heading</label>
                  <input
                    type="text"
                    value={selectedBlock.heading}
                    onChange={(e) => updateSelectedBlock({ heading: e.target.value })}
                    className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-slate-100 focus:outline-none focus:border-amber-500"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">Subheading</label>
                  <textarea
                    rows={2}
                    value={selectedBlock.subheading || ''}
                    onChange={(e) => updateSelectedBlock({ subheading: e.target.value })}
                    className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-slate-100 focus:outline-none focus:border-amber-500"
                  />
                </div>
                {(selectedBlock.type === 'editorial' || selectedBlock.type === 'split_media' || selectedBlock.type === 'hero' || selectedBlock.type === 'cta') && (
                  <div>
                    <label className="block text-slate-400 mb-1">Body Copy</label>
                    <textarea
                      rows={3}
                      value={selectedBlock.body || ''}
                      onChange={(e) => updateSelectedBlock({ body: e.target.value })}
                      className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-slate-100 focus:outline-none focus:border-amber-500"
                    />
                  </div>
                )}

                {(selectedBlock.type === 'hero' || selectedBlock.type === 'split_media') && (
                  <div className="grid grid-cols-1 gap-2.5 pt-2 border-t border-slate-800">
                    <div>
                      <label className="block text-slate-400 mb-1">Image HTTPS URL</label>
                      <input
                        type="url"
                        placeholder="https://res.cloudinary.com/..."
                        value={selectedBlock.imageUrl || ''}
                        onChange={(e) => updateSelectedBlock({ imageUrl: e.target.value })}
                        className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-slate-100 focus:outline-none focus:border-amber-500"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-400 mb-1">Image Alt Text</label>
                      <input
                        type="text"
                        value={selectedBlock.imageAlt || ''}
                        onChange={(e) => updateSelectedBlock({ imageAlt: e.target.value })}
                        className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-slate-100 focus:outline-none focus:border-amber-500"
                      />
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-800">
                  <div>
                    <label className="block text-slate-400 mb-1">Primary Button</label>
                    <input
                      type="text"
                      value={selectedBlock.ctaLabel || ''}
                      onChange={(e) => updateSelectedBlock({ ctaLabel: e.target.value })}
                      className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-100"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">Button URL</label>
                    <input
                      type="text"
                      placeholder="#contact or https://"
                      value={selectedBlock.ctaUrl || ''}
                      onChange={(e) => updateSelectedBlock({ ctaUrl: e.target.value })}
                      className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-100"
                    />
                  </div>
                </div>

                {['features', 'metrics', 'pricing', 'faq', 'contact'].includes(selectedBlock.type) && (
                  <div className="pt-3 border-t border-slate-800 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-200">Items ({selectedBlock.items?.length || 0})</span>
                      <button
                        type="button"
                        onClick={() =>
                          updateSelectedBlock({
                            items: [...(selectedBlock.items || []), { title: 'New Item', value: '', description: '' }],
                          })
                        }
                        className="text-amber-400 hover:text-amber-300 font-medium inline-flex items-center gap-1"
                      >
                        <Plus className="w-3 h-3" /> Add Item
                      </button>
                    </div>
                    <div className="divide-y divide-slate-800">
                      {(selectedBlock.items || []).map((it, idx) => (
                        <div key={idx} className="py-2.5 space-y-1.5">
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              placeholder="Title"
                              value={it.title}
                              onChange={(e) => {
                                const next = [...(selectedBlock.items || [])];
                                next[idx] = { ...next[idx], title: e.target.value };
                                updateSelectedBlock({ items: next });
                              }}
                              className="flex-1 bg-slate-950 border border-slate-700 rounded px-2 py-1 text-slate-100"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                updateSelectedBlock({
                                  items: (selectedBlock.items || []).filter((_, i) => i !== idx),
                                })
                              }
                              className="p-1 text-slate-400 hover:text-rose-400"
                              title="Remove item"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          {(selectedBlock.type === 'metrics' || selectedBlock.type === 'pricing' || selectedBlock.type === 'contact') && (
                            <input
                              type="text"
                              placeholder="Value (e.g. 98%, Fixed Fee, email)"
                              value={it.value || ''}
                              onChange={(e) => {
                                const next = [...(selectedBlock.items || [])];
                                next[idx] = { ...next[idx], value: e.target.value };
                                updateSelectedBlock({ items: next });
                              }}
                              className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1 text-slate-100"
                            />
                          )}
                          <textarea
                            rows={2}
                            placeholder="Description or answer"
                            value={it.description}
                            onChange={(e) => {
                              const next = [...(selectedBlock.items || [])];
                              next[idx] = { ...next[idx], description: e.target.value };
                              updateSelectedBlock({ items: next });
                            }}
                            className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1 text-slate-100"
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}

            {inspectorTab === 'theme' && (
              <>
                <div>
                  <label className="block text-slate-400 mb-1">Project Name</label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">URL Slug</label>
                  <input
                    type="text"
                    value={slug}
                    onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-'))}
                    className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-slate-100 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">Header Brand Name</label>
                  <input
                    type="text"
                    value={themeTokens.brandName}
                    onChange={(e) => setThemeTokens((p) => ({ ...p, brandName: e.target.value }))}
                    className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-slate-100"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-slate-400 mb-1">Surface Mode</label>
                    <select
                      value={themeTokens.surfaceMode}
                      onChange={(e) =>
                        setThemeTokens((p) => ({ ...p, surfaceMode: e.target.value === 'light' ? 'light' : 'dark' }))
                      }
                      className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-100"
                    >
                      <option value="dark">Dark Slate</option>
                      <option value="light">Clean Light</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">Corner Radius</label>
                    <select
                      value={themeTokens.radius}
                      onChange={(e) =>
                        setThemeTokens((p) => ({
                          ...p,
                          radius: e.target.value as BuilderThemeTokens['radius'],
                        }))
                      }
                      className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-100"
                    >
                      <option value="sharp">Sharp (4px)</option>
                      <option value="balanced">Balanced (10px)</option>
                      <option value="soft">Soft (16px)</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">Accent Color (Hex)</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={/^#([0-9a-fA-F]{6})$/.test(themeTokens.accentColor) ? themeTokens.accentColor : '#F59E0B'}
                      onChange={(e) => setThemeTokens((p) => ({ ...p, accentColor: e.target.value }))}
                      className="h-8 w-10 bg-slate-950 border border-slate-700 rounded cursor-pointer"
                    />
                    <input
                      type="text"
                      value={themeTokens.accentColor}
                      onChange={(e) => setThemeTokens((p) => ({ ...p, accentColor: e.target.value }))}
                      className="flex-1 bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-slate-100 font-mono"
                    />
                  </div>
                </div>
              </>
            )}

            {inspectorTab === 'seo' && (
              <>
                <div>
                  <label className="block text-slate-400 mb-1">Meta Title</label>
                  <input
                    type="text"
                    value={seo.metaTitle}
                    onChange={(e) => setSeo((p) => ({ ...p, metaTitle: e.target.value }))}
                    className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">Meta Description</label>
                  <textarea
                    rows={3}
                    value={seo.metaDescription}
                    onChange={(e) => setSeo((p) => ({ ...p, metaDescription: e.target.value }))}
                    className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">Canonical HTTPS URL (optional)</label>
                  <input
                    type="url"
                    placeholder="https://partner.example/page"
                    value={seo.canonicalUrl || ''}
                    onChange={(e) => setSeo((p) => ({ ...p, canonicalUrl: e.target.value }))}
                    className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">HTML Language Code</label>
                  <input
                    type="text"
                    value={seo.language || 'en'}
                    onChange={(e) => setSeo((p) => ({ ...p, language: e.target.value }))}
                    className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-slate-100 font-mono"
                  />
                </div>
              </>
            )}

            {inspectorTab === 'publish' && (
              <div className="space-y-4">
                <div>
                  <label className="block text-slate-400 mb-1">Intended Hosting Target</label>
                  <select
                    value={targetPlatform}
                    onChange={(e) => setTargetPlatform(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-slate-100"
                  >
                    <option value="standalone_html">Standalone Static HTML5</option>
                    <option value="php_infinityfree">PHP / InfinityFree / cPanel</option>
                    <option value="wordpress">WordPress Site (Gutenberg / REST)</option>
                    <option value="generic_rest">External REST API</option>
                  </select>
                </div>

                <div>
                  <label className="block text-slate-400 mb-1">Direct Push Integration</label>
                  <select
                    value={targetIntegrationId}
                    onChange={(e) => setTargetIntegrationId(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-slate-100"
                  >
                    <option value="">Select a connected external platform…</option>
                    {pushCapableIntegrations.map((i) => (
                      <option key={i.id} value={String(i.id)}>
                        {i.name} · {i.status.replace('_', ' ')}
                      </option>
                    ))}
                  </select>
                  {selectedIntegration && selectedIntegration.status !== 'connected' && (
                    <p className="text-[11px] text-amber-400 mt-1.5">
                      This integration is currently &ldquo;{selectedIntegration.status.replace('_', ' ')}&rdquo;. Run a passing Test Connection in the Connections tab before publishing live.
                    </p>
                  )}
                </div>

                <div>
                  <label className="block text-slate-400 mb-1">Remote Status</label>
                  <select
                    value={publishMode}
                    onChange={(e) => setPublishMode(e.target.value === 'publish' ? 'publish' : 'draft')}
                    className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-slate-100"
                  >
                    <option value="draft">Push as Remote Draft (Recommended)</option>
                    <option value="publish">Publish Immediately on Target</option>
                  </select>
                </div>

                <button
                  type="button"
                  disabled={publishing || !selectedIntegration || selectedIntegration.status !== 'connected'}
                  onClick={() => void handlePublish()}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold bg-amber-500 text-slate-950 rounded-lg hover:bg-amber-400 disabled:opacity-40 transition-colors"
                >
                  {publishing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                  Push to External Platform
                </button>

                <p className="text-[11px] text-slate-400 leading-relaxed">
                  Before overwriting an existing remote page, MADECC compares the recorded SHA-256 sync ledger hash. If the remote platform changed independently, publishing pauses and logs a review item in Sync &amp; Conflicts.
                </p>

                {lastPublishMeta?.at && (
                  <div className="pt-3 border-t border-slate-800 space-y-1 text-[11px] text-slate-300">
                    <div>
                      Last status: <span className="font-mono text-amber-400">{lastPublishMeta.status}</span>
                    </div>
                    <div className="text-slate-400 font-mono">
                      {new Date(lastPublishMeta.at).toLocaleString()}
                    </div>
                    {lastPublishMeta.remoteUrl && isSafePreviewUrl(lastPublishMeta.remoteUrl) && (
                      <a
                        href={lastPublishMeta.remoteUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-amber-400 hover:underline"
                      >
                        Open remote URL <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => void loadSites()}
                  className="inline-flex items-center gap-1.5 text-[11px] text-slate-400 hover:text-slate-200"
                >
                  <RefreshCw className="w-3 h-3" /> Refresh saved projects
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
