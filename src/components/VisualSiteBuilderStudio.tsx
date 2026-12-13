import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BookmarkPlus,
  Copy,
  Download,
  ExternalLink,
  Globe,
  GripVertical,
  History,
  Image as ImageIcon,
  Laptop,
  Layers,
  Loader2,
  Package,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Send,
  Smartphone,
  Tablet,
  Trash2,
  X,
} from 'lucide-react';
import { getAuthToken } from '../lib/firebase.ts';
import { parseSafeJsonResponse } from '../lib/safeApiFetch.ts';
import CmsMediaLibrary from './CmsMediaLibrary.tsx';
import type { MediaItem } from '../types.ts';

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

export type BuilderVisibility = 'DRAFT' | 'PUBLIC' | 'PRIVATE';

export interface BuilderBlockStyle {
  paddingY?: 'compact' | 'normal' | 'spacious';
  maxWidth?: 'narrow' | 'standard' | 'wide';
  fontScale?: 'sm' | 'base' | 'lg';
  backgroundColor?: string;
  textColor?: string;
  mobileHidden?: boolean;
  tabletColumns?: 1 | 2 | 3;
  desktopColumns?: 1 | 2 | 3 | 4;
}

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
  style?: BuilderBlockStyle;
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

export interface BuilderNavItem {
  label: string;
  href: string;
  openInNewTab?: boolean;
}

export interface BuilderHeaderConfig {
  sticky?: boolean;
  ctaLabel?: string;
  ctaUrl?: string;
  showLanguageToggle?: boolean;
}

export interface BuilderFooterConfig {
  tagline?: string;
  copyrightText?: string;
  contactEmail?: string;
  contactPhone?: string;
  address?: string;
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
  visibility?: BuilderVisibility;
  header_config_json?: Partial<BuilderHeaderConfig>;
  footer_config_json?: Partial<BuilderFooterConfig>;
  navigation_menu_json?: BuilderNavItem[];
  published_internal_slug?: string | null;
  current_revision?: number;
  status: string;
  last_published_at: string | null;
  last_remote_id: string | null;
  last_remote_url: string | null;
  updated_at: string;
}

export interface BuilderRevisionRow {
  id: number;
  site_id: number;
  revision_number: number;
  name: string;
  slug: string;
  change_summary: string;
  created_by: string | null;
  created_at: string;
}

export interface BuilderComponentRow {
  id: number;
  name: string;
  category: string;
  description: string;
  block_json: BuilderBlock;
  is_system: boolean;
  created_by: string | null;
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
  { type: 'features', label: 'Capabilities Grid', description: 'Structured service or capability cards' },
  { type: 'split_media', label: 'Split Content & Media', description: 'Two-column text paired with photography' },
  { type: 'editorial', label: 'Editorial Block', description: 'Focused narrow-measure copy section' },
  { type: 'pricing', label: 'Pricing Tiers', description: 'Transparent plan comparison matrix' },
  { type: 'faq', label: 'FAQ Accordion', description: 'Expandable questions and clear answers' },
  { type: 'cta', label: 'Call To Action', description: 'High-contrast conversion section' },
  { type: 'contact', label: 'Contact Details', description: 'Office channels and inquiry link' },
];

const DEFAULT_THEME: BuilderThemeTokens = {
  brandName: 'MADECC GROUP',
  accentColor: '#C9A24A',
  surfaceMode: 'dark',
  fontHeading: 'system-ui',
  fontBody: 'system-ui',
  radius: 'balanced',
};

const DEFAULT_NAV: BuilderNavItem[] = [
  { label: 'Services', href: '/services' },
  { label: 'Projects', href: '/projects' },
  { label: 'Budget Estimator', href: '/budget-calculator' },
  { label: 'Contact', href: '#contact' },
];

const DEFAULT_HEADER: BuilderHeaderConfig = {
  sticky: true,
  ctaLabel: 'Request Quote',
  ctaUrl: '/contact',
  showLanguageToggle: false,
};

const DEFAULT_FOOTER: BuilderFooterConfig = {
  tagline: "MADECC GROUP — Building Cameroon's Future",
  copyrightText: '',
  contactEmail: 'contact@madeccgroup.online',
  contactPhone: '+237 600 000 000',
  address: 'Yaoundé, Centre Region, Cameroon',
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
        subheading: 'Integrated structural engineering, quantity surveying, and turnkey construction management across Cameroon.',
        ctaLabel: 'Request Technical Proposal',
        ctaUrl: '#contact',
        secondaryCtaLabel: 'Explore Capabilities',
        secondaryCtaUrl: '#capabilities',
        alignment: 'left',
        style: { paddingY: 'spacious', maxWidth: 'standard', fontScale: 'base' },
        items: [],
      };
    case 'metrics':
      return {
        id: makeId('metrics'),
        type: 'metrics',
        eyebrow: 'Delivery Record',
        heading: 'Measured site performance',
        alignment: 'left',
        style: { paddingY: 'normal', maxWidth: 'standard', desktopColumns: 4 },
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
        style: { paddingY: 'normal', maxWidth: 'standard', desktopColumns: 3 },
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
        style: { paddingY: 'normal', maxWidth: 'standard' },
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
        style: { paddingY: 'normal', maxWidth: 'standard', desktopColumns: 3 },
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
        style: { paddingY: 'normal', maxWidth: 'narrow' },
        items: [
          { title: 'How do we initiate a quotation?', description: 'Share your site location, approximate footprint, and intended building use via our contact channel.' },
          { title: 'Can this page be published to WordPress or MADECC CMS?', description: 'Yes. Publish directly to the live MADECC website, push to WordPress, or download portable PHP/HTML/ZIP bundles.' },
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
        style: { paddingY: 'normal', maxWidth: 'standard' },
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
        style: { paddingY: 'normal', maxWidth: 'narrow' },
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
        body: 'Pages authored here generate clean, semantic HTML5 and CSS with zero external runtime dependencies. They run smoothly on MADECC CMS, WordPress, shared PHP hosting, or static CDNs while remaining versioned in Neon PostgreSQL.',
        alignment: 'left',
        style: { paddingY: 'normal', maxWidth: 'narrow' },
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

function triggerDownload(filename: string, mimeType: string, content: BlobPart) {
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
  const [description, setDescription] = useState('Portable landing page ready for MADECC CMS, WordPress, or PHP hosting.');
  const [visibility, setVisibility] = useState<BuilderVisibility>('DRAFT');
  const [targetPlatform, setTargetPlatform] = useState('standalone_html');
  const [targetIntegrationId, setTargetIntegrationId] = useState<string>('');
  const [themeTokens, setThemeTokens] = useState<BuilderThemeTokens>(DEFAULT_THEME);
  const [headerConfig, setHeaderConfig] = useState<BuilderHeaderConfig>(DEFAULT_HEADER);
  const [footerConfig, setFooterConfig] = useState<BuilderFooterConfig>(DEFAULT_FOOTER);
  const [navigationMenu, setNavigationMenu] = useState<BuilderNavItem[]>(DEFAULT_NAV);
  const [seo, setSeo] = useState<BuilderSeo>({
    metaTitle: 'MADECC GROUP — Engineering & Construction',
    metaDescription: 'Turnkey civil engineering, BOQ preparation, and construction delivery across Cameroon.',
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
  const [draggedBlockId, setDraggedBlockId] = useState<string | null>(null);
  const [inspectorTab, setInspectorTab] = useState<'block' | 'layout' | 'theme' | 'seo' | 'history' | 'publish'>('block');
  const [viewport, setViewport] = useState<'desktop' | 'tablet' | 'mobile'>('desktop');
  const [saving, setSaving] = useState(false);
  const [exportingFmt, setExportingFmt] = useState<string | null>(null);
  const [downloadingWp, setDownloadingWp] = useState<'theme' | 'plugin' | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [publishingInternal, setPublishingInternal] = useState(false);
  const [internalTargetSlug, setInternalTargetSlug] = useState('');
  const [publishMode, setPublishMode] = useState<'draft' | 'publish'>('draft');
  const [lastPublishMeta, setLastPublishMeta] = useState<{ status?: string; remoteUrl?: string | null; at?: string | null } | null>(null);
  const [showAddMenu, setShowAddMenu] = useState(false);

  // Reusable Section Components Library
  const [components, setComponents] = useState<BuilderComponentRow[]>([]);
  const [showComponentsDrawer, setShowComponentsDrawer] = useState(false);
  const [savingComponent, setSavingComponent] = useState(false);

  // Revisions & Rollback
  const [revisions, setRevisions] = useState<BuilderRevisionRow[]>([]);
  const [loadingRevisions, setLoadingRevisions] = useState(false);
  const [restoringRevId, setRestoringRevId] = useState<number | null>(null);

  // Integrated MADECC Media Picker Modal
  const [showMediaPicker, setShowMediaPicker] = useState(false);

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

  const loadComponents = async () => {
    try {
      const headers = await authHeaders();
      const res = await fetch('/api/admin/integrations/builder-components', { headers });
      const parsed = await parseSafeJsonResponse<any>(res);
      if (parsed.ok && Array.isArray(parsed.data?.components)) {
        setComponents(parsed.data.components);
      }
    } catch {
      // Non-blocking
    }
  };

  const loadRevisions = async (siteId: number) => {
    setLoadingRevisions(true);
    try {
      const headers = await authHeaders();
      const res = await fetch(`/api/admin/integrations/builder-sites/${siteId}/revisions`, { headers });
      const parsed = await parseSafeJsonResponse<any>(res);
      if (parsed.ok && Array.isArray(parsed.data?.revisions)) {
        setRevisions(parsed.data.revisions);
      }
    } catch {
      // Non-blocking
    } finally {
      setLoadingRevisions(false);
    }
  };

  useEffect(() => {
    void loadSites();
    void loadComponents();
  }, []);

  useEffect(() => {
    if (activeSiteId && inspectorTab === 'history') {
      void loadRevisions(activeSiteId);
    }
  }, [activeSiteId, inspectorTab]);

  useEffect(() => {
    if (blocks.length > 0 && !blocks.some((b) => b.id === selectedBlockId)) {
      setSelectedBlockId(blocks[0].id);
    }
  }, [blocks, selectedBlockId]);

  const hydrateFromSite = (site: SavedBuilderSite) => {
    setActiveSiteId(site.id);
    setName(site.name);
    setSlug(site.slug);
    setInternalTargetSlug(site.published_internal_slug || site.slug);
    setDescription(site.description || '');
    setVisibility((site.visibility as BuilderVisibility) || 'DRAFT');
    setTargetPlatform(site.target_platform || 'standalone_html');
    setTargetIntegrationId(site.target_integration_id ? String(site.target_integration_id) : '');
    setThemeTokens({ ...DEFAULT_THEME, ...(site.theme_tokens_json || {}) });
    setHeaderConfig({ ...DEFAULT_HEADER, ...(site.header_config_json || {}) });
    setFooterConfig({ ...DEFAULT_FOOTER, ...(site.footer_config_json || {}) });
    setNavigationMenu(
      Array.isArray(site.navigation_menu_json) && site.navigation_menu_json.length > 0
        ? site.navigation_menu_json
        : DEFAULT_NAV
    );
    setSeo({
      metaTitle: site.seo_json?.metaTitle || site.name,
      metaDescription: site.seo_json?.metaDescription || site.description || '',
      canonicalUrl: site.seo_json?.canonicalUrl || '',
      language: site.seo_json?.language || 'en',
    });
    const loadedBlocks =
      Array.isArray(site.blocks_json) && site.blocks_json.length > 0
        ? site.blocks_json
        : [createDefaultBlock('hero')];
    setBlocks(loadedBlocks);
    setSelectedBlockId(loadedBlocks[0].id);
    setLastPublishMeta({
      status: site.status,
      remoteUrl: site.last_remote_url,
      at: site.last_published_at,
    });
    void loadRevisions(site.id);
  };

  const resetToNewSite = () => {
    setActiveSiteId(null);
    const stamp = new Date().toISOString().slice(5, 10).replace('-', '');
    setName('New Portable Site');
    setSlug(`madecc-site-${stamp}`);
    setInternalTargetSlug('');
    setDescription('');
    setVisibility('DRAFT');
    setTargetPlatform('standalone_html');
    setTargetIntegrationId('');
    setThemeTokens(DEFAULT_THEME);
    setHeaderConfig(DEFAULT_HEADER);
    setFooterConfig(DEFAULT_FOOTER);
    setNavigationMenu(DEFAULT_NAV);
    setSeo({ metaTitle: 'New Portable Site', metaDescription: '', canonicalUrl: '', language: 'en' });
    const starter = [createDefaultBlock('hero'), createDefaultBlock('features'), createDefaultBlock('contact')];
    setBlocks(starter);
    setSelectedBlockId(starter[0].id);
    setRevisions([]);
    setLastPublishMeta(null);
  };

  const applyTemplate = (preset: 'corporate' | 'services' | 'handover') => {
    if (preset === 'corporate') {
      setThemeTokens({ ...DEFAULT_THEME, surfaceMode: 'dark', accentColor: '#C9A24A' });
      const next = [createDefaultBlock('hero'), createDefaultBlock('metrics'), createDefaultBlock('split_media'), createDefaultBlock('features'), createDefaultBlock('cta'), createDefaultBlock('contact')];
      setBlocks(next);
      setSelectedBlockId(next[0].id);
    } else if (preset === 'services') {
      setThemeTokens({ ...DEFAULT_THEME, surfaceMode: 'light', accentColor: '#C9A24A' });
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

  const updateSelectedBlockStyle = (patch: Partial<BuilderBlockStyle>) => {
    if (!selectedBlock) return;
    setBlocks((prev) =>
      prev.map((b) =>
        b.id === selectedBlock.id ? { ...b, style: { ...(b.style || {}), ...patch } } : b
      )
    );
  };

  const addBlock = (type: BuilderBlockType) => {
    const created = createDefaultBlock(type);
    setBlocks((prev) => [...prev, created]);
    setSelectedBlockId(created.id);
    setInspectorTab('block');
    setShowAddMenu(false);
  };

  const insertSavedComponent = (comp: BuilderComponentRow) => {
    const clone: BuilderBlock = {
      ...comp.block_json,
      id: makeId(comp.block_json.type || 'section'),
      style: { ...(comp.block_json.style || {}) },
      items: Array.isArray(comp.block_json.items) ? comp.block_json.items.map((it) => ({ ...it })) : [],
    };
    setBlocks((prev) => [...prev, clone]);
    setSelectedBlockId(clone.id);
    setInspectorTab('block');
    setShowComponentsDrawer(false);
    onNotify('success', `Inserted component "${comp.name}".`);
  };

  const handleSaveSelectedAsComponent = async () => {
    if (!selectedBlock) return;
    setSavingComponent(true);
    try {
      const headers = await authHeaders();
      const res = await fetch('/api/admin/integrations/builder-components', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          name: selectedBlock.heading || `${selectedBlock.type} block`,
          category: selectedBlock.type,
          description: selectedBlock.subheading || `Saved ${selectedBlock.type} section`,
          block: selectedBlock,
        }),
      });
      const parsed = await parseSafeJsonResponse<any>(res);
      if (!parsed.ok) {
        onNotify('error', parsed.message || 'Could not save reusable component.');
        return;
      }
      await loadComponents();
      onNotify('success', 'Saved section to Reusable Components Library.');
    } catch (err: any) {
      onNotify('error', err?.message || 'Failed to save component.');
    } finally {
      setSavingComponent(false);
    }
  };

  const handleDeleteComponent = async (compId: number) => {
    try {
      const headers = await authHeaders();
      const res = await fetch(`/api/admin/integrations/builder-components/${compId}`, {
        method: 'DELETE',
        headers,
      });
      const parsed = await parseSafeJsonResponse<any>(res);
      if (!parsed.ok) {
        onNotify('error', parsed.message || 'Could not delete component.');
        return;
      }
      await loadComponents();
      onNotify('success', 'Removed custom component.');
    } catch (err: any) {
      onNotify('error', err?.message || 'Failed to delete component.');
    }
  };

  const duplicateBlock = (id: string) => {
    const idx = blocks.findIndex((b) => b.id === id);
    if (idx === -1) return;
    const orig = blocks[idx];
    const copy: BuilderBlock = {
      ...orig,
      id: makeId(orig.type),
      heading: `${orig.heading} (Copy)`,
      style: { ...(orig.style || {}) },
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

  const reorderByDrop = (sourceId: string, targetId: string) => {
    if (!sourceId || sourceId === targetId) return;
    const srcIdx = blocks.findIndex((b) => b.id === sourceId);
    const dstIdx = blocks.findIndex((b) => b.id === targetId);
    if (srcIdx === -1 || dstIdx === -1) return;
    const next = [...blocks];
    const [moved] = next.splice(srcIdx, 1);
    next.splice(dstIdx, 0, moved);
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
        visibility,
        targetPlatform,
        targetIntegrationId: targetIntegrationId ? Number(targetIntegrationId) : null,
        themeTokens,
        headerConfig,
        footerConfig,
        navigationMenu,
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
      await loadRevisions(saved.id);
      onNotify('success', `Saved "${saved.name}" (Rev #${saved.current_revision || 1}) to Neon PostgreSQL.`);
      return saved;
    } catch (err: any) {
      onNotify('error', err?.message || 'Save request failed.');
      return null;
    } finally {
      setSaving(false);
    }
  };

  const handleRestoreRevision = async (revId: number) => {
    if (!activeSiteId) return;
    setRestoringRevId(revId);
    try {
      const headers = await authHeaders();
      const res = await fetch(`/api/admin/integrations/builder-sites/${activeSiteId}/revisions/${revId}/restore`, {
        method: 'POST',
        headers,
      });
      const parsed = await parseSafeJsonResponse<any>(res);
      if (!parsed.ok || !parsed.data?.site) {
        onNotify('error', parsed.message || 'Failed to restore revision.');
        return;
      }
      hydrateFromSite(parsed.data.site);
      await loadSites();
      onNotify('success', `Rolled back cleanly to Revision #${parsed.data.restoredFromRevision}.`);
    } catch (err: any) {
      onNotify('error', err?.message || 'Revision rollback failed.');
    } finally {
      setRestoringRevId(null);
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
          site: { name, slug, description, themeTokens, headerConfig, footerConfig, navigationMenu, blocks, seo },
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

  const handleDownloadWordPressZip = async (kind: 'theme' | 'plugin') => {
    setDownloadingWp(kind);
    try {
      const token = await getAuthToken();
      const headers: Record<string, string> = {};
      if (token) headers['Authorization'] = `Bearer ${token}`;
      const endpoint =
        kind === 'theme'
          ? '/api/admin/integrations/artifacts/wp-theme-zip'
          : '/api/admin/integrations/artifacts/wp-plugin-zip';
      const filename = kind === 'theme' ? 'madecc-group-theme.zip' : 'madecc-core-business-plugin.zip';
      const res = await fetch(endpoint, { headers });
      if (!res.ok) {
        const msg = await res.text().catch(() => '');
        onNotify('error', msg || `Failed to download ${filename}`);
        return;
      }
      const blob = await res.blob();
      triggerDownload(filename, 'application/zip', blob);
      onNotify('success', `Downloaded WordPress package ${filename} (${(blob.size / 1024).toFixed(1)} KB).`);
    } catch (err: any) {
      onNotify('error', err?.message || 'WordPress ZIP download failed.');
    } finally {
      setDownloadingWp(null);
    }
  };

  const handlePublishInternal = async (mode: 'draft' | 'publish') => {
    setPublishingInternal(true);
    try {
      const saved = await handleSave();
      const siteId = saved?.id || activeSiteId;
      if (!siteId) return;
      const headers = await authHeaders();
      const res = await fetch(`/api/admin/integrations/builder-sites/${siteId}/publish-internal`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          slug: internalTargetSlug.trim() || slug.trim(),
          mode,
        }),
      });
      const parsed = await parseSafeJsonResponse<any>(res);
      if (!parsed.ok) {
        onNotify('error', parsed.message || 'Internal CMS publish failed.');
        return;
      }
      const data = parsed.data || {};
      setLastPublishMeta({
        status: data.site?.status || (mode === 'publish' ? 'PUBLISHED' : 'DRAFT'),
        remoteUrl: data.cmsSlug ? `/${data.cmsSlug}` : null,
        at: data.site?.last_published_at || new Date().toISOString(),
      });
      if (mode === 'publish') setVisibility('PUBLIC');
      await loadSites();
      onNotify('success', data.message || 'Synced to MADECC CMS page.');
    } catch (err: any) {
      onNotify('error', err?.message || 'Internal CMS publish failed.');
    } finally {
      setPublishingInternal(false);
    }
  };

  const handlePublishExternal = async () => {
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
            <label className="text-xs font-medium text-slate-400 whitespace-nowrap" htmlFor="builder-site-select">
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
              className="bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-sm text-slate-100 focus:outline-none focus:border-amber-500 max-w-[260px]"
            >
              <option value="">
                {loadingSites ? 'Loading saved projects…' : 'Unsaved Draft (New)'}
              </option>
              {sites.map((s) => (
                <option key={s.id} value={String(s.id)}>
                  {s.name} ({s.slug}) · {s.visibility || s.status}
                </option>
              ))}
            </select>
          </div>
          <select
            aria-label="Page visibility"
            value={visibility}
            onChange={(e) => setVisibility(e.target.value as BuilderVisibility)}
            className="bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-amber-500"
          >
            <option value="DRAFT">Visibility: Draft</option>
            <option value="PUBLIC">Visibility: Public</option>
            <option value="PRIVATE">Visibility: Private</option>
          </select>
          <button
            type="button"
            onClick={resetToNewSite}
            className="px-2.5 py-1.5 text-xs font-medium text-slate-200 border border-slate-700 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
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
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-300 border border-slate-700 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              Internal Pages Studio
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
          )}
          <div className="inline-flex items-center border border-slate-700 rounded-lg overflow-hidden bg-slate-950 shrink-0">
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
              className="p-1.5 text-slate-400 hover:text-rose-400 border border-slate-700 rounded-lg hover:bg-slate-800 transition-colors shrink-0"
              title="Delete saved site"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-amber-500 text-slate-950 rounded-lg hover:bg-amber-400 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
            Save Revision
          </button>
        </div>
      </div>

      {/* Main 3-Pane Studio */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left: Section Outline + Components + Portable Exports */}
        <div className="lg:col-span-3 border border-slate-800 bg-slate-900/70 rounded-xl overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800 gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-100">Sections</h3>
              <p className="text-xs text-slate-400 tabular-nums">
                {blocks.length} block{blocks.length === 1 ? '' : 's'} · Drag to reorder
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowComponentsDrawer((v) => !v)}
                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-200 border border-slate-700 rounded-lg hover:bg-slate-800 whitespace-nowrap"
                title="Reusable Components Library"
              >
                <Layers className="w-3.5 h-3.5 text-amber-400" />
                Library
              </button>
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setShowAddMenu((v) => !v)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-amber-400 border border-amber-500/40 rounded-lg hover:bg-amber-500/10 whitespace-nowrap"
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
          </div>

          {showComponentsDrawer && (
            <div className="border-b border-slate-800 bg-slate-950/90 p-3 space-y-2 max-h-64 overflow-y-auto">
              <div className="flex items-center justify-between text-xs font-semibold text-amber-400">
                <span>Reusable Section Components</span>
                <button type="button" onClick={() => setShowComponentsDrawer(false)} className="text-slate-400 hover:text-slate-200">
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              {components.length === 0 ? (
                <p className="text-[11px] text-slate-400">No components saved yet.</p>
              ) : (
                <div className="space-y-1.5">
                  {components.map((c) => (
                    <div key={c.id} className="flex items-center justify-between gap-2 p-2 border border-slate-800 rounded-lg bg-slate-900/70">
                      <button
                        type="button"
                        onClick={() => insertSavedComponent(c)}
                        className="text-left min-w-0 flex-1 hover:text-amber-300"
                      >
                        <div className="text-xs font-medium text-slate-100 truncate">{c.name}</div>
                        <div className="text-[10px] text-slate-400 truncate">
                          {c.is_system ? 'System Template' : 'Custom'} · {c.category}
                        </div>
                      </button>
                      {!c.is_system && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteComponent(c.id)}
                          className="p-1 text-slate-400 hover:text-rose-400 shrink-0"
                          title="Delete custom component"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="divide-y divide-slate-800/80 max-h-[520px] overflow-y-auto">
            {blocks.map((block, idx) => {
              const active = selectedBlock?.id === block.id;
              return (
                <div
                  key={block.id}
                  draggable
                  onDragStart={() => setDraggedBlockId(block.id)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => {
                    if (draggedBlockId) reorderByDrop(draggedBlockId, block.id);
                    setDraggedBlockId(null);
                  }}
                  onDragEnd={() => setDraggedBlockId(null)}
                  onClick={() => {
                    setSelectedBlockId(block.id);
                    setInspectorTab('block');
                  }}
                  className={`px-3 py-2.5 cursor-pointer transition-colors ${
                    active ? 'bg-slate-800/90 text-slate-100' : 'hover:bg-slate-800/40 text-slate-300'
                  } ${draggedBlockId === block.id ? 'opacity-50' : ''}`}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <GripVertical className="w-3.5 h-3.5 text-slate-500 shrink-0 cursor-grab" />
                      <div className="min-w-0">
                        <div className="text-[11px] text-amber-400/90 font-medium capitalize flex items-center gap-1.5">
                          <span>
                            {idx + 1}. {block.type.replace('_', ' ')}
                          </span>
                          {block.style?.mobileHidden && (
                            <span className="text-[10px] text-slate-400">(Mobile hidden)</span>
                          )}
                        </div>
                        <div className="text-xs font-medium truncate mt-0.5">
                          {block.heading || 'Untitled section'}
                        </div>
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
          <div className="p-3.5 border-t border-slate-800 space-y-2.5">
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
                  className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium text-slate-200 border border-slate-700 rounded-lg hover:border-amber-500/60 hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap"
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
            <div className="pt-2 border-t border-slate-800/80 space-y-1.5">
              <div className="text-[11px] font-medium text-slate-400">WordPress Installable Packages</div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={downloadingWp !== null}
                  onClick={() => void handleDownloadWordPressZip('theme')}
                  className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium text-amber-300 border border-amber-500/30 rounded-lg hover:bg-amber-500/10 disabled:opacity-50 whitespace-nowrap"
                >
                  {downloadingWp === 'theme' ? <Loader2 className="w-3 h-3 animate-spin" /> : <Package className="w-3 h-3" />}
                  Theme .zip
                </button>
                <button
                  type="button"
                  disabled={downloadingWp !== null}
                  onClick={() => void handleDownloadWordPressZip('plugin')}
                  className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium text-amber-300 border border-amber-500/30 rounded-lg hover:bg-amber-500/10 disabled:opacity-50 whitespace-nowrap"
                >
                  {downloadingWp === 'plugin' ? <Loader2 className="w-3 h-3 animate-spin" /> : <Package className="w-3 h-3" />}
                  Plugin .zip
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Center: Safe Live Responsive Canvas Preview */}
        <div className="lg:col-span-5 border border-slate-800 bg-slate-950 rounded-xl p-3 overflow-x-auto">
          <div className="flex items-center justify-between text-[11px] text-slate-400 pb-2 mb-2 border-b border-slate-800">
            <span className="font-mono truncate">/{slug || 'madecc-page'}</span>
            <span className="capitalize">
              {viewport} · {visibility.toLowerCase()} · {themeTokens.surfaceMode}
            </span>
          </div>

          <div
            className={`mx-auto transition-all duration-200 border overflow-hidden ${previewWidthClass} ${previewRadius} ${
              previewIsDark ? 'bg-[#0B1120] text-slate-100 border-slate-800' : 'bg-slate-50 text-slate-900 border-slate-200'
            }`}
          >
            {/* Preview Header & Navigation */}
            <div
              className={`px-5 py-3 border-b flex flex-wrap items-center justify-between gap-2 ${
                previewIsDark ? 'bg-slate-900/90 border-slate-800' : 'bg-white border-slate-200'
              }`}
            >
              <span className="text-xs font-bold tracking-tight">{themeTokens.brandName || name}</span>
              {viewport !== 'mobile' && navigationMenu.length > 0 && (
                <div className="flex items-center gap-3 text-[11px] opacity-80">
                  {navigationMenu.slice(0, 5).map((nav, i) => (
                    <span key={i}>{nav.label}</span>
                  ))}
                </div>
              )}
              {headerConfig.ctaLabel && (
                <span
                  className={`px-2.5 py-1 text-[10px] font-semibold text-slate-950 ${previewRadius}`}
                  style={{ backgroundColor: themeTokens.accentColor }}
                >
                  {headerConfig.ctaLabel}
                </span>
              )}
            </div>

            <div className={`divide-y ${previewIsDark ? 'divide-slate-800' : 'divide-slate-200'}`}>
              {blocks.map((block) => {
                if (viewport === 'mobile' && block.style?.mobileHidden) {
                  return (
                    <div
                      key={block.id}
                      onClick={() => {
                        setSelectedBlockId(block.id);
                        setInspectorTab('block');
                      }}
                      className="px-4 py-2 text-[11px] text-slate-500 italic cursor-pointer bg-slate-900/40"
                    >
                      Hidden on mobile: {block.heading || block.type}
                    </div>
                  );
                }

                const isSelected = selectedBlock?.id === block.id;
                const safeImg = isSafePreviewUrl(block.imageUrl);
                const centered = block.alignment === 'center';
                const mutedCls = previewIsDark ? 'text-slate-400' : 'text-slate-600';
                const surfaceCls = previewIsDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200';
                const padCls =
                  block.style?.paddingY === 'compact'
                    ? 'py-5'
                    : block.style?.paddingY === 'spacious'
                      ? 'py-11'
                      : 'py-8';
                const fontScaleCls =
                  block.style?.fontScale === 'sm' ? 'text-[11px]' : block.style?.fontScale === 'lg' ? 'text-sm' : 'text-xs';
                const desktopCols = block.style?.desktopColumns;
                const gridColsCls =
                  viewport === 'mobile'
                    ? 'grid-cols-1'
                    : desktopCols === 1
                      ? 'grid-cols-1'
                      : desktopCols === 2
                        ? 'grid-cols-2'
                        : desktopCols === 4 && viewport === 'desktop'
                          ? 'grid-cols-4'
                          : 'grid-cols-2';

                return (
                  <section
                    key={block.id}
                    onClick={() => {
                      setSelectedBlockId(block.id);
                      setInspectorTab('block');
                    }}
                    style={{
                      ...(block.style?.backgroundColor ? { backgroundColor: block.style.backgroundColor } : {}),
                      ...(block.style?.textColor ? { color: block.style.textColor } : {}),
                    }}
                    className={`px-6 ${padCls} cursor-pointer transition-colors relative ${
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
                      <h1 className="text-xl font-bold tracking-tight leading-tight mb-2">{block.heading}</h1>
                    ) : (
                      <h2 className="text-base font-bold tracking-tight leading-snug mb-1.5">{block.heading}</h2>
                    )}
                    {block.subheading && (
                      <p className={`${fontScaleCls} leading-relaxed mb-3 ${mutedCls} ${centered ? 'mx-auto max-w-md' : ''}`}>
                        {block.subheading}
                      </p>
                    )}
                    {block.body && (
                      <p className={`${fontScaleCls} leading-relaxed whitespace-pre-line mb-3 opacity-90`}>{block.body}</p>
                    )}

                    {block.type === 'metrics' && Array.isArray(block.items) && block.items.length > 0 && (
                      <div className={`grid gap-3 mt-4 text-left ${gridColsCls}`}>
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
                        <div className={`grid gap-2.5 mt-4 text-left ${gridColsCls}`}>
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

            <div className={`px-5 py-3 border-t text-[10px] space-y-0.5 ${previewIsDark ? 'border-slate-800 text-slate-400' : 'border-slate-200 text-slate-500'}`}>
              <div>{footerConfig.copyrightText || `© ${new Date().getFullYear()} ${themeTokens.brandName || name}`}</div>
              {footerConfig.tagline && <div className="opacity-80">{footerConfig.tagline}</div>}
            </div>
          </div>
        </div>

        {/* Right: Inspector Panel */}
        <div className="lg:col-span-4 border border-slate-800 bg-slate-900/70 rounded-xl overflow-hidden">
          <div className="flex border-b border-slate-800 text-xs font-medium overflow-x-auto">
            {(
              [
                { id: 'block', label: 'Block' },
                { id: 'layout', label: 'Header & Nav' },
                { id: 'theme', label: 'Theme' },
                { id: 'seo', label: 'SEO' },
                { id: 'history', label: 'History' },
                { id: 'publish', label: 'Publish' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setInspectorTab(t.id)}
                className={`px-3 py-2.5 text-center border-b-2 transition-colors whitespace-nowrap shrink-0 ${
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
                <div className="flex items-center justify-between text-slate-400 pb-2 border-b border-slate-800 gap-2">
                  <span className="font-semibold text-slate-200 capitalize truncate">
                    {selectedBlock.type.replace('_', ' ')} Section
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={savingComponent}
                      onClick={() => void handleSaveSelectedAsComponent()}
                      className="inline-flex items-center gap-1 px-2 py-1 text-[11px] text-amber-400 border border-amber-500/30 rounded hover:bg-amber-500/10 whitespace-nowrap"
                      title="Save section as reusable component"
                    >
                      <BookmarkPlus className="w-3 h-3" />
                      Save Preset
                    </button>
                    <select
                      value={selectedBlock.alignment || 'left'}
                      onChange={(e) => updateSelectedBlock({ alignment: e.target.value === 'center' ? 'center' : 'left' })}
                      className="bg-slate-950 border border-slate-700 rounded px-2 py-1 text-[11px] text-slate-200"
                    >
                      <option value="left">Left</option>
                      <option value="center">Center</option>
                    </select>
                  </div>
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
                    <div className="flex items-center justify-between">
                      <label className="text-slate-400">Section Image</label>
                      <button
                        type="button"
                        onClick={() => setShowMediaPicker(true)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium text-amber-400 border border-amber-500/40 rounded-lg hover:bg-amber-500/10"
                      >
                        <ImageIcon className="w-3.5 h-3.5" />
                        Choose from Media Library
                      </button>
                    </div>
                    <input
                      type="url"
                      placeholder="https://res.cloudinary.com/... or /uploads/..."
                      value={selectedBlock.imageUrl || ''}
                      onChange={(e) => updateSelectedBlock({ imageUrl: e.target.value })}
                      className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-slate-100 focus:outline-none focus:border-amber-500"
                    />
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

                {/* Per-block Spacing, Typography & Responsive Overrides */}
                <div className="pt-3 border-t border-slate-800 space-y-2.5">
                  <div className="font-semibold text-slate-200">Spacing & Responsive Style</div>
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="block text-slate-400 mb-1 text-[11px]">Padding</label>
                      <select
                        value={selectedBlock.style?.paddingY || 'normal'}
                        onChange={(e) => updateSelectedBlockStyle({ paddingY: e.target.value as BuilderBlockStyle['paddingY'] })}
                        className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1 text-[11px] text-slate-100"
                      >
                        <option value="compact">Compact</option>
                        <option value="normal">Normal</option>
                        <option value="spacious">Spacious</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-slate-400 mb-1 text-[11px]">Width</label>
                      <select
                        value={selectedBlock.style?.maxWidth || 'standard'}
                        onChange={(e) => updateSelectedBlockStyle({ maxWidth: e.target.value as BuilderBlockStyle['maxWidth'] })}
                        className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1 text-[11px] text-slate-100"
                      >
                        <option value="narrow">Narrow</option>
                        <option value="standard">Standard</option>
                        <option value="wide">Wide</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-slate-400 mb-1 text-[11px]">Text Size</label>
                      <select
                        value={selectedBlock.style?.fontScale || 'base'}
                        onChange={(e) => updateSelectedBlockStyle({ fontScale: e.target.value as BuilderBlockStyle['fontScale'] })}
                        className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1 text-[11px] text-slate-100"
                      >
                        <option value="sm">Small</option>
                        <option value="base">Base</option>
                        <option value="lg">Large</option>
                      </select>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-slate-400 mb-1 text-[11px]">Background Hex</label>
                      <input
                        type="text"
                        placeholder="Default surface"
                        value={selectedBlock.style?.backgroundColor || ''}
                        onChange={(e) => updateSelectedBlockStyle({ backgroundColor: e.target.value })}
                        className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1 text-[11px] text-slate-100 font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-400 mb-1 text-[11px]">Text Hex</label>
                      <input
                        type="text"
                        placeholder="Default ink"
                        value={selectedBlock.style?.textColor || ''}
                        onChange={(e) => updateSelectedBlockStyle({ textColor: e.target.value })}
                        className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1 text-[11px] text-slate-100 font-mono"
                      />
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <label className="inline-flex items-center gap-2 text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(selectedBlock.style?.mobileHidden)}
                        onChange={(e) => updateSelectedBlockStyle({ mobileHidden: e.target.checked })}
                        className="rounded border-slate-700 bg-slate-950 text-amber-500"
                      />
                      Hide section on mobile screens
                    </label>
                    {['features', 'metrics', 'pricing'].includes(selectedBlock.type) && (
                      <select
                        value={selectedBlock.style?.desktopColumns || (selectedBlock.type === 'metrics' ? 4 : 3)}
                        onChange={(e) =>
                          updateSelectedBlockStyle({ desktopColumns: Number(e.target.value) as 1 | 2 | 3 | 4 })
                        }
                        className="bg-slate-950 border border-slate-700 rounded px-2 py-1 text-[11px] text-slate-100"
                      >
                        <option value={1}>1 col</option>
                        <option value={2}>2 cols</option>
                        <option value={3}>3 cols</option>
                        <option value={4}>4 cols</option>
                      </select>
                    )}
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

            {inspectorTab === 'layout' && (
              <div className="space-y-4">
                <div className="space-y-2.5">
                  <div className="font-semibold text-slate-200">Header Settings</div>
                  <label className="inline-flex items-center gap-2 text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(headerConfig.sticky)}
                      onChange={(e) => setHeaderConfig((p) => ({ ...p, sticky: e.target.checked }))}
                      className="rounded border-slate-700 bg-slate-950 text-amber-500"
                    />
                    Sticky top header bar
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-slate-400 mb-1">Header CTA Label</label>
                      <input
                        type="text"
                        value={headerConfig.ctaLabel || ''}
                        onChange={(e) => setHeaderConfig((p) => ({ ...p, ctaLabel: e.target.value }))}
                        className="w-full bg-slate-950 border border-slate-700 rounded px-2.5 py-1.5 text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-400 mb-1">Header CTA URL</label>
                      <input
                        type="text"
                        value={headerConfig.ctaUrl || ''}
                        onChange={(e) => setHeaderConfig((p) => ({ ...p, ctaUrl: e.target.value }))}
                        className="w-full bg-slate-950 border border-slate-700 rounded px-2.5 py-1.5 text-slate-100"
                      />
                    </div>
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-800 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-200">Navigation Menu ({navigationMenu.length})</span>
                    <button
                      type="button"
                      onClick={() => setNavigationMenu((p) => [...p, { label: 'New Link', href: '/' }])}
                      className="text-amber-400 hover:text-amber-300 font-medium inline-flex items-center gap-1"
                    >
                      <Plus className="w-3 h-3" /> Add Link
                    </button>
                  </div>
                  <div className="space-y-2">
                    {navigationMenu.map((item, idx) => (
                      <div key={idx} className="grid grid-cols-12 gap-1.5 items-center">
                        <input
                          type="text"
                          placeholder="Label"
                          value={item.label}
                          onChange={(e) => {
                            const next = [...navigationMenu];
                            next[idx] = { ...next[idx], label: e.target.value };
                            setNavigationMenu(next);
                          }}
                          className="col-span-5 bg-slate-950 border border-slate-700 rounded px-2 py-1 text-slate-100"
                        />
                        <input
                          type="text"
                          placeholder="/path"
                          value={item.href}
                          onChange={(e) => {
                            const next = [...navigationMenu];
                            next[idx] = { ...next[idx], href: e.target.value };
                            setNavigationMenu(next);
                          }}
                          className="col-span-6 bg-slate-950 border border-slate-700 rounded px-2 py-1 text-slate-100 font-mono"
                        />
                        <button
                          type="button"
                          onClick={() => setNavigationMenu((p) => p.filter((_, i) => i !== idx))}
                          className="col-span-1 p-1 text-slate-400 hover:text-rose-400"
                          title="Remove link"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-800 space-y-2.5">
                  <div className="font-semibold text-slate-200">Footer Configuration</div>
                  <div>
                    <label className="block text-slate-400 mb-1">Footer Tagline</label>
                    <input
                      type="text"
                      value={footerConfig.tagline || ''}
                      onChange={(e) => setFooterConfig((p) => ({ ...p, tagline: e.target.value }))}
                      className="w-full bg-slate-950 border border-slate-700 rounded px-2.5 py-1.5 text-slate-100"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">Copyright Line (optional)</label>
                    <input
                      type="text"
                      placeholder="© 2026 MADECC GROUP"
                      value={footerConfig.copyrightText || ''}
                      onChange={(e) => setFooterConfig((p) => ({ ...p, copyrightText: e.target.value }))}
                      className="w-full bg-slate-950 border border-slate-700 rounded px-2.5 py-1.5 text-slate-100"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-slate-400 mb-1">Contact Email</label>
                      <input
                        type="email"
                        value={footerConfig.contactEmail || ''}
                        onChange={(e) => setFooterConfig((p) => ({ ...p, contactEmail: e.target.value }))}
                        className="w-full bg-slate-950 border border-slate-700 rounded px-2.5 py-1.5 text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-400 mb-1">Phone</label>
                      <input
                        type="text"
                        value={footerConfig.contactPhone || ''}
                        onChange={(e) => setFooterConfig((p) => ({ ...p, contactPhone: e.target.value }))}
                        className="w-full bg-slate-950 border border-slate-700 rounded px-2.5 py-1.5 text-slate-100"
                      />
                    </div>
                  </div>
                </div>
              </div>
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
                      value={/^#([0-9a-fA-F]{6})$/.test(themeTokens.accentColor) ? themeTokens.accentColor : '#C9A24A'}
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
                    placeholder="https://madeccgroup.online/..."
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

            {inspectorTab === 'history' && (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 font-semibold text-slate-200">
                    <History className="w-3.5 h-3.5 text-amber-400" />
                    Revision History & Rollback
                  </div>
                  {activeSiteId && (
                    <button
                      type="button"
                      onClick={() => void loadRevisions(activeSiteId)}
                      className="text-slate-400 hover:text-slate-200"
                      title="Refresh revisions"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                {!activeSiteId ? (
                  <p className="text-slate-400">Save this project first to create and restore revision snapshots.</p>
                ) : loadingRevisions ? (
                  <div className="flex items-center gap-2 text-slate-400 py-4">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading revisions…
                  </div>
                ) : revisions.length === 0 ? (
                  <p className="text-slate-400">No revisions recorded yet.</p>
                ) : (
                  <div className="space-y-2">
                    {revisions.map((rev) => (
                      <div key={rev.id} className="p-2.5 border border-slate-800 rounded-lg bg-slate-950/70 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono font-semibold text-amber-400">Rev #{rev.revision_number}</span>
                          <button
                            type="button"
                            disabled={restoringRevId !== null}
                            onClick={() => void handleRestoreRevision(rev.id)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-200 border border-slate-700 rounded hover:border-amber-500/50 hover:text-amber-300 disabled:opacity-50"
                          >
                            {restoringRevId === rev.id ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <RotateCcw className="w-3 h-3" />
                            )}
                            Restore
                          </button>
                        </div>
                        <div className="text-slate-300">{rev.change_summary || rev.name}</div>
                        <div className="text-[10px] text-slate-500 font-mono">
                          {new Date(rev.created_at).toLocaleString()} {rev.created_by ? `· ${rev.created_by}` : ''}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {inspectorTab === 'publish' && (
              <div className="space-y-4">
                {/* Direct Publish to MADECC Live Website CMS */}
                <div className="p-3 border border-amber-500/30 bg-amber-500/5 rounded-xl space-y-2.5">
                  <div className="flex items-center gap-1.5 font-semibold text-amber-300">
                    <Globe className="w-3.5 h-3.5" />
                    MADECC Website (Internal CMS)
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">Target Page Slug</label>
                    <input
                      type="text"
                      placeholder={slug || 'landing-page'}
                      value={internalTargetSlug}
                      onChange={(e) => setInternalTargetSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-'))}
                      className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-100 font-mono"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={publishingInternal}
                      onClick={() => void handlePublishInternal('draft')}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-[11px] font-medium text-slate-200 border border-slate-700 rounded-lg hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
                    >
                      Save CMS Draft
                    </button>
                    <button
                      type="button"
                      disabled={publishingInternal}
                      onClick={() => void handlePublishInternal('publish')}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold bg-amber-500 text-slate-950 rounded-lg hover:bg-amber-400 disabled:opacity-50 whitespace-nowrap"
                    >
                      {publishingInternal ? <Loader2 className="w-3 h-3 animate-spin" /> : <Globe className="w-3 h-3" />}
                      Publish Live
                    </button>
                  </div>
                </div>

                <div className="pt-2 border-t border-slate-800 space-y-3">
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
                    <label className="block text-slate-400 mb-1">Direct External Integration</label>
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
                    onClick={() => void handlePublishExternal()}
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold bg-slate-800 text-slate-100 border border-slate-700 rounded-lg hover:border-amber-500/50 disabled:opacity-40 transition-colors"
                  >
                    {publishing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                    Push to External Platform
                  </button>
                </div>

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
                        Open live page <ExternalLink className="w-3 h-3" />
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

      {/* Integrated MADECC Media Picker Modal */}
      {showMediaPicker && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-5xl max-h-[88vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-800">
              <div>
                <h3 className="text-sm font-semibold text-slate-100">Select or Upload Media Asset</h3>
                <p className="text-xs text-slate-400">Pick an existing verified MADECC asset or upload a new file to Neon/Cloudinary/Supabase.</p>
              </div>
              <button
                type="button"
                onClick={() => setShowMediaPicker(false)}
                className="p-1.5 text-slate-400 hover:text-slate-100 rounded-lg hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4 bg-white">
              <CmsMediaLibrary
                isPickerMode
                filterType="image"
                onSelectMedia={(media: MediaItem) => {
                  const chosenUrl = media.fileUrl || (media as any).url || '';
                  if (chosenUrl) {
                    updateSelectedBlock({
                      imageUrl: chosenUrl,
                      imageAlt: media.altText || media.title || selectedBlock?.heading || '',
                    });
                    onNotify('success', `Inserted media "${media.title || 'asset'}" into section.`);
                  }
                  setShowMediaPicker(false);
                }}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
