import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Leaf,
  Plus,
  Edit,
  Trash2,
  Eye,
  Save,
  Download,
  CheckCircle2,
  Clock,
  FileText,
  ArrowUp,
  ArrowDown,
  Upload,
  X,
  History,
  Globe,
  RotateCcw,
  Send,
  Calendar,
  Image as ImageIcon,
  FolderOpen,
  EyeOff,
  AlertTriangle,
  Search,
  RefreshCw,
  ExternalLink,
  HardHat,
  Building2,
  Sparkles,
} from 'lucide-react';
import { exportSustainabilityPDF, exportSustainabilityDOCX } from '../lib/exportEngine.ts';
import { safeApiFetch } from '../lib/safeApiFetch.ts';
import {
  uploadMediaAssetDirect,
  SAFE_ADMIN_DOCUMENT_ACCEPT,
  SAFE_ADMIN_IMAGE_ACCEPT,
} from '../lib/directMediaUpload.ts';
import { getAuthToken } from '../lib/firebase.ts';
import { getCsrfHeaders } from '../lib/csrf.ts';
import { notifyCmsContentUpdated } from '../lib/cmsSync.ts';
import CmsMediaLibrary from './CmsMediaLibrary.tsx';

interface EsgDocument {
  title: string;
  fileUrl: string;
  docType: string;
  version?: string;
}

interface EsgSectionVisibility {
  hero: boolean;
  metrics: boolean;
  vision: boolean;
  policies: boolean;
  documents: boolean;
  initiatives: boolean;
  socialProjects: boolean;
  cta: boolean;
}

interface EsgSeoConfig {
  metaTitle: string;
  metaDescription: string;
  keywords: string;
  canonicalUrl: string;
  ogImage: string;
  robots: string;
}

interface SustainabilityContent {
  title: string;
  eyebrow: string;
  heroSubtitle: string;
  heroImage: string | null;
  introduction: string;
  environmentalPolicy: string;
  safetyPolicy: string;
  localEconomicCommitment: string;
  documents: EsgDocument[];
  ctaTitle: string;
  ctaSubtitle: string;
  ctaButtonLabel: string;
  ctaButtonTarget: string;
  sectionVisibility: EsgSectionVisibility;
  seoConfig: EsgSeoConfig;
}

interface Initiative {
  id: number;
  title: string;
  category: string;
  description: string;
  impactSummary: string | null;
  image: string | null;
  displayOrder: number;
  status: string;
  featured?: boolean;
}

interface SocialProject {
  id: number;
  title: string;
  category: string;
  location: string;
  dateCompleted: string | null;
  description: string;
  impactMetricsText: string | null;
  image: string | null;
  displayOrder: number;
  status: string;
  featured?: boolean;
}

interface Metric {
  id: number;
  label: string;
  value: string;
  category: string;
  icon: string;
  displayOrder: number;
  status: string;
}

interface RevisionRecord {
  id: number;
  version: number;
  snapshotJson: Partial<SustainabilityContent>;
  action: string;
  changeSummary: string | null;
  createdBy: string | null;
  createdAt: string;
}

type AdminTab = 'overview' | 'initiatives' | 'social' | 'metrics' | 'documents' | 'publish' | 'revisions' | 'audit';
type MediaPickerTarget =
  | null
  | { kind: 'heroImage' }
  | { kind: 'ogImage' }
  | { kind: 'initiative' }
  | { kind: 'social' }
  | { kind: 'document'; index?: number };

const DEFAULT_VISIBILITY: EsgSectionVisibility = {
  hero: true,
  metrics: true,
  vision: true,
  policies: true,
  documents: true,
  initiatives: true,
  socialProjects: true,
  cta: true,
};

const DEFAULT_SEO: EsgSeoConfig = {
  metaTitle: 'Sustainability & Social Impact | MADECC GROUP',
  metaDescription:
    'Low-carbon construction, local economic empowerment, and ISO-aligned QHSE practices by MADECC GROUP across Cameroon.',
  keywords: 'sustainable construction Cameroon, ESG, QHSE safety, green building, MADECC GROUP',
  canonicalUrl: '/sustainability',
  ogImage: '',
  robots: 'index, follow',
};

const EMPTY_CONTENT: SustainabilityContent = {
  title: 'Sustainability & Social Impact',
  eyebrow: 'ESG & Environmental Responsibility',
  heroSubtitle: 'Building responsibly. Creating lasting value.',
  heroImage: null,
  introduction: '',
  environmentalPolicy: '',
  safetyPolicy: '',
  localEconomicCommitment: '',
  documents: [],
  ctaTitle: 'Partner with MADECC on Sustainable Construction',
  ctaSubtitle:
    'Ready to plan your next residential, commercial, or civil project with eco-friendly engineering and guaranteed quality?',
  ctaButtonLabel: 'Request a Quote',
  ctaButtonTarget: 'request-a-quote',
  sectionVisibility: { ...DEFAULT_VISIBILITY },
  seoConfig: { ...DEFAULT_SEO },
};

const STATUS_BADGE: Record<string, string> = {
  PUBLISHED: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/30',
  DRAFT: 'text-amber-300 bg-amber-500/10 border-amber-500/30',
  PENDING_REVIEW: 'text-sky-300 bg-sky-500/10 border-sky-500/30',
  APPROVED: 'text-teal-300 bg-teal-500/10 border-teal-500/30',
  UNPUBLISHED: 'text-orange-300 bg-orange-500/10 border-orange-500/30',
  ARCHIVED: 'text-slate-400 bg-slate-800 border-slate-700',
};

const INITIATIVE_CATEGORIES = [
  'Sustainable Construction',
  'Environmental Responsibility',
  'Resource Efficiency',
  'Safety & Health',
  'Local Economic Impact',
];

const SOCIAL_CATEGORIES = [
  'Community Participation',
  'Local Employment & Skills',
  'Technical Training',
  'Skills Development',
  'Health & Safety',
];

const METRIC_ICONS = ['Users', 'ShieldCheck', 'Building2', 'Award', 'Leaf', 'TrendingUp', 'Heart', 'Globe2', 'HardHat', 'Sparkles'];

const CTA_TARGETS = [
  { value: 'request-a-quote', label: 'Request a Quote' },
  { value: 'schedule-consultation', label: 'Schedule Consultation' },
  { value: 'contact', label: 'Contact Page' },
  { value: 'projects', label: 'Projects Portfolio' },
  { value: 'services', label: 'Engineering Services' },
  { value: 'tenders', label: 'Tenders & Procurement' },
  { value: 'suppliers', label: 'Suppliers & Subcontractors' },
  { value: 'about', label: 'About MADECC' },
];

function hydrateContent(raw: any): SustainabilityContent {
  if (!raw || typeof raw !== 'object') return { ...EMPTY_CONTENT };
  return {
    title: raw.title ?? EMPTY_CONTENT.title,
    eyebrow: raw.eyebrow ?? EMPTY_CONTENT.eyebrow,
    heroSubtitle: raw.heroSubtitle ?? EMPTY_CONTENT.heroSubtitle,
    heroImage: raw.heroImage ?? null,
    introduction: raw.introduction ?? '',
    environmentalPolicy: raw.environmentalPolicy ?? '',
    safetyPolicy: raw.safetyPolicy ?? '',
    localEconomicCommitment: raw.localEconomicCommitment ?? '',
    documents: Array.isArray(raw.documents) ? raw.documents : [],
    ctaTitle: raw.ctaTitle ?? EMPTY_CONTENT.ctaTitle,
    ctaSubtitle: raw.ctaSubtitle ?? EMPTY_CONTENT.ctaSubtitle,
    ctaButtonLabel: raw.ctaButtonLabel ?? EMPTY_CONTENT.ctaButtonLabel,
    ctaButtonTarget: raw.ctaButtonTarget ?? EMPTY_CONTENT.ctaButtonTarget,
    sectionVisibility: { ...DEFAULT_VISIBILITY, ...(raw.sectionVisibility || {}) },
    seoConfig: { ...DEFAULT_SEO, ...(raw.seoConfig || {}) },
  };
}

function toDatetimeLocalValue(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export const AdminSustainability: React.FC = () => {
  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [loading, setLoading] = useState(true);

  // Separate editor draft state vs live published baseline
  const [content, setContent] = useState<SustainabilityContent>({ ...EMPTY_CONTENT });
  const [publishedContent, setPublishedContent] = useState<SustainabilityContent>({ ...EMPTY_CONTENT });
  const [hasServerDraft, setHasServerDraft] = useState(false);
  const [localDirty, setLocalDirty] = useState(false);
  const [liveStatus, setLiveStatus] = useState<string>('PUBLISHED');
  const [liveVersion, setLiveVersion] = useState<number>(1);
  const [publishedAt, setPublishedAt] = useState<string | null>(null);
  const [publishedBy, setPublishedBy] = useState<string | null>(null);
  const [scheduledPublishAt, setScheduledPublishAt] = useState<string | null>(null);
  const [scheduleInput, setScheduleInput] = useState<string>('');
  const [changeSummary, setChangeSummary] = useState<string>('');

  const [initiatives, setInitiatives] = useState<Initiative[]>([]);
  const [socialProjects, setSocialProjects] = useState<SocialProject[]>([]);
  const [metrics, setMetrics] = useState<Metric[]>([]);
  const [revisions, setRevisions] = useState<RevisionRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [uploadingField, setUploadingField] = useState<string | null>(null);
  const [uploadPercent, setUploadPercent] = useState<number>(0);
  const [msg, setMsg] = useState<{ text: string; type: 'success' | 'error' | 'info' } | null>(null);

  // Inline confirmation keys (zero window.confirm!)
  const [confirmKey, setConfirmKey] = useState<string | null>(null);

  // Media library picker & Draft preview modals
  const [mediaPickerTarget, setMediaPickerTarget] = useState<MediaPickerTarget>(null);
  const [previewOpen, setPreviewOpen] = useState(false);

  // Item CRUD modals
  const [initModalOpen, setInitModalOpen] = useState(false);
  const [editingInit, setEditingInit] = useState<Partial<Initiative> | null>(null);

  const [socialModalOpen, setSocialModalOpen] = useState(false);
  const [editingSocial, setEditingSocial] = useState<Partial<SocialProject> | null>(null);

  const [metricModalOpen, setMetricModalOpen] = useState(false);
  const [editingMetric, setEditingMetric] = useState<Partial<Metric> | null>(null);

  // Document modal
  const [docModalOpen, setDocModalOpen] = useState(false);
  const [editingDoc, setEditingDoc] = useState<EsgDocument>({ title: '', fileUrl: '', docType: 'PDF', version: 'v1.0' });
  const [editingDocIndex, setEditingDocIndex] = useState<number | null>(null);

  const hiddenFileInputRef = useRef<HTMLInputElement | null>(null);
  const pendingUploadHandlerRef = useRef<((file: File) => void) | null>(null);

  const notify = (text: string, type: 'success' | 'error' | 'info' = 'success') => {
    setMsg({ text, type });
  };

  const loadData = useCallback(async (preserveLocalDraft = false) => {
    setLoading(true);
    const res = await safeApiFetch<any>('/api/admin/sustainability');
    if (res.ok && res.data?.success) {
      const d = res.data;
      const pub = hydrateContent(d.publishedContent || d.content);
      setPublishedContent(pub);
      const serverDraftExists = Boolean(d.hasUnpublishedDraft && d.draftPayload);
      setHasServerDraft(serverDraftExists);
      if (!preserveLocalDraft) {
        setContent(serverDraftExists ? hydrateContent(d.draftPayload) : pub);
        setLocalDirty(false);
      }
      setLiveStatus(d.status || d.content?.status || 'PUBLISHED');
      setLiveVersion(Number(d.version || d.content?.version || 1));
      setPublishedAt(d.publishedAt || d.content?.publishedAt || null);
      setPublishedBy(d.publishedBy || null);
      setScheduledPublishAt(d.scheduledPublishAt || null);
      setScheduleInput(toDatetimeLocalValue(d.scheduledPublishAt || null));
      if (Array.isArray(d.initiatives)) setInitiatives(d.initiatives);
      if (Array.isArray(d.socialProjects)) setSocialProjects(d.socialProjects);
      if (Array.isArray(d.metrics)) setMetrics(d.metrics);
      if (Array.isArray(d.revisions)) setRevisions(d.revisions);
      if (Array.isArray(d.auditLogs)) setAuditLogs(d.auditLogs);
    } else {
      notify(res.message || 'Could not load Sustainability CMS data.', 'error');
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const updateContentField = <K extends keyof SustainabilityContent>(key: K, value: SustainabilityContent[K]) => {
    setContent((prev) => ({ ...prev, [key]: value }));
    setLocalDirty(true);
  };

  // Direct upload via existing Cloudinary / Supabase pipeline
  const triggerFileUpload = (
    fieldId: string,
    accept: string,
    fileType: 'image' | 'document',
    folder: string,
    onDone: (url: string, filename: string) => void
  ) => {
    pendingUploadHandlerRef.current = async (file: File) => {
      setUploadingField(fieldId);
      setUploadPercent(5);
      setMsg(null);
      try {
        const [authToken, csrfHeaders] = await Promise.all([
          getAuthToken().catch(() => null),
          getCsrfHeaders().catch(() => ({})),
        ]);
        const result = await uploadMediaAssetDirect({
          file,
          folder,
          fileType,
          authToken,
          csrfHeaders,
          useCmsEndpoint: true,
          onProgress: (p) => setUploadPercent(Math.max(5, Math.min(99, Math.round(p.percent)))),
        });
        if (!result?.url) {
          throw new Error('Upload completed without returning a public asset URL.');
        }
        onDone(result.url, result.filename || file.name);
        notify(`Uploaded "${file.name}" via ${result.storageProvider}.`, 'success');
      } catch (err: any) {
        notify(err?.message || 'File upload failed.', 'error');
      } finally {
        setUploadingField(null);
        setUploadPercent(0);
      }
    };
    const input = hiddenFileInputRef.current;
    if (input) {
      input.value = '';
      input.accept = accept;
      input.click();
    }
  };

  // --- DRAFT / PUBLISH / SCHEDULE / UNPUBLISH / ROLLBACK ---
  const handleSaveDraft = async (customPayload?: SustainabilityContent, summaryText?: string) => {
    setBusyAction('draft');
    setMsg(null);
    const payload = customPayload || content;
    const res = await safeApiFetch<any>('/api/admin/sustainability/draft', {
      method: 'PUT',
      json: {
        payload,
        changeSummary: summaryText || changeSummary || 'Saved ESG draft changes',
      },
    });
    setBusyAction(null);
    if (res.ok) {
      setHasServerDraft(true);
      setLocalDirty(false);
      notify(res.data?.message || 'Draft saved safely. Live published page was not modified.', 'success');
      void loadData(false);
    } else {
      notify(res.message || 'Failed to save draft.', 'error');
    }
  };

  const handleDiscardDraft = async () => {
    setBusyAction('discard');
    setConfirmKey(null);
    const res = await safeApiFetch<any>('/api/admin/sustainability/draft', { method: 'DELETE' });
    setBusyAction(null);
    if (res.ok) {
      setHasServerDraft(false);
      setLocalDirty(false);
      notify('Pending draft discarded. Editor reset to live published version.', 'info');
      void loadData(false);
    } else {
      notify(res.message || 'Failed to discard draft.', 'error');
    }
  };

  const handlePublishNow = async (customSummary?: string) => {
    setBusyAction('publish');
    setConfirmKey(null);
    setMsg(null);
    const res = await safeApiFetch<any>('/api/admin/sustainability/publish', {
      method: 'POST',
      json: {
        payload: content,
        changeSummary: customSummary || changeSummary.trim() || 'Published Sustainability & ESG update',
      },
    });
    setBusyAction(null);
    if (res.ok) {
      setChangeSummary('');
      setLocalDirty(false);
      setHasServerDraft(false);
      notify(res.data?.message || 'Published live to Neon database!', 'success');
      notifyCmsContentUpdated('sustainability');
      void loadData(false);
    } else {
      notify(res.message || 'Publish failed.', 'error');
    }
  };

  const handleUnpublish = async () => {
    setBusyAction('unpublish');
    setConfirmKey(null);
    const res = await safeApiFetch<any>('/api/admin/sustainability/unpublish', { method: 'POST', json: {} });
    setBusyAction(null);
    if (res.ok) {
      notify(res.data?.message || 'Sustainability page unpublished from public view.', 'info');
      notifyCmsContentUpdated('sustainability');
      void loadData(true);
    } else {
      notify(res.message || 'Unpublish failed.', 'error');
    }
  };

  const handleSchedulePublish = async () => {
    if (!scheduleInput) {
      notify('Please select a future date and time to schedule publication.', 'error');
      return;
    }
    const iso = new Date(scheduleInput).toISOString();
    setBusyAction('schedule');
    const res = await safeApiFetch<any>('/api/admin/sustainability/schedule', {
      method: 'POST',
      json: { scheduledPublishAt: iso, payload: content },
    });
    setBusyAction(null);
    if (res.ok) {
      setLocalDirty(false);
      notify(res.data?.message || 'Scheduled publication saved.', 'success');
      void loadData(false);
    } else {
      notify(res.message || 'Could not schedule publication.', 'error');
    }
  };

  const handleCancelSchedule = async () => {
    setBusyAction('cancel-schedule');
    const res = await safeApiFetch<any>('/api/admin/sustainability/schedule', {
      method: 'POST',
      json: { scheduledPublishAt: null },
    });
    setBusyAction(null);
    if (res.ok) {
      notify('Scheduled publication cancelled.', 'info');
      void loadData(true);
    } else {
      notify(res.message || 'Failed to cancel schedule.', 'error');
    }
  };

  const handleRestoreRevision = async (revId: number, publishImmediately: boolean) => {
    setBusyAction(`restore-${revId}`);
    setConfirmKey(null);
    const res = await safeApiFetch<any>(`/api/admin/sustainability/revisions/${revId}/restore`, {
      method: 'POST',
      json: { publishImmediately },
    });
    setBusyAction(null);
    if (res.ok) {
      notify(res.data?.message || 'Revision restored.', 'success');
      if (publishImmediately) notifyCmsContentUpdated('sustainability');
      void loadData(false);
      if (!publishImmediately) setActiveTab('overview');
    } else {
      notify(res.message || 'Failed to restore revision.', 'error');
    }
  };

  // --- ITEM CRUD & REORDER ---
  const handleReorder = async (type: 'initiatives' | 'socialProjects' | 'metrics', list: { id: number }[], index: number, dir: -1 | 1) => {
    const swapIdx = index + dir;
    if (swapIdx < 0 || swapIdx >= list.length) return;
    const next = [...list];
    const tmp = next[index];
    next[index] = next[swapIdx];
    next[swapIdx] = tmp;
    const orderedIds = next.map((item) => item.id);
    const res = await safeApiFetch<any>('/api/admin/sustainability/reorder', {
      method: 'POST',
      json: { type, orderedIds },
    });
    if (res.ok) {
      notify('Display order updated.', 'success');
      void loadData(true);
    } else {
      notify(res.message || 'Failed to reorder items.', 'error');
    }
  };

  const handleSaveInitiative = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingInit?.title?.trim()) return;
    setBusyAction('save-init');
    const res = await safeApiFetch<any>('/api/admin/sustainability/initiatives', {
      method: 'POST',
      json: editingInit,
    });
    setBusyAction(null);
    if (res.ok) {
      setInitModalOpen(false);
      setEditingInit(null);
      notify('Initiative saved.', 'success');
      void loadData(true);
    } else {
      notify(res.message || 'Failed to save initiative.', 'error');
    }
  };

  const handleDeleteInitiative = async (id: number) => {
    setConfirmKey(null);
    const res = await safeApiFetch<any>(`/api/admin/sustainability/initiatives/${id}`, { method: 'DELETE' });
    if (res.ok) {
      notify('Initiative removed.', 'info');
      void loadData(true);
    } else {
      notify(res.message || 'Failed to delete initiative.', 'error');
    }
  };

  const handleSaveSocialProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSocial?.title?.trim()) return;
    setBusyAction('save-social');
    const res = await safeApiFetch<any>('/api/admin/sustainability/social-projects', {
      method: 'POST',
      json: editingSocial,
    });
    setBusyAction(null);
    if (res.ok) {
      setSocialModalOpen(false);
      setEditingSocial(null);
      notify('Social impact project saved.', 'success');
      void loadData(true);
    } else {
      notify(res.message || 'Failed to save project.', 'error');
    }
  };

  const handleDeleteSocialProject = async (id: number) => {
    setConfirmKey(null);
    const res = await safeApiFetch<any>(`/api/admin/sustainability/social-projects/${id}`, { method: 'DELETE' });
    if (res.ok) {
      notify('Social project removed.', 'info');
      void loadData(true);
    } else {
      notify(res.message || 'Failed to delete project.', 'error');
    }
  };

  const handleSaveMetric = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMetric?.label?.trim() || !editingMetric?.value?.trim()) return;
    setBusyAction('save-metric');
    const res = await safeApiFetch<any>('/api/admin/sustainability/metrics', {
      method: 'POST',
      json: editingMetric,
    });
    setBusyAction(null);
    if (res.ok) {
      setMetricModalOpen(false);
      setEditingMetric(null);
      notify('Impact metric saved.', 'success');
      void loadData(true);
    } else {
      notify(res.message || 'Failed to save metric.', 'error');
    }
  };

  const handleDeleteMetric = async (id: number) => {
    setConfirmKey(null);
    const res = await safeApiFetch<any>(`/api/admin/sustainability/metrics/${id}`, { method: 'DELETE' });
    if (res.ok) {
      notify('Impact metric removed.', 'info');
      void loadData(true);
    } else {
      notify(res.message || 'Failed to delete metric.', 'error');
    }
  };

  // --- POLICY DOCUMENTS (stored inside content.documents; saved to draft so live isn't overwritten without publish) ---
  const handleSaveDocument = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingDoc.title.trim()) return;
    const cleanDoc: EsgDocument = {
      title: editingDoc.title.trim(),
      fileUrl: editingDoc.fileUrl.trim() || '#',
      docType: (editingDoc.docType || 'PDF').trim().toUpperCase(),
      version: editingDoc.version?.trim() || undefined,
    };
    const nextDocs = [...(content.documents || [])];
    if (editingDocIndex !== null && editingDocIndex >= 0 && editingDocIndex < nextDocs.length) {
      nextDocs[editingDocIndex] = cleanDoc;
    } else {
      nextDocs.push(cleanDoc);
    }
    const nextContent = { ...content, documents: nextDocs };
    setContent(nextContent);
    setDocModalOpen(false);
    setEditingDocIndex(null);
    await handleSaveDraft(nextContent, `Updated policy document: ${cleanDoc.title}`);
  };

  const handleDeleteDocument = async (index: number) => {
    setConfirmKey(null);
    const removed = content.documents[index];
    const nextDocs = content.documents.filter((_, i) => i !== index);
    const nextContent = { ...content, documents: nextDocs };
    setContent(nextContent);
    await handleSaveDraft(nextContent, `Removed policy document: ${removed?.title || index}`);
  };

  const handleMoveDocument = async (index: number, dir: -1 | 1) => {
    const swap = index + dir;
    if (swap < 0 || swap >= content.documents.length) return;
    const nextDocs = [...content.documents];
    const tmp = nextDocs[index];
    nextDocs[index] = nextDocs[swap];
    nextDocs[swap] = tmp;
    const nextContent = { ...content, documents: nextDocs };
    setContent(nextContent);
    setLocalDirty(true);
  };

  const handleMediaPicked = (media: any) => {
    const url = media?.fileUrl || media?.url || '';
    if (!url || !mediaPickerTarget) return;
    if (mediaPickerTarget.kind === 'heroImage') {
      updateContentField('heroImage', url);
    } else if (mediaPickerTarget.kind === 'ogImage') {
      updateContentField('seoConfig', { ...content.seoConfig, ogImage: url });
    } else if (mediaPickerTarget.kind === 'initiative') {
      setEditingInit((prev) => (prev ? { ...prev, image: url } : prev));
    } else if (mediaPickerTarget.kind === 'social') {
      setEditingSocial((prev) => (prev ? { ...prev, image: url } : prev));
    } else if (mediaPickerTarget.kind === 'document') {
      const ext = (media?.filename || url).split('.').pop()?.toUpperCase() || 'PDF';
      setEditingDoc((prev) => ({
        ...prev,
        fileUrl: url,
        title: prev.title || media?.title || media?.filename || '',
        docType: ['PDF', 'DOCX', 'DOC', 'XLSX'].includes(ext) ? ext : prev.docType || 'PDF',
      }));
    }
    setMediaPickerTarget(null);
    notify('Selected asset from Media Library.', 'success');
  };

  const exportPayload = {
    content: {
      ...content,
      documents: content.documents || [],
    },
    initiatives: initiatives.map((i) => ({ ...i, impactSummary: i.impactSummary || '', image: i.image || '' })),
    socialProjects: socialProjects.map((p) => ({
      ...p,
      dateCompleted: p.dateCompleted || '',
      impactMetricsText: p.impactMetricsText || '',
      image: p.image || '',
    })),
    metrics,
  };

  const hasPendingChanges = localDirty || hasServerDraft;

  return (
    <div className="p-6 bg-slate-900 text-slate-100 rounded-2xl border border-slate-800">
      {/* Hidden shared file input for direct Cloudinary/Supabase uploads */}
      <input
        ref={hiddenFileInputRef}
        type="file"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f && pendingUploadHandlerRef.current) {
            pendingUploadHandlerRef.current(f);
          }
        }}
      />

      {/* MODULE HEADER */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 mb-6 pb-6 border-b border-slate-800">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-emerald-400 uppercase tracking-widest mb-1.5">
            <Leaf className="w-4 h-4" />
            <span>MADECC CMS • ESG Management</span>
            <span
              className={`px-2 py-0.5 rounded border text-[10px] ${
                liveStatus === 'PUBLISHED'
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                  : 'bg-orange-500/10 border-orange-500/30 text-orange-300'
              }`}
            >
              LIVE: {liveStatus} • v{liveVersion}
            </span>
            {hasPendingChanges && (
              <span className="px-2 py-0.5 rounded border text-[10px] bg-amber-500/15 border-amber-500/40 text-amber-300">
                {localDirty ? 'UNSAVED EDITS' : 'UNPUBLISHED DRAFT'}
              </span>
            )}
            {scheduledPublishAt && (
              <span className="px-2 py-0.5 rounded border text-[10px] bg-sky-500/15 border-sky-500/40 text-sky-300 inline-flex items-center gap-1">
                <Clock className="w-3 h-3" />
                SCHEDULED {new Date(scheduledPublishAt).toLocaleString()}
              </span>
            )}
          </div>
          <h2 className="text-2xl font-bold text-white">Sustainability & Social Impact CMS</h2>
          {publishedAt && (
            <p className="text-[11px] text-slate-400 mt-1">
              Last published {new Date(publishedAt).toLocaleString()}
              {publishedBy ? ` by ${publishedBy}` : ''} • Draft saves never overwrite live public content.
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setPreviewOpen(true)}
            className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
          >
            <Eye className="w-3.5 h-3.5 text-sky-400" />
            <span>Preview Draft</span>
          </button>

          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => void handleSaveDraft()}
            className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-amber-300 border border-amber-500/40 text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{busyAction === 'draft' ? 'Saving...' : 'Save Draft'}</span>
          </button>

          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => void handlePublishNow()}
            className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-lg shadow-emerald-500/20 disabled:opacity-50"
          >
            <Send className="w-3.5 h-3.5" />
            <span>{busyAction === 'publish' ? 'Publishing...' : 'Publish Live'}</span>
          </button>

          <button
            type="button"
            onClick={() => exportSustainabilityPDF(exportPayload)}
            className="px-3 py-2 rounded-xl bg-slate-950 hover:bg-slate-800 text-slate-300 border border-slate-800 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
            title="Export PDF Report"
          >
            <Download className="w-3.5 h-3.5 text-amber-400" />
            <span>PDF</span>
          </button>

          <button
            type="button"
            onClick={() => exportSustainabilityDOCX(exportPayload)}
            className="px-3 py-2 rounded-xl bg-slate-950 hover:bg-slate-800 text-slate-300 border border-slate-800 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
            title="Export Executive Brief (.DOCX)"
          >
            <FileText className="w-3.5 h-3.5 text-amber-400" />
            <span>DOCX</span>
          </button>

          <button
            type="button"
            onClick={() => void loadData(false)}
            className="p-2 rounded-xl bg-slate-950 hover:bg-slate-800 text-slate-400 hover:text-white border border-slate-800 cursor-pointer"
            title="Reload from database"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* STATUS NOTICE */}
      {msg && (
        <div
          className={`mb-5 p-3.5 rounded-xl text-xs flex items-center justify-between gap-3 border ${
            msg.type === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
              : msg.type === 'info'
                ? 'bg-sky-500/10 border-sky-500/30 text-sky-300'
                : 'bg-red-500/10 border-red-500/30 text-red-300'
          }`}
        >
          <span>{msg.text}</span>
          <button type="button" onClick={() => setMsg(null)} className="opacity-70 hover:opacity-100 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {uploadingField && (
        <div className="mb-5 p-3 rounded-xl bg-slate-950 border border-amber-500/30">
          <div className="flex justify-between text-[11px] font-mono text-amber-300 mb-1.5">
            <span>Uploading to cloud storage...</span>
            <span>{uploadPercent}%</span>
          </div>
          <progress
            value={uploadPercent}
            max={100}
            className="w-full h-1.5 rounded overflow-hidden accent-amber-400 bg-slate-800"
          />
        </div>
      )}

      {/* TABS BAR */}
      <div className="flex items-center gap-2 border-b border-slate-800 pb-4 mb-6 overflow-x-auto">
        {(
          [
            { id: 'overview', label: 'Overview & Policies' },
            { id: 'initiatives', label: `Initiatives (${initiatives.length})` },
            { id: 'social', label: `Social Projects (${socialProjects.length})` },
            { id: 'metrics', label: `Metrics (${metrics.length})` },
            { id: 'documents', label: `Documents (${content.documents?.length || 0})` },
            { id: 'publish', label: 'Publishing & SEO' },
            { id: 'revisions', label: `History (${revisions.length})` },
            { id: 'audit', label: `Audit Logs (${auditLogs.length})` },
          ] as { id: AdminTab; label: string }[]
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => {
              setActiveTab(t.id);
              setConfirmKey(null);
            }}
            className={`px-3.5 py-2 rounded-xl text-xs font-mono whitespace-nowrap transition-all cursor-pointer ${
              activeTab === t.id
                ? 'bg-amber-500 text-slate-950 font-bold'
                : 'bg-slate-950 text-slate-400 border border-slate-800 hover:text-white'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* TAB 1: OVERVIEW & POLICIES */}
      {activeTab === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-mono text-slate-300 mb-1">Hero Eyebrow Label</label>
              <input
                type="text"
                value={content.eyebrow}
                onChange={(e) => updateContentField('eyebrow', e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-white text-xs focus:border-amber-500 focus:outline-none"
                placeholder="ESG & Environmental Responsibility"
              />
            </div>

            <div>
              <label className="block text-xs font-mono text-slate-300 mb-1">Page Hero Title *</label>
              <input
                type="text"
                required
                value={content.title}
                onChange={(e) => updateContentField('title', e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-white text-xs focus:border-amber-500 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-mono text-slate-300 mb-1">Hero Subtitle</label>
            <textarea
              rows={2}
              value={content.heroSubtitle}
              onChange={(e) => updateContentField('heroSubtitle', e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-white text-xs focus:border-amber-500 focus:outline-none"
            />
          </div>

          {/* Hero Background Image */}
          <div className="p-4 rounded-xl bg-slate-950 border border-slate-800">
            <label className="block text-xs font-mono text-slate-300 mb-2">Hero Banner Image (Optional)</label>
            <div className="flex flex-col sm:flex-row gap-3 items-start sm:items-center">
              <input
                type="text"
                value={content.heroImage || ''}
                onChange={(e) => updateContentField('heroImage', e.target.value || null)}
                placeholder="https://res.cloudinary.com/... or /images/..."
                className="flex-1 w-full px-3.5 py-2 rounded-xl bg-slate-900 border border-slate-800 text-white text-xs focus:border-amber-500 focus:outline-none"
              />
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    triggerFileUpload('hero', SAFE_ADMIN_IMAGE_ACCEPT, 'image', 'Hero', (url) => updateContentField('heroImage', url))
                  }
                  className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs flex items-center gap-1.5 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5 text-amber-400" />
                  <span>Upload</span>
                </button>
                <button
                  type="button"
                  onClick={() => setMediaPickerTarget({ kind: 'heroImage' })}
                  className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs flex items-center gap-1.5 cursor-pointer"
                >
                  <FolderOpen className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Library</span>
                </button>
                {content.heroImage && (
                  <button
                    type="button"
                    onClick={() => updateContentField('heroImage', null)}
                    className="p-2 rounded-xl bg-slate-800 hover:bg-red-500/20 text-slate-400 hover:text-red-300 cursor-pointer"
                    title="Clear image"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
            {content.heroImage && (
              <img
                src={content.heroImage}
                alt="Hero preview"
                className="mt-3 h-28 w-full max-w-md object-cover rounded-lg border border-slate-800"
              />
            )}
          </div>

          <div>
            <label className="block text-xs font-mono text-slate-300 mb-1">1. Executive Vision & Commitment Statement</label>
            <textarea
              rows={5}
              value={content.introduction}
              onChange={(e) => updateContentField('introduction', e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-white text-xs focus:border-amber-500 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-mono text-emerald-300 mb-1">Environmental Policy Statement</label>
              <textarea
                rows={5}
                value={content.environmentalPolicy}
                onChange={(e) => updateContentField('environmentalPolicy', e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-white text-xs focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-mono text-amber-300 mb-1">QHSE & Worksite Safety Policy</label>
              <textarea
                rows={5}
                value={content.safetyPolicy}
                onChange={(e) => updateContentField('safetyPolicy', e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-white text-xs focus:border-amber-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-mono text-sky-300 mb-1">Local Economic Commitment</label>
              <textarea
                rows={5}
                value={content.localEconomicCommitment}
                onChange={(e) => updateContentField('localEconomicCommitment', e.target.value)}
                placeholder="Over 85% of our site workforce and suppliers are sourced locally..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-white text-xs focus:border-sky-500 focus:outline-none"
              />
            </div>
          </div>

          {/* CTA Banner Configuration */}
          <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-4">
            <h3 className="text-xs font-mono uppercase tracking-wider text-amber-400">Call-To-Action Banner</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-[11px] font-mono text-slate-400 mb-1">CTA Headline</label>
                <input
                  type="text"
                  value={content.ctaTitle}
                  onChange={(e) => updateContentField('ctaTitle', e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-800 text-white text-xs"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-mono text-slate-400 mb-1">Button Label</label>
                  <input
                    type="text"
                    value={content.ctaButtonLabel}
                    onChange={(e) => updateContentField('ctaButtonLabel', e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-800 text-white text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-mono text-slate-400 mb-1">Target Page</label>
                  <select
                    value={content.ctaButtonTarget}
                    onChange={(e) => updateContentField('ctaButtonTarget', e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-800 text-white text-xs"
                  >
                    {CTA_TARGETS.map((t) => (
                      <option key={t.value} value={t.value}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
            <div>
              <label className="block text-[11px] font-mono text-slate-400 mb-1">CTA Supporting Text</label>
              <input
                type="text"
                value={content.ctaSubtitle}
                onChange={(e) => updateContentField('ctaSubtitle', e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-800 text-white text-xs"
              />
            </div>
          </div>

          {/* Section Visibility Toggles */}
          <div className="p-4 rounded-xl bg-slate-950 border border-slate-800">
            <h3 className="text-xs font-mono uppercase tracking-wider text-slate-300 mb-3">Public Section Visibility</h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {(
                [
                  { key: 'hero', label: 'Hero Banner' },
                  { key: 'metrics', label: 'Impact KPIs' },
                  { key: 'vision', label: 'Executive Vision' },
                  { key: 'policies', label: '3 Policy Cards' },
                  { key: 'documents', label: 'Compliance Docs' },
                  { key: 'initiatives', label: 'Green Initiatives' },
                  { key: 'socialProjects', label: 'Social Projects' },
                  { key: 'cta', label: 'CTA Banner' },
                ] as { key: keyof EsgSectionVisibility; label: string }[]
              ).map((sec) => {
                const enabled = content.sectionVisibility?.[sec.key] !== false;
                return (
                  <button
                    key={sec.key}
                    type="button"
                    onClick={() =>
                      updateContentField('sectionVisibility', {
                        ...content.sectionVisibility,
                        [sec.key]: !enabled,
                      })
                    }
                    className={`px-3 py-2 rounded-xl border text-xs flex items-center justify-between cursor-pointer transition-colors ${
                      enabled
                        ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                        : 'bg-slate-900 border-slate-800 text-slate-500'
                    }`}
                  >
                    <span>{sec.label}</span>
                    {enabled ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap justify-end gap-3 pt-2">
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleSaveDraft()}
              className="px-5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-amber-300 border border-amber-500/40 font-semibold text-xs flex items-center gap-2 cursor-pointer"
            >
              <Save className="w-4 h-4" />
              <span>{busyAction === 'draft' ? 'Saving Draft...' : 'Save as Draft (Keep Live Unchanged)'}</span>
            </button>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handlePublishNow()}
              className="px-6 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs flex items-center gap-2 cursor-pointer shadow-lg"
            >
              <Send className="w-4 h-4" />
              <span>{busyAction === 'publish' ? 'Publishing...' : 'Save & Publish Live'}</span>
            </button>
          </div>
        </div>
      )}

      {/* TAB 2: GREEN INITIATIVES */}
      {activeTab === 'initiatives' && (
        <div>
          <div className="flex flex-wrap justify-between items-center gap-3 mb-6">
            <div>
              <h3 className="text-base font-bold text-white">Sustainable Construction Initiatives</h3>
              <p className="text-xs text-slate-400">Only items with status PUBLISHED appear on the public ESG page.</p>
            </div>
            <button
              type="button"
              onClick={() => {
                setEditingInit({
                  title: '',
                  category: 'Sustainable Construction',
                  description: '',
                  impactSummary: '',
                  image: '',
                  status: 'DRAFT',
                  displayOrder: initiatives.length + 1,
                });
                setInitModalOpen(true);
              }}
              className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Add Initiative</span>
            </button>
          </div>

          <div className="space-y-3">
            {initiatives.map((init, idx) => (
              <div
                key={init.id}
                className="p-4 rounded-xl bg-slate-950 border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="flex items-start gap-3.5 min-w-0">
                  {init.image ? (
                    <img src={init.image} alt={init.title} className="w-16 h-12 rounded-lg object-cover border border-slate-800 shrink-0" />
                  ) : (
                    <div className="w-16 h-12 rounded-lg bg-slate-900 border border-slate-800 flex items-center justify-center text-slate-600 shrink-0">
                      <ImageIcon className="w-5 h-5" />
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 mb-1">
                      <span className="text-[10px] font-mono text-slate-500">#{idx + 1}</span>
                      <span className="text-sm font-bold text-white truncate">{init.title}</span>
                      <span className="text-[10px] font-mono text-amber-400 bg-amber-500/10 px-2 py-0.5 rounded border border-amber-500/20">
                        {init.category}
                      </span>
                      <span
                        className={`text-[10px] font-mono px-2 py-0.5 rounded border ${
                          STATUS_BADGE[init.status] || STATUS_BADGE.DRAFT
                        }`}
                      >
                        {init.status}
                      </span>
                    </div>
                    <p className="text-xs text-slate-400 line-clamp-1">{init.description}</p>
                    {init.impactSummary && <p className="text-[11px] text-emerald-400 mt-1">{init.impactSummary}</p>}
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => void handleReorder('initiatives', initiatives, idx, -1)}
                    className="p-1.5 text-slate-400 hover:text-white disabled:opacity-25 cursor-pointer"
                    title="Move up"
                  >
                    <ArrowUp className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === initiatives.length - 1}
                    onClick={() => void handleReorder('initiatives', initiatives, idx, 1)}
                    className="p-1.5 text-slate-400 hover:text-white disabled:opacity-25 cursor-pointer"
                    title="Move down"
                  >
                    <ArrowDown className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingInit(init);
                      setInitModalOpen(true);
                    }}
                    className="p-1.5 text-slate-400 hover:text-white cursor-pointer"
                    title="Edit"
                  >
                    <Edit className="w-4 h-4" />
                  </button>
                  {confirmKey === `init-${init.id}` ? (
                    <div className="flex items-center gap-1 ml-1">
                      <button
                        type="button"
                        onClick={() => void handleDeleteInitiative(init.id)}
                        className="px-2 py-1 rounded bg-red-600 text-white text-[10px] font-bold cursor-pointer"
                      >
                        Confirm
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmKey(null)}
                        className="px-2 py-1 rounded bg-slate-800 text-slate-300 text-[10px] cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmKey(`init-${init.id}`)}
                      className="p-1.5 text-slate-400 hover:text-red-400 cursor-pointer"
                      title="Delete"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 3: SOCIAL PROJECTS */}
      {activeTab === 'social' && (
        <div>
          <div className="flex flex-wrap justify-between items-center gap-3 mb-6">
            <div>
              <h3 className="text-base font-bold text-white">Social Impact & Community Projects</h3>
              <p className="text-xs text-slate-400">Manage community training, local employment, and CSR works.</p>
            </div>
            <button
              type="button"
              onClick={() => {
                setEditingSocial({
                  title: '',
                  category: 'Community Participation',
                  location: 'Douala, Cameroon',
                  dateCompleted: '',
                  description: '',
                  impactMetricsText: '',
                  image: '',
                  status: 'DRAFT',
                  displayOrder: socialProjects.length + 1,
                });
                setSocialModalOpen(true);
              }}
              className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Add Social Project</span>
            </button>
          </div>

          <div className="space-y-3">
            {socialProjects.map((proj, idx) => (
              <div
                key={proj.id}
                className="p-4 rounded-xl bg-slate-950 border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="flex items-start gap-3.5 min-w-0">
                  {proj.image ? (
                    <img src={proj.image} alt={proj.title} className="w-16 h-12 rounded-lg object-cover border border-slate-800 shrink-0" />
                  ) : (
                    <div className="w-16 h-12 rounded-lg bg-slate-900 border border-slate-800 flex items-center justify-center text-slate-600 shrink-0">
                      <ImageIcon className="w-5 h-5" />
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 mb-1">
                      <span className="text-[10px] font-mono text-slate-500">#{idx + 1}</span>
                      <span className="text-sm font-bold text-white truncate">{proj.title}</span>
                      <span className="text-[10px] font-mono text-amber-400 bg-amber-500/10 px-2 py-0.5 rounded">
                        {proj.location}
                      </span>
                      {proj.dateCompleted && (
                        <span className="text-[10px] font-mono text-slate-400">{proj.dateCompleted}</span>
                      )}
                      <span
                        className={`text-[10px] font-mono px-2 py-0.5 rounded border ${
                          STATUS_BADGE[proj.status] || STATUS_BADGE.DRAFT
                        }`}
                      >
                        {proj.status}
                      </span>
                    </div>
                    <p className="text-xs text-slate-400 line-clamp-1">{proj.description}</p>
                    {proj.impactMetricsText && <p className="text-[11px] text-emerald-400 mt-1">{proj.impactMetricsText}</p>}
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => void handleReorder('socialProjects', socialProjects, idx, -1)}
                    className="p-1.5 text-slate-400 hover:text-white disabled:opacity-25 cursor-pointer"
                  >
                    <ArrowUp className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === socialProjects.length - 1}
                    onClick={() => void handleReorder('socialProjects', socialProjects, idx, 1)}
                    className="p-1.5 text-slate-400 hover:text-white disabled:opacity-25 cursor-pointer"
                  >
                    <ArrowDown className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingSocial(proj);
                      setSocialModalOpen(true);
                    }}
                    className="p-1.5 text-slate-400 hover:text-white cursor-pointer"
                  >
                    <Edit className="w-4 h-4" />
                  </button>
                  {confirmKey === `social-${proj.id}` ? (
                    <div className="flex items-center gap-1 ml-1">
                      <button
                        type="button"
                        onClick={() => void handleDeleteSocialProject(proj.id)}
                        className="px-2 py-1 rounded bg-red-600 text-white text-[10px] font-bold cursor-pointer"
                      >
                        Confirm
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmKey(null)}
                        className="px-2 py-1 rounded bg-slate-800 text-slate-300 text-[10px] cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmKey(`social-${proj.id}`)}
                      className="p-1.5 text-slate-400 hover:text-red-400 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 4: METRICS */}
      {activeTab === 'metrics' && (
        <div>
          <div className="flex flex-wrap justify-between items-center gap-3 mb-6">
            <div>
              <h3 className="text-base font-bold text-white">Verified Impact Metrics / KPIs</h3>
              <p className="text-xs text-slate-400">Displayed prominently in the Sustainability KPI bar.</p>
            </div>
            <button
              type="button"
              onClick={() => {
                setEditingMetric({
                  label: '',
                  value: '',
                  category: 'Social Impact',
                  icon: 'Users',
                  status: 'PUBLISHED',
                  displayOrder: metrics.length + 1,
                });
                setMetricModalOpen(true);
              }}
              className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Add Metric</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {metrics.map((m, idx) => (
              <div key={m.id} className="p-4 rounded-xl bg-slate-950 border border-slate-800 flex items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 mb-1">
                    <span className="text-[10px] font-mono text-slate-500">#{idx + 1}</span>
                    <span
                      className={`text-[10px] font-mono px-1.5 py-0.5 rounded border ${
                        STATUS_BADGE[m.status] || STATUS_BADGE.DRAFT
                      }`}
                    >
                      {m.status}
                    </span>
                  </div>
                  <span className="text-2xl font-extrabold text-amber-400 block">{m.value}</span>
                  <span className="text-xs font-medium text-white block mt-0.5">{m.label}</span>
                  <span className="text-[10px] font-mono text-emerald-400/80 block mt-1">
                    {m.category} • {m.icon || 'Users'}
                  </span>
                </div>

                <div className="flex flex-col items-end gap-1">
                  <div className="flex items-center gap-0.5">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => void handleReorder('metrics', metrics, idx, -1)}
                      className="p-1 text-slate-400 hover:text-white disabled:opacity-25 cursor-pointer"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === metrics.length - 1}
                      onClick={() => void handleReorder('metrics', metrics, idx, 1)}
                      className="p-1 text-slate-400 hover:text-white disabled:opacity-25 cursor-pointer"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingMetric(m);
                      setMetricModalOpen(true);
                    }}
                    className="p-1 text-slate-400 hover:text-white cursor-pointer"
                  >
                    <Edit className="w-3.5 h-3.5" />
                  </button>
                  {confirmKey === `metric-${m.id}` ? (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => void handleDeleteMetric(m.id)}
                        className="px-1.5 py-0.5 rounded bg-red-600 text-white text-[10px] font-bold cursor-pointer"
                      >
                        Yes
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmKey(null)}
                        className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 text-[10px] cursor-pointer"
                      >
                        No
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmKey(`metric-${m.id}`)}
                      className="p-1 text-slate-400 hover:text-red-400 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 5: POLICY & COMPLIANCE DOCUMENTS */}
      {activeTab === 'documents' && (
        <div>
          <div className="flex flex-wrap justify-between items-center gap-3 mb-6">
            <div>
              <h3 className="text-base font-bold text-white">Policy & Compliance Documents</h3>
              <p className="text-xs text-slate-400">
                Upload PDF/DOCX policies via Cloudinary or Supabase Storage. Document changes save to draft until you click Publish Live.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setEditingDoc({ title: '', fileUrl: '', docType: 'PDF', version: '2026' });
                setEditingDocIndex(null);
                setDocModalOpen(true);
              }}
              className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Add Policy Document</span>
            </button>
          </div>

          {(!content.documents || content.documents.length === 0) ? (
            <div className="p-8 rounded-xl bg-slate-950 border border-dashed border-slate-800 text-center">
              <FileText className="w-8 h-8 text-slate-600 mx-auto mb-2" />
              <p className="text-xs text-slate-400">No uploaded policy documents yet. Add an official ESG charter, QHSE manual, or ISO certificate.</p>
            </div>
          ) : (
            <div className="space-y-3">
              {content.documents.map((doc, idx) => (
                <div key={idx} className="p-4 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-lg bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-400 shrink-0">
                      <FileText className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-white truncate">{doc.title}</span>
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-amber-300">
                          {doc.docType || 'PDF'}
                        </span>
                        {doc.version && (
                          <span className="text-[10px] font-mono text-slate-400">{doc.version}</span>
                        )}
                      </div>
                      <p className="text-[11px] font-mono text-slate-500 truncate mt-0.5">
                        {doc.fileUrl && doc.fileUrl !== '#' ? doc.fileUrl : 'Uses auto-generated PDF export fallback'}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {doc.fileUrl && doc.fileUrl !== '#' && (
                      <a
                        href={doc.fileUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="p-1.5 text-slate-400 hover:text-amber-300"
                        title="Open document"
                      >
                        <ExternalLink className="w-4 h-4" />
                      </a>
                    )}
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => void handleMoveDocument(idx, -1)}
                      className="p-1.5 text-slate-400 hover:text-white disabled:opacity-25 cursor-pointer"
                    >
                      <ArrowUp className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === content.documents.length - 1}
                      onClick={() => void handleMoveDocument(idx, 1)}
                      className="p-1.5 text-slate-400 hover:text-white disabled:opacity-25 cursor-pointer"
                    >
                      <ArrowDown className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingDoc({ ...doc });
                        setEditingDocIndex(idx);
                        setDocModalOpen(true);
                      }}
                      className="p-1.5 text-slate-400 hover:text-white cursor-pointer"
                    >
                      <Edit className="w-4 h-4" />
                    </button>
                    {confirmKey === `doc-${idx}` ? (
                      <div className="flex items-center gap-1 ml-1">
                        <button
                          type="button"
                          onClick={() => void handleDeleteDocument(idx)}
                          className="px-2 py-1 rounded bg-red-600 text-white text-[10px] font-bold cursor-pointer"
                        >
                          Confirm
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmKey(null)}
                          className="px-2 py-1 rounded bg-slate-800 text-slate-300 text-[10px] cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmKey(`doc-${idx}`)}
                        className="p-1.5 text-slate-400 hover:text-red-400 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 6: PUBLISHING, SCHEDULE & SEO */}
      {activeTab === 'publish' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Publishing Workflow Card */}
          <div className="p-5 rounded-2xl bg-slate-950 border border-slate-800 space-y-5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Send className="w-4 h-4 text-emerald-400" />
                <span>Publishing & Scheduling</span>
              </h3>
              <span className="text-[11px] font-mono text-slate-400">Live v{liveVersion}</span>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-900 border border-slate-800 text-xs space-y-1">
              <div className="flex justify-between">
                <span className="text-slate-400">Live Status:</span>
                <span className={liveStatus === 'PUBLISHED' ? 'text-emerald-400 font-bold' : 'text-orange-400 font-bold'}>
                  {liveStatus}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Draft State:</span>
                <span className={hasPendingChanges ? 'text-amber-300 font-semibold' : 'text-slate-300'}>
                  {localDirty ? 'Unsaved edits in browser' : hasServerDraft ? 'Saved draft awaiting publish' : 'Synced with live'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Published Title:</span>
                <span className="text-slate-200 truncate max-w-[220px]">{publishedContent.title}</span>
              </div>
            </div>

            <div>
              <label className="block text-xs font-mono text-slate-300 mb-1">Revision Change Summary</label>
              <input
                type="text"
                value={changeSummary}
                onChange={(e) => setChangeSummary(e.target.value)}
                placeholder="e.g. Updated 2026 QHSE charter & added solar metrics"
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-900 border border-slate-800 text-white text-xs"
              />
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => void handleSaveDraft()}
                className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-amber-300 border border-amber-500/40 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                <span>Save Draft</span>
              </button>
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => void handlePublishNow()}
                className="px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Publish Now (v{liveVersion + 1})</span>
              </button>
              {hasServerDraft && (
                confirmKey === 'discard-draft' ? (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => void handleDiscardDraft()}
                      className="px-3 py-2 rounded-xl bg-red-600 text-white text-xs font-bold cursor-pointer"
                    >
                      Confirm Discard
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmKey(null)}
                      className="px-3 py-2 rounded-xl bg-slate-800 text-slate-300 text-xs cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmKey('discard-draft')}
                    className="px-3.5 py-2.5 rounded-xl bg-slate-900 hover:bg-red-500/10 text-red-300 border border-red-500/30 text-xs cursor-pointer"
                  >
                    Discard Draft
                  </button>
                )
              )}
            </div>

            {/* Scheduled Publish */}
            <div className="pt-4 border-t border-slate-800 space-y-3">
              <label className="block text-xs font-mono text-sky-300 flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5" />
                <span>Schedule Future Publication</span>
              </label>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="datetime-local"
                  value={scheduleInput}
                  onChange={(e) => setScheduleInput(e.target.value)}
                  className="flex-1 px-3 py-2 rounded-xl bg-slate-900 border border-slate-800 text-white text-xs"
                />
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => void handleSchedulePublish()}
                  className="px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-xs cursor-pointer"
                >
                  Schedule
                </button>
                {scheduledPublishAt && (
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => void handleCancelSchedule()}
                    className="px-3 py-2 rounded-xl bg-slate-800 text-slate-300 text-xs cursor-pointer"
                  >
                    Cancel
                  </button>
                )}
              </div>
              <p className="text-[11px] text-slate-500">
                Scheduled drafts stay private and automatically go live once the target timestamp is reached.
              </p>
            </div>

            {/* Unpublish Page */}
            {liveStatus === 'PUBLISHED' && (
              <div className="pt-4 border-t border-slate-800 flex items-center justify-between gap-3">
                <div className="text-xs text-slate-400 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-orange-400 shrink-0" />
                  <span>Temporarily hide ESG page without deleting records</span>
                </div>
                {confirmKey === 'unpublish' ? (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => void handleUnpublish()}
                      className="px-3 py-1.5 rounded-lg bg-orange-500 text-slate-950 font-bold text-xs cursor-pointer"
                    >
                      Confirm
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmKey(null)}
                      className="px-2.5 py-1.5 rounded-lg bg-slate-800 text-slate-300 text-xs cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmKey('unpublish')}
                    className="px-3 py-1.5 rounded-lg bg-orange-500/10 hover:bg-orange-500/20 text-orange-300 border border-orange-500/30 text-xs font-medium cursor-pointer shrink-0"
                  >
                    Unpublish
                  </button>
                )}
              </div>
            )}
          </div>

          {/* SEO Controls Card */}
          <div className="p-5 rounded-2xl bg-slate-950 border border-slate-800 space-y-4">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <Globe className="w-4 h-4 text-amber-400" />
              <span>ESG Page SEO & OpenGraph Controls</span>
            </h3>
            <p className="text-[11px] text-slate-400">
              Synced automatically with the Sustainability page metadata when published.
            </p>

            <div>
              <div className="flex justify-between text-xs font-mono text-slate-300 mb-1">
                <span>Meta Title</span>
                <span className={content.seoConfig.metaTitle.length > 65 ? 'text-amber-400' : 'text-slate-500'}>
                  {content.seoConfig.metaTitle.length}/65
                </span>
              </div>
              <input
                type="text"
                value={content.seoConfig.metaTitle}
                onChange={(e) => updateContentField('seoConfig', { ...content.seoConfig, metaTitle: e.target.value })}
                className="w-full px-3.5 py-2 rounded-xl bg-slate-900 border border-slate-800 text-white text-xs"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs font-mono text-slate-300 mb-1">
                <span>Meta Description</span>
                <span className={content.seoConfig.metaDescription.length > 160 ? 'text-amber-400' : 'text-slate-500'}>
                  {content.seoConfig.metaDescription.length}/160
                </span>
              </div>
              <textarea
                rows={3}
                value={content.seoConfig.metaDescription}
                onChange={(e) =>
                  updateContentField('seoConfig', { ...content.seoConfig, metaDescription: e.target.value })
                }
                className="w-full px-3.5 py-2 rounded-xl bg-slate-900 border border-slate-800 text-white text-xs"
              />
            </div>

            <div>
              <label className="block text-xs font-mono text-slate-300 mb-1">Keywords (comma-separated)</label>
              <input
                type="text"
                value={content.seoConfig.keywords}
                onChange={(e) => updateContentField('seoConfig', { ...content.seoConfig, keywords: e.target.value })}
                className="w-full px-3.5 py-2 rounded-xl bg-slate-900 border border-slate-800 text-white text-xs"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-mono text-slate-300 mb-1">Canonical Path / URL</label>
                <input
                  type="text"
                  value={content.seoConfig.canonicalUrl}
                  onChange={(e) =>
                    updateContentField('seoConfig', { ...content.seoConfig, canonicalUrl: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-800 text-white text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-mono text-slate-300 mb-1">Robots Directive</label>
                <select
                  value={content.seoConfig.robots}
                  onChange={(e) => updateContentField('seoConfig', { ...content.seoConfig, robots: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-800 text-white text-xs"
                >
                  <option value="index, follow">index, follow</option>
                  <option value="noindex, follow">noindex, follow</option>
                  <option value="index, nofollow">index, nofollow</option>
                  <option value="noindex, nofollow">noindex, nofollow</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-mono text-slate-300 mb-1">OpenGraph Social Image</label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={content.seoConfig.ogImage}
                  onChange={(e) => updateContentField('seoConfig', { ...content.seoConfig, ogImage: e.target.value })}
                  placeholder="https://... or /images/..."
                  className="flex-1 px-3 py-2 rounded-xl bg-slate-900 border border-slate-800 text-white text-xs"
                />
                <button
                  type="button"
                  onClick={() =>
                    triggerFileUpload('og', SAFE_ADMIN_IMAGE_ACCEPT, 'image', 'Hero', (url) =>
                      updateContentField('seoConfig', { ...content.seoConfig, ogImage: url })
                    )
                  }
                  className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs cursor-pointer"
                >
                  Upload
                </button>
                <button
                  type="button"
                  onClick={() => setMediaPickerTarget({ kind: 'ogImage' })}
                  className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs cursor-pointer"
                >
                  Library
                </button>
              </div>
            </div>

            {/* SERP Snippet Preview */}
            <div className="p-3.5 rounded-xl bg-slate-900 border border-slate-800">
              <div className="flex items-center gap-1.5 text-[10px] font-mono text-slate-500 mb-1.5">
                <Search className="w-3 h-3" />
                <span>SEARCH PREVIEW</span>
              </div>
              <p className="text-sm text-sky-400 font-medium line-clamp-1">
                {content.seoConfig.metaTitle || content.title}
              </p>
              <p className="text-[11px] text-emerald-400 font-mono">
                madeccgroup.com{content.seoConfig.canonicalUrl?.startsWith('/') ? content.seoConfig.canonicalUrl : '/sustainability'}
              </p>
              <p className="text-xs text-slate-400 line-clamp-2 mt-1">
                {content.seoConfig.metaDescription || content.heroSubtitle}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* TAB 7: VERSION HISTORY & ROLLBACK */}
      {activeTab === 'revisions' && (
        <div>
          <div className="mb-5">
            <h3 className="text-base font-bold text-white flex items-center gap-2">
              <History className="w-4 h-4 text-amber-400" />
              <span>Immutable Revision Snapshots & Rollback</span>
            </h3>
            <p className="text-xs text-slate-400 mt-1">
              Every publication saves a full version snapshot in Neon PostgreSQL. Restore into Draft to inspect safely before going live, or roll back directly.
            </p>
          </div>

          {revisions.length === 0 ? (
            <div className="p-8 rounded-xl bg-slate-950 border border-slate-800 text-center text-xs text-slate-400">
              No revisions created yet. When you publish your first edit, the pre-existing baseline content will be preserved automatically as v{liveVersion}.
            </div>
          ) : (
            <div className="space-y-3">
              {revisions.map((rev) => (
                <div
                  key={rev.id}
                  className="p-4 rounded-xl bg-slate-950 border border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-4"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2 mb-1">
                      <span className="text-xs font-mono font-bold px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">
                        v{rev.version}
                      </span>
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-emerald-300">
                        {rev.action}
                      </span>
                      <span className="text-xs text-white font-semibold">
                        {rev.snapshotJson?.title || 'Sustainability & Social Impact'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-400">{rev.changeSummary || 'Published snapshot'}</p>
                    <p className="text-[10px] font-mono text-slate-500 mt-1">
                      {rev.createdBy || 'Admin'} • {new Date(rev.createdAt).toLocaleString()} •{' '}
                      {Array.isArray(rev.snapshotJson?.documents) ? rev.snapshotJson.documents.length : 0} docs
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => void handleRestoreRevision(rev.id, false)}
                      className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs flex items-center gap-1.5 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5 text-amber-400" />
                      <span>Load to Draft</span>
                    </button>
                    {confirmKey === `rev-${rev.id}` ? (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => void handleRestoreRevision(rev.id, true)}
                          className="px-2.5 py-1.5 rounded-lg bg-emerald-500 text-slate-950 text-xs font-bold cursor-pointer"
                        >
                          Confirm Live Rollback
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmKey(null)}
                          className="px-2 py-1.5 rounded-lg bg-slate-800 text-slate-300 text-xs cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() => setConfirmKey(`rev-${rev.id}`)}
                        className="px-3 py-1.5 rounded-lg bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-xs cursor-pointer"
                      >
                        Restore Live
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 8: AUDIT LOGS */}
      {activeTab === 'audit' && (
        <div className="space-y-2">
          {auditLogs.length === 0 ? (
            <p className="text-xs text-slate-500 p-6 text-center">No CMS activity history logged yet.</p>
          ) : (
            auditLogs.map((log, i) => (
              <div
                key={log.id || i}
                className="p-3 rounded-lg bg-slate-950 border border-slate-800 text-xs font-mono grid grid-cols-1 md:grid-cols-4 gap-2 items-center"
              >
                <span className="text-amber-400 font-bold">{log.action}</span>
                <span className="text-slate-200 truncate">{log.recordTitle}</span>
                <span className="text-slate-400 truncate">{log.performedBy}</span>
                <span className="text-slate-500 md:text-right">{new Date(log.timestamp).toLocaleString()}</span>
              </div>
            ))
          )}
        </div>
      )}

      {/* EDIT INITIATIVE MODAL */}
      {initModalOpen && editingInit && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl max-w-lg w-full p-6 my-8">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-bold text-white">{editingInit.id ? 'Edit Initiative' : 'Add Green Initiative'}</h3>
              <button type="button" onClick={() => setInitModalOpen(false)} className="text-slate-400 hover:text-white cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveInitiative} className="space-y-4">
              <div>
                <label className="block text-xs font-mono text-slate-300 mb-1">Title *</label>
                <input
                  type="text"
                  required
                  value={editingInit.title || ''}
                  onChange={(e) => setEditingInit({ ...editingInit, title: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-white text-xs"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-mono text-slate-300 mb-1">Category</label>
                  <select
                    value={editingInit.category || 'Sustainable Construction'}
                    onChange={(e) => setEditingInit({ ...editingInit, category: e.target.value })}
                    className="w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-white text-xs"
                  >
                    {INITIATIVE_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-mono text-slate-300 mb-1">Status</label>
                  <select
                    value={editingInit.status || 'PUBLISHED'}
                    onChange={(e) => setEditingInit({ ...editingInit, status: e.target.value })}
                    className="w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-white text-xs"
                  >
                    <option value="DRAFT">DRAFT (Hidden)</option>
                    <option value="PUBLISHED">PUBLISHED (Live)</option>
                    <option value="UNPUBLISHED">UNPUBLISHED</option>
                    <option value="ARCHIVED">ARCHIVED</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-mono text-slate-300 mb-1">Description</label>
                <textarea
                  rows={3}
                  value={editingInit.description || ''}
                  onChange={(e) => setEditingInit({ ...editingInit, description: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-white text-xs"
                />
              </div>

              <div>
                <label className="block text-xs font-mono text-slate-300 mb-1">Impact Summary / Metric</label>
                <input
                  type="text"
                  value={editingInit.impactSummary || ''}
                  onChange={(e) => setEditingInit({ ...editingInit, impactSummary: e.target.value })}
                  placeholder="e.g. 28% reduction in embodied CO2"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-white text-xs"
                />
              </div>

              <div>
                <label className="block text-xs font-mono text-slate-300 mb-1">Cover Image</label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={editingInit.image || ''}
                    onChange={(e) => setEditingInit({ ...editingInit, image: e.target.value })}
                    placeholder="https://... or /images/..."
                    className="flex-1 px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-white text-xs"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      triggerFileUpload('init-img', SAFE_ADMIN_IMAGE_ACCEPT, 'image', 'Projects', (url) =>
                        setEditingInit((prev) => (prev ? { ...prev, image: url } : prev))
                      )
                    }
                    className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 cursor-pointer"
                  >
                    Upload
                  </button>
                  <button
                    type="button"
                    onClick={() => setMediaPickerTarget({ kind: 'initiative' })}
                    className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 cursor-pointer"
                  >
                    Library
                  </button>
                </div>
                {editingInit.image && (
                  <img src={editingInit.image} alt="Preview" className="mt-2 h-24 w-full object-cover rounded-lg border border-slate-800" />
                )}
              </div>

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setInitModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 text-xs font-medium cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busyAction === 'save-init'}
                  className="px-5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs cursor-pointer"
                >
                  {busyAction === 'save-init' ? 'Saving...' : 'Save Initiative'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* EDIT SOCIAL PROJECT MODAL */}
      {socialModalOpen && editingSocial && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl max-w-lg w-full p-6 my-8">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-bold text-white">
                {editingSocial.id ? 'Edit Social Project' : 'Add Social Impact Project'}
              </h3>
              <button type="button" onClick={() => setSocialModalOpen(false)} className="text-slate-400 hover:text-white cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveSocialProject} className="space-y-4">
              <div>
                <label className="block text-xs font-mono text-slate-300 mb-1">Project Title *</label>
                <input
                  type="text"
                  required
                  value={editingSocial.title || ''}
                  onChange={(e) => setEditingSocial({ ...editingSocial, title: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-white text-xs"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-mono text-slate-300 mb-1">Category</label>
                  <select
                    value={editingSocial.category || 'Community Participation'}
                    onChange={(e) => setEditingSocial({ ...editingSocial, category: e.target.value })}
                    className="w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-white text-xs"
                  >
                    {SOCIAL_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-mono text-slate-300 mb-1">Status</label>
                  <select
                    value={editingSocial.status || 'PUBLISHED'}
                    onChange={(e) => setEditingSocial({ ...editingSocial, status: e.target.value })}
                    className="w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-white text-xs"
                  >
                    <option value="DRAFT">DRAFT (Hidden)</option>
                    <option value="PUBLISHED">PUBLISHED (Live)</option>
                    <option value="UNPUBLISHED">UNPUBLISHED</option>
                    <option value="ARCHIVED">ARCHIVED</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-mono text-slate-300 mb-1">Location</label>
                  <input
                    type="text"
                    value={editingSocial.location || ''}
                    onChange={(e) => setEditingSocial({ ...editingSocial, location: e.target.value })}
                    placeholder="Douala, Littoral Region"
                    className="w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-white text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-mono text-slate-300 mb-1">Date / Period</label>
                  <input
                    type="text"
                    value={editingSocial.dateCompleted || ''}
                    onChange={(e) => setEditingSocial({ ...editingSocial, dateCompleted: e.target.value })}
                    placeholder="Ongoing 2026"
                    className="w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-white text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-mono text-slate-300 mb-1">Description</label>
                <textarea
                  rows={3}
                  value={editingSocial.description || ''}
                  onChange={(e) => setEditingSocial({ ...editingSocial, description: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-white text-xs"
                />
              </div>

              <div>
                <label className="block text-xs font-mono text-slate-300 mb-1">Impact Metrics Summary</label>
                <input
                  type="text"
                  value={editingSocial.impactMetricsText || ''}
                  onChange={(e) => setEditingSocial({ ...editingSocial, impactMetricsText: e.target.value })}
                  placeholder="e.g. 120 Youth Trained | 94% Placement"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-white text-xs"
                />
              </div>

              <div>
                <label className="block text-xs font-mono text-slate-300 mb-1">Project Photo</label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={editingSocial.image || ''}
                    onChange={(e) => setEditingSocial({ ...editingSocial, image: e.target.value })}
                    placeholder="https://... or /images/..."
                    className="flex-1 px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-white text-xs"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      triggerFileUpload('social-img', SAFE_ADMIN_IMAGE_ACCEPT, 'image', 'Projects', (url) =>
                        setEditingSocial((prev) => (prev ? { ...prev, image: url } : prev))
                      )
                    }
                    className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 cursor-pointer"
                  >
                    Upload
                  </button>
                  <button
                    type="button"
                    onClick={() => setMediaPickerTarget({ kind: 'social' })}
                    className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 cursor-pointer"
                  >
                    Library
                  </button>
                </div>
                {editingSocial.image && (
                  <img src={editingSocial.image} alt="Preview" className="mt-2 h-24 w-full object-cover rounded-lg border border-slate-800" />
                )}
              </div>

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setSocialModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 text-xs font-medium cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busyAction === 'save-social'}
                  className="px-5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs cursor-pointer"
                >
                  {busyAction === 'save-social' ? 'Saving...' : 'Save Project'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* EDIT METRIC MODAL */}
      {metricModalOpen && editingMetric && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl max-w-lg w-full p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-bold text-white">{editingMetric.id ? 'Edit Metric' : 'Add Impact Metric'}</h3>
              <button type="button" onClick={() => setMetricModalOpen(false)} className="text-slate-400 hover:text-white cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveMetric} className="space-y-4">
              <div>
                <label className="block text-xs font-mono text-slate-300 mb-1">Label *</label>
                <input
                  type="text"
                  required
                  value={editingMetric.label || ''}
                  onChange={(e) => setEditingMetric({ ...editingMetric, label: e.target.value })}
                  placeholder="e.g. Local Workers Engaged"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-white text-xs"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-mono text-slate-300 mb-1">Achieved Value *</label>
                  <input
                    type="text"
                    required
                    value={editingMetric.value || ''}
                    onChange={(e) => setEditingMetric({ ...editingMetric, value: e.target.value })}
                    placeholder="e.g. 85%+"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-white text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-mono text-slate-300 mb-1">Category</label>
                  <input
                    type="text"
                    value={editingMetric.category || ''}
                    onChange={(e) => setEditingMetric({ ...editingMetric, category: e.target.value })}
                    placeholder="Social Impact"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-white text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-mono text-slate-300 mb-1">Icon</label>
                  <select
                    value={editingMetric.icon || 'Users'}
                    onChange={(e) => setEditingMetric({ ...editingMetric, icon: e.target.value })}
                    className="w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-white text-xs"
                  >
                    {METRIC_ICONS.map((ic) => (
                      <option key={ic} value={ic}>
                        {ic}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-mono text-slate-300 mb-1">Status</label>
                  <select
                    value={editingMetric.status || 'PUBLISHED'}
                    onChange={(e) => setEditingMetric({ ...editingMetric, status: e.target.value })}
                    className="w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-white text-xs"
                  >
                    <option value="DRAFT">DRAFT (Hidden)</option>
                    <option value="PUBLISHED">PUBLISHED (Live)</option>
                    <option value="UNPUBLISHED">UNPUBLISHED</option>
                  </select>
                </div>
              </div>

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setMetricModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 text-xs font-medium cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busyAction === 'save-metric'}
                  className="px-5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs cursor-pointer"
                >
                  {busyAction === 'save-metric' ? 'Saving...' : 'Save Metric'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* EDIT DOCUMENT MODAL */}
      {docModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl max-w-lg w-full p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-bold text-white">
                {editingDocIndex !== null ? 'Edit Policy Document' : 'Add Policy Document'}
              </h3>
              <button type="button" onClick={() => setDocModalOpen(false)} className="text-slate-400 hover:text-white cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveDocument} className="space-y-4">
              <div>
                <label className="block text-xs font-mono text-slate-300 mb-1">Document Title *</label>
                <input
                  type="text"
                  required
                  value={editingDoc.title}
                  onChange={(e) => setEditingDoc({ ...editingDoc, title: e.target.value })}
                  placeholder="MADECC Environmental & Sustainability Policy 2026"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-white text-xs"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-mono text-slate-300 mb-1">Format</label>
                  <select
                    value={editingDoc.docType || 'PDF'}
                    onChange={(e) => setEditingDoc({ ...editingDoc, docType: e.target.value })}
                    className="w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-white text-xs"
                  >
                    <option value="PDF">PDF</option>
                    <option value="DOCX">DOCX</option>
                    <option value="XLSX">XLSX</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-mono text-slate-300 mb-1">Version / Year</label>
                  <input
                    type="text"
                    value={editingDoc.version || ''}
                    onChange={(e) => setEditingDoc({ ...editingDoc, version: e.target.value })}
                    placeholder="v2.0 • 2026"
                    className="w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-white text-xs"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-mono text-slate-300 mb-1">File URL (Upload PDF/DOCX or paste HTTPS link)</label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={editingDoc.fileUrl}
                    onChange={(e) => setEditingDoc({ ...editingDoc, fileUrl: e.target.value })}
                    placeholder="https://... (leave # for generated PDF)"
                    className="flex-1 px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-white text-xs"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      triggerFileUpload('policy-doc', SAFE_ADMIN_DOCUMENT_ACCEPT, 'document', 'Legal', (url, filename) => {
                        const ext = filename.split('.').pop()?.toUpperCase() || 'PDF';
                        setEditingDoc((prev) => ({
                          ...prev,
                          fileUrl: url,
                          title: prev.title || filename.replace(/\.[^.]+$/, ''),
                          docType: ['PDF', 'DOCX', 'XLSX'].includes(ext) ? ext : 'PDF',
                        }));
                      })
                    }
                    className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 cursor-pointer"
                  >
                    Upload
                  </button>
                  <button
                    type="button"
                    onClick={() => setMediaPickerTarget({ kind: 'document' })}
                    className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 cursor-pointer"
                  >
                    Library
                  </button>
                </div>
              </div>
              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setDocModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 text-xs cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs cursor-pointer"
                >
                  Save to Draft
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* INLINE DRAFT PREVIEW MODAL */}
      {previewOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-950 border border-amber-500/40 rounded-2xl max-w-5xl w-full max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-5 py-3.5 bg-amber-500/15 border-b border-amber-500/30 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs font-mono text-amber-300">
                <Eye className="w-4 h-4" />
                <span>DRAFT PREVIEW — NOT YET PUBLISHED LIVE</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => {
                    setPreviewOpen(false);
                    void handlePublishNow();
                  }}
                  className="px-3.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs cursor-pointer"
                >
                  Publish This Draft
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewOpen(false)}
                  className="p-1.5 text-slate-300 hover:text-white cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>
            <div className="overflow-y-auto p-6 space-y-8 text-slate-100">
              {content.sectionVisibility.hero && (
                <div className="p-8 rounded-2xl bg-slate-900 border border-slate-800 relative overflow-hidden">
                  {content.heroImage && (
                    <img
                      src={content.heroImage}
                      alt={content.title}
                      className="absolute inset-0 w-full h-full object-cover opacity-20"
                    />
                  )}
                  <div className="relative z-10">
                    <span className="text-[11px] font-mono text-emerald-400 uppercase tracking-wider block mb-2">
                      {content.eyebrow}
                    </span>
                    <h1 className="text-3xl font-extrabold text-white mb-3">{content.title}</h1>
                    <p className="text-sm text-slate-300 max-w-2xl">{content.heroSubtitle}</p>
                  </div>
                </div>
              )}

              {content.sectionVisibility.metrics && metrics.length > 0 && (
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                  {metrics.filter((m) => m.status !== 'ARCHIVED').map((m) => (
                    <div key={m.id} className="p-4 rounded-xl bg-slate-900 border border-slate-800">
                      <span className="text-2xl font-extrabold text-amber-400 block">{m.value}</span>
                      <span className="text-xs text-slate-200 block mt-1">{m.label}</span>
                      <span className="text-[10px] font-mono text-emerald-400 block mt-2">
                        {m.category} {m.status !== 'PUBLISHED' ? `(${m.status})` : ''}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {content.sectionVisibility.vision && (
                <div className="space-y-4">
                  <h2 className="text-xl font-bold text-white">1. Executive Vision & Commitments</h2>
                  <p className="text-sm text-slate-300 whitespace-pre-line">{content.introduction}</p>
                  {content.sectionVisibility.policies && (
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
                      <div className="p-4 rounded-xl bg-slate-900 border border-slate-800">
                        <Leaf className="w-5 h-5 text-emerald-400 mb-2" />
                        <h3 className="text-sm font-bold text-white mb-1">Environmental Management</h3>
                        <p className="text-xs text-slate-400">{content.environmentalPolicy}</p>
                      </div>
                      <div className="p-4 rounded-xl bg-slate-900 border border-slate-800">
                        <HardHat className="w-5 h-5 text-amber-400 mb-2" />
                        <h3 className="text-sm font-bold text-white mb-1">QHSE & Worksite Safety</h3>
                        <p className="text-xs text-slate-400">{content.safetyPolicy}</p>
                      </div>
                      <div className="p-4 rounded-xl bg-slate-900 border border-slate-800">
                        <Building2 className="w-5 h-5 text-sky-400 mb-2" />
                        <h3 className="text-sm font-bold text-white mb-1">Local Economic Commitment</h3>
                        <p className="text-xs text-slate-400">{content.localEconomicCommitment}</p>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {content.sectionVisibility.documents && (content.documents?.length || 0) > 0 && (
                <div className="p-4 rounded-xl bg-slate-900 border border-amber-500/30 space-y-2">
                  <h3 className="text-sm font-bold text-amber-400">Policy & Compliance Documents ({content.documents.length})</h3>
                  {content.documents.map((d, i) => (
                    <div key={i} className="text-xs text-slate-200 flex justify-between py-1 border-b border-slate-800 last:border-0">
                      <span>{d.title}</span>
                      <span className="font-mono text-slate-400">{d.docType}</span>
                    </div>
                  ))}
                </div>
              )}

              {content.sectionVisibility.socialProjects && socialProjects.length > 0 && (
                <div className="space-y-3">
                  <h2 className="text-lg font-bold text-white flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-emerald-400" />
                    <span>Social Projects Preview ({socialProjects.filter((p) => p.status !== 'ARCHIVED').length})</span>
                  </h2>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {socialProjects.filter((p) => p.status !== 'ARCHIVED').map((p) => (
                      <div key={p.id} className="p-4 rounded-xl bg-slate-900 border border-slate-800 text-xs">
                        <span className="text-amber-400 font-mono block mb-1">
                          {p.category} • {p.location} {p.status !== 'PUBLISHED' ? `[${p.status}]` : ''}
                        </span>
                        <p className="font-bold text-white text-sm mb-1">{p.title}</p>
                        <p className="text-slate-400">{p.description}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {content.sectionVisibility.cta && (
                <div className="p-6 rounded-2xl bg-gradient-to-r from-amber-600 to-amber-700 text-slate-950 flex items-center justify-between gap-4">
                  <div>
                    <h3 className="text-lg font-extrabold">{content.ctaTitle}</h3>
                    <p className="text-xs text-slate-950/80 mt-1">{content.ctaSubtitle}</p>
                  </div>
                  <span className="px-4 py-2 rounded-xl bg-slate-950 text-white text-xs font-bold shrink-0">
                    {content.ctaButtonLabel}
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* CENTRALIZED MEDIA LIBRARY PICKER MODAL */}
      {mediaPickerTarget && (
        <div className="fixed inset-0 z-[60] bg-slate-950/90 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl max-w-5xl w-full max-h-[88vh] flex flex-col overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
              <span className="text-sm font-bold text-white">Select Asset from MADECC Media Library</span>
              <button
                type="button"
                onClick={() => setMediaPickerTarget(null)}
                className="p-1.5 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="overflow-y-auto p-4">
              <CmsMediaLibrary
                isPickerMode
                filterType={mediaPickerTarget.kind === 'document' ? 'document' : 'image'}
                onSelectMedia={handleMediaPicked}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
