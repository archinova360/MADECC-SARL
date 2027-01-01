import React, { useState, useEffect, useRef } from 'react';
import { formatErrorText } from '../lib/formatApiError.ts';
import {
  Upload,
  Search,
  Trash2,
  Edit3,
  Copy,
  Check,
  Film,
  Image as ImageIcon,
  FileText,
  Plus,
  RefreshCw,
  CheckCircle2,
  X,
  Play,
  Pause,
  RotateCcw,
  FolderOpen,
  Link2,
  Replace,
  AlertTriangle,
  HardDrive,
  ChevronDown,
  ChevronUp,
  Bell,
  Cloud,
  Database,
  ShieldAlert,
  ShieldCheck,
  Clock,
  XCircle,
  Lock,
  Globe,
  Download,
  Archive,
  KeyRound,
  Activity,
  ExternalLink,
} from 'lucide-react';
import { MediaItem } from '../types.ts';
import { getCsrfHeaders } from '../lib/csrf.ts';
import { getOptimizedImageUrl } from '../lib/utils.ts';
import { getAuthToken } from '../lib/firebase.ts';
import { cmsFetch } from './cms/cmsClient.ts';
import {
  uploadMediaAssetDirect,
  ingestRemoteMediaUrl,
  fetchUploadCapabilities,
  fetchMediaStorageOverview,
  acknowledgeMediaStorageAlert,
  triggerMediaLibraryBackup,
  testMediaLibraryRecovery,
  saveMediaBackupSchedule,
  verifyMediaAssetChecksum,
  createPrivateMediaSignedUrl,
  fetchMediaHealthReport,
  verifyMediaHealthUrls,
  fetchMediaAssignmentTargets,
  assignMediaToContentTarget,
  fetchRootMediaSyncStatus,
  triggerRootMediaSyncToDb,
  isPreviewableClientMedia,
  formatBytes,
  formatEta,
  formatSpeed,
  SAFE_ADMIN_ALL_ACCEPT,
  SAFE_ADMIN_SUPPORTED_FORMATS_LABEL,
  DirectUploadResult,
  UploadCapabilities,
  MediaStorageOverviewData,
  MediaHealthReportData,
  MediaAssignmentTargetGroup,
  RootMediaSyncReportData,
} from '../lib/directMediaUpload.ts';

interface CmsMediaLibraryProps {
  onSelectMedia?: (media: MediaItem) => void;
  isPickerMode?: boolean;
  filterType?: 'all' | 'image' | 'video' | 'document' | 'logo';
}

const FOLDERS = ['All', 'Root', 'Hero', 'Projects', 'Services', 'Legal', 'Videos'];

export default function CmsMediaLibrary({
  onSelectMedia,
  isPickerMode = false,
  filterType: initialFilterType = 'all',
}: CmsMediaLibraryProps) {
  const [mediaList, setMediaList] = useState<MediaItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [selectedFolder, setSelectedFolder] = useState('All');
  const [selectedType, setSelectedType] = useState<string>(initialFilterType);
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const [statusNotice, setStatusNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Upload modal & multi-file resumable queue state
  interface QueuedUploadItem {
    id: string;
    file: File;
    title: string;
    relativeSubfolder?: string;
    previewUrl: string | null;
    kind: 'image' | 'video' | 'audio' | 'document';
    status: 'queued' | 'uploading' | 'paused' | 'verifying' | 'completed' | 'error' | 'cancelled';
    percent: number;
    loadedBytes: number;
    speedBytesPerSec: number;
    etaSeconds: number | null;
    stageLabel: string;
    chunkText?: string;
    error?: string;
    duplicateMatch?: MediaItem | null;
    resultUrl?: string;
    uploadedResult?: DirectUploadResult;
  }

  const [capabilities, setCapabilities] = useState<UploadCapabilities | null>(null);
  const [capabilitiesLoading, setCapabilitiesLoading] = useState(false);
  const [storageOverview, setStorageOverview] = useState<MediaStorageOverviewData | null>(null);
  const [storageOverviewLoading, setStorageOverviewLoading] = useState(false);
  const [storageDetailsOpen, setStorageDetailsOpen] = useState(false);
  const [storageDetailTab, setStorageDetailTab] = useState<
    'file_type' | 'category' | 'provider' | 'recent' | 'failed' | 'alerts' | 'backups' | 'access_logs'
  >('provider');
  const [acknowledgingAlertId, setAcknowledgingAlertId] = useState<number | null>(null);
  const [backupRunning, setBackupRunning] = useState(false);
  const [backupTestingKey, setBackupTestingKey] = useState<string | null>(null);
  const [backupSavingSchedule, setBackupSavingSchedule] = useState(false);
  const [backupCronInput, setBackupCronInput] = useState('0 2 * * *');
  const [backupRetentionInput, setBackupRetentionInput] = useState(30);
  const [backupEnabledInput, setBackupEnabledInput] = useState(true);
  const [verifyingAssetId, setVerifyingAssetId] = useState<number | null>(null);
  const [signingAssetId, setSigningAssetId] = useState<number | null>(null);
  const [showUploadModal, setShowUploadModal] = useState(false);
  const [uploadTitle, setUploadTitle] = useState('');
  const [uploadCategory, setUploadCategory] = useState(initialFilterType === 'video' ? 'Hero Media' : 'General');
  const [uploadFolder, setUploadFolder] = useState(initialFilterType === 'video' ? 'Videos' : 'Root');
  const [uploadAccessLevel, setUploadAccessLevel] = useState<'public' | 'private'>('public');
  const [uploadAltText, setUploadAltText] = useState('');
  const [uploadCaption, setUploadCaption] = useState('');
  const [uploadDescription, setUploadDescription] = useState('');
  const [uploadCreditSource, setUploadCreditSource] = useState('');
  const [uploadTags, setUploadTags] = useState('');
  const [uploadThumbnailUrl, setUploadThumbnailUrl] = useState('');
  const [uploadSubtitlesUrl, setUploadSubtitlesUrl] = useState('');
  const [uploadTranscript, setUploadTranscript] = useState('');
  const [uploadDurationSeconds, setUploadDurationSeconds] = useState('');
  const [uploadQueue, setUploadQueue] = useState<QueuedUploadItem[]>([]);
  const [uploadUrlDirect, setUploadUrlDirect] = useState('');
  const [uploadMode, setUploadMode] = useState<'file' | 'url'>('file');
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadStatusLabel, setUploadStatusLabel] = useState('');
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [uploadAbortController, setUploadAbortController] = useState<AbortController | null>(null);
  const [uploadError, setUploadError] = useState('');

  // Library View Tabs + Media Health Console + Device Directory & Project Folders Browser State
  const [libraryViewTab, setLibraryViewTab] = useState<'assets' | 'project_folders' | 'health' | 'storage'>('assets');
  interface ProjectAssetEntry {
    relativePath: string;
    fileUrl: string;
    folder: string;
    filename: string;
    fileType: 'image' | 'video' | 'audio' | 'document' | 'logo';
    mimeType: string;
    fileSize: number;
    modifiedAt: string;
    existsOnDisk: boolean;
    isRegistered: boolean;
    mediaLibraryItem: {
      id: number;
      title: string;
      altText: string | null;
      caption: string | null;
      description: string | null;
      category: string;
      folder: string | null;
      tags: string[];
      status: string;
    } | null;
  }
  const [projectAssets, setProjectAssets] = useState<ProjectAssetEntry[]>([]);
  const [projectFolders, setProjectFolders] = useState<Array<{ folder: string; count: number }>>([]);
  const [projectAssetsTotal, setProjectAssetsTotal] = useState(0);
  const [projectRegisteredCount, setProjectRegisteredCount] = useState(0);
  const [projectAssetsLoading, setProjectAssetsLoading] = useState(false);
  const [projectFolderFilter, setProjectFolderFilter] = useState('ALL');
  const [projectTypeFilter, setProjectTypeFilter] = useState<string>(initialFilterType === 'all' ? 'all' : initialFilterType);
  const [projectSearch, setProjectSearch] = useState('');
  const [copiedProjectUrl, setCopiedProjectUrl] = useState<string | null>(null);
  const [quickUsingUrl, setQuickUsingUrl] = useState<string | null>(null);
  const [importingProjectAsset, setImportingProjectAsset] = useState<{
    asset: ProjectAssetEntry;
    title: string;
    altText: string;
    caption: string;
    description: string;
    category: string;
    folder: string;
    tags: string;
  } | null>(null);
  const [isImportingProjectAsset, setIsImportingProjectAsset] = useState(false);
  const [rootSyncReport, setRootSyncReport] = useState<RootMediaSyncReportData | null>(null);
  const [rootSyncLoading, setRootSyncLoading] = useState(false);
  const [rootSyncApplying, setRootSyncApplying] = useState(false);
  const [healthReport, setHealthReport] = useState<MediaHealthReportData | null>(null);
  const [healthLoading, setHealthLoading] = useState(false);
  const [healthProbing, setHealthProbing] = useState(false);
  const [healthFilter, setHealthFilter] = useState<'all' | 'at_risk' | 'live_broken' | 'ok'>('all');
  const [assignmentTargets, setAssignmentTargets] = useState<MediaAssignmentTargetGroup[]>([]);
  const [assignmentLoading, setAssignmentLoading] = useState(false);
  const [assignTargetType, setAssignTargetType] = useState<string>('none');
  const [assignTargetRecordId, setAssignTargetRecordId] = useState<string>('');
  const [directoryImportStats, setDirectoryImportStats] = useState<{
    folderName: string;
    accepted: number;
    skippedUnsupported: number;
  } | null>(null);
  const directoryInputRef = useRef<HTMLInputElement | null>(null);
  const supportsDirectoryPickerApi =
    typeof window !== 'undefined' && typeof (window as any).showDirectoryPicker === 'function';

  // Per-item pause/abort runtime refs so pause/resume works reliably without stale closures
  const itemControllersRef = useRef<Map<string, AbortController>>(new Map());
  const pausedIdsRef = useRef<Set<string>>(new Set());
  const pauseResolversRef = useRef<Map<string, (action: 'resume' | 'abort') => void>>(new Map());
  const previewUrlsRef = useRef<string[]>([]);

  // Edit modal state
  const [editingMedia, setEditingMedia] = useState<MediaItem | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editAltText, setEditAltText] = useState('');
  const [editCaption, setEditCaption] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editCreditSource, setEditCreditSource] = useState('');
  const [editFolder, setEditFolder] = useState('Root');
  const [editCategory, setEditCategory] = useState('General');
  const [editTags, setEditTags] = useState('');
  const [editThumbnailUrl, setEditThumbnailUrl] = useState('');
  const [editSubtitlesUrl, setEditSubtitlesUrl] = useState('');
  const [editTranscript, setEditTranscript] = useState('');
  const [editDurationSeconds, setEditDurationSeconds] = useState('');
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  // Usage modal / Delete confirmation modal / Replace modal
  const [usageModal, setUsageModal] = useState<{ item: MediaItem; usedIn: string[]; loading: boolean } | null>(null);
  const [deleteConfirmModal, setDeleteConfirmModal] = useState<{ item: MediaItem; usedIn: string[]; message: string } | null>(null);
  const [replaceModal, setReplaceModal] = useState<MediaItem | null>(null);
  const [replaceUrl, setReplaceUrl] = useState('');
  const [replaceFile, setReplaceFile] = useState<File | null>(null);
  const [replaceUpdateRefs, setReplaceUpdateRefs] = useState(true);
  const [isReplacing, setIsReplacing] = useState(false);
  const [replaceProgressText, setReplaceProgressText] = useState('');

  // Video preview player modal
  const [previewVideoUrl, setPreviewVideoUrl] = useState<string | null>(null);

  const categories = ['All', 'Hero Media', 'Projects', 'Services', 'Logos', 'Certifications', 'Site Photos', 'General'];
  const mediaTypes = [
    { label: 'All Media', value: 'all' },
    { label: 'Videos', value: 'video' },
    { label: 'Images', value: 'image' },
    { label: 'Logos & Badges', value: 'logo' },
    { label: 'Documents', value: 'document' },
  ];

  useEffect(() => {
    setSelectedType(initialFilterType);
    setProjectTypeFilter(initialFilterType === 'all' ? 'all' : initialFilterType);
  }, [initialFilterType]);

  const loadCapabilities = async (refresh = false) => {
    setCapabilitiesLoading(true);
    try {
      const token = await getAuthToken();
      const caps = await fetchUploadCapabilities({ authToken: token, isCms: true, refresh });
      if (caps) setCapabilities(caps);
    } finally {
      setCapabilitiesLoading(false);
    }
  };

  const loadStorageOverview = async (refresh = false) => {
    if (isPickerMode) return;
    setStorageOverviewLoading(true);
    try {
      const token = await getAuthToken();
      const data = await fetchMediaStorageOverview({ authToken: token, refresh });
      if (data) {
        setStorageOverview(data);
        setBackupCronInput(data.backups.scheduleCron || '0 2 * * *');
        setBackupRetentionInput(data.backups.retentionDays || 30);
        setBackupEnabledInput(data.backups.enabled !== false);
      }
    } finally {
      setStorageOverviewLoading(false);
    }
  };

  const handleRunBackup = async () => {
    setBackupRunning(true);
    try {
      const token = await getAuthToken();
      const csrf = await getCsrfHeaders();
      const res = await triggerMediaLibraryBackup({ authToken: token, csrfHeaders: csrf });
      if (res.success && res.snapshot) {
        showNotice(
          'success',
          `Backup ${res.snapshot.snapshotId} completed (${res.snapshot.filesBackedUp} file(s), ${formatBytes(res.snapshot.backupBytes)}, SHA-256 manifest verified).`
        );
        await loadStorageOverview(true);
      } else {
        showNotice('error', res.error || 'Backup run failed.');
      }
    } finally {
      setBackupRunning(false);
    }
  };

  const handleTestRecovery = async (backupRunId: number, mode: 'verify' | 'restore') => {
    const key = `${backupRunId}:${mode}`;
    setBackupTestingKey(key);
    try {
      const token = await getAuthToken();
      const csrf = await getCsrfHeaders();
      const res = await testMediaLibraryRecovery(backupRunId, mode, { authToken: token, csrfHeaders: csrf });
      if (res.success) {
        showNotice('success', res.details || `Backup ${mode} passed.`);
      } else {
        showNotice('error', res.error || res.details || `Backup ${mode} reported issues.`);
      }
      await loadStorageOverview(false);
    } finally {
      setBackupTestingKey(null);
    }
  };

  const handleSaveBackupSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    setBackupSavingSchedule(true);
    try {
      const token = await getAuthToken();
      const csrf = await getCsrfHeaders();
      const res = await saveMediaBackupSchedule(
        {
          cron: backupCronInput.trim() || '0 2 * * *',
          retentionDays: Math.max(1, Number(backupRetentionInput) || 30),
          enabled: backupEnabledInput,
        },
        { authToken: token, csrfHeaders: csrf }
      );
      if (res.success) {
        showNotice('success', 'Backup schedule configuration saved.');
        await loadStorageOverview(false);
      } else {
        showNotice('error', res.error || 'Failed to save backup schedule.');
      }
    } finally {
      setBackupSavingSchedule(false);
    }
  };

  const handleVerifyIntegrity = async (item: MediaItem) => {
    setVerifyingAssetId(item.id);
    try {
      const token = await getAuthToken();
      const res = await verifyMediaAssetChecksum(item.id, { authToken: token });
      if (res.verified && res.integrityOk) {
        showNotice(
          'success',
          `SHA-256 verified OK for "${item.title}" (${res.sha256 ? res.sha256.slice(0, 16) + '...' : 'ok'}, ${formatBytes(res.bytes)}).`
        );
        void loadStorageOverview(false);
      } else {
        showNotice('error', res.reason || `Could not verify checksum for "${item.title}".`);
      }
    } finally {
      setVerifyingAssetId(null);
    }
  };

  const handleCopySignedUrl = async (item: MediaItem) => {
    setSigningAssetId(item.id);
    try {
      const token = await getAuthToken();
      const csrf = await getCsrfHeaders();
      const res = await createPrivateMediaSignedUrl(item.id, {
        ttlSeconds: 900,
        download: false,
        authToken: token,
        csrfHeaders: csrf,
      });
      if (res.success && res.signedUrl) {
        const absolute = `${window.location.origin}${res.signedUrl}`;
        await navigator.clipboard.writeText(absolute).catch(() => {});
        showNotice(
          'success',
          `Expiring 15-minute signed URL copied for "${item.title}" (expires ${res.expiresAt ? new Date(res.expiresAt).toLocaleTimeString() : 'in 15m'}).`
        );
      } else {
        showNotice('error', res.error || 'Failed to generate signed URL.');
      }
    } finally {
      setSigningAssetId(null);
    }
  };

  const handleAcknowledgeAlert = async (alertId: number) => {
    setAcknowledgingAlertId(alertId);
    try {
      const token = await getAuthToken();
      const csrf = await getCsrfHeaders();
      const ok = await acknowledgeMediaStorageAlert(alertId, { authToken: token, csrfHeaders: csrf });
      if (ok) {
        setStorageOverview((prev) =>
          prev
            ? {
                ...prev,
                alerts: prev.alerts.map((a) =>
                  a.id === alertId
                    ? { ...a, acknowledged: true, acknowledgedAt: new Date().toISOString() }
                    : a
                ),
              }
            : prev
        );
        showNotice('success', 'Storage alert acknowledged.');
      }
    } finally {
      setAcknowledgingAlertId(null);
    }
  };

  const loadMediaHealth = async () => {
    if (isPickerMode) return;
    setHealthLoading(true);
    try {
      const token = await getAuthToken();
      const report = await fetchMediaHealthReport({ authToken: token });
      if (report) setHealthReport(report);
    } finally {
      setHealthLoading(false);
    }
  };

  const handleRunLiveMediaVerification = async (onlyAtRisk = false) => {
    setHealthProbing(true);
    try {
      const token = await getAuthToken();
      const csrf = await getCsrfHeaders();
      const report = await verifyMediaHealthUrls({
        limit: 40,
        onlyAtRisk,
        authToken: token,
        csrfHeaders: csrf,
      });
      if (report) {
        setHealthReport(report);
        showNotice(
          report.summary.liveVerifiedBrokenCount > 0 ? 'error' : 'success',
          `Live probe complete: ${report.summary.liveVerifiedOkCount} reachable, ${report.summary.liveVerifiedBrokenCount} issue(s) flagged.`
        );
      } else {
        showNotice('error', 'Could not run live URL verification probe.');
      }
    } finally {
      setHealthProbing(false);
    }
  };

  const loadAssignmentTargets = async () => {
    setAssignmentLoading(true);
    try {
      const token = await getAuthToken();
      const targets = await fetchMediaAssignmentTargets({ authToken: token });
      setAssignmentTargets(targets);
    } finally {
      setAssignmentLoading(false);
    }
  };

  useEffect(() => {
    loadCapabilities(false);
    if (!isPickerMode) {
      loadStorageOverview(false);
      loadMediaHealth();
    }
    return () => {
      previewUrlsRef.current.forEach((u) => {
        try {
          URL.revokeObjectURL(u);
        } catch {}
      });
      previewUrlsRef.current = [];
    };
  }, []);

  useEffect(() => {
    if (showUploadModal && assignmentTargets.length === 0) {
      void loadAssignmentTargets();
    }
  }, [showUploadModal]);

  const showNotice = (type: 'success' | 'error', text: unknown) => {
    setStatusNotice({ type, text: formatErrorText(text, type === 'error' ? 'Operation failed.' : '') });
    setTimeout(() => setStatusNotice(null), 4500);
  };

  const fetchMedia = async () => {
    setLoading(true);
    try {
      let url = `/api/cms/media?category=${encodeURIComponent(selectedCategory)}&fileType=${encodeURIComponent(selectedType)}`;
      if (searchQuery) url += `&search=${encodeURIComponent(searchQuery)}`;

      const res = await fetch(url, { credentials: 'include' });
      if (res.ok) {
        const data = await res.json();
        if (data.success && Array.isArray(data.media)) {
          setMediaList(data.media);
        }
      }
    } catch (err) {
      console.error('Failed to fetch media library items:', err);
    } finally {
      setLoading(false);
    }
  };

  const loadProjectAssets = async (opts?: { folder?: string; fileType?: string; search?: string }) => {
    setProjectAssetsLoading(true);
    try {
      const token = await getAuthToken();
      const folderParam = opts?.folder ?? projectFolderFilter;
      const typeParam = opts?.fileType ?? projectTypeFilter;
      const searchParam = opts?.search ?? projectSearch;
      const qs = new URLSearchParams();
      if (folderParam && folderParam !== 'ALL') qs.set('folder', folderParam);
      if (typeParam && typeParam !== 'all') qs.set('fileType', typeParam);
      if (searchParam && searchParam.trim()) qs.set('search', searchParam.trim());

      const res = await fetch(`/api/cms/media/project-assets?${qs.toString()}`, {
        credentials: 'include',
        cache: 'no-store',
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      });
      if (res.ok) {
        const data = await res.json();
        if (data.success) {
          setProjectAssets(Array.isArray(data.assets) ? data.assets : []);
          setProjectFolders(Array.isArray(data.folders) ? data.folders : []);
          setProjectAssetsTotal(Number(data.total || 0));
          setProjectRegisteredCount(Number(data.registeredCount || 0));
        }
      }
    } catch (err) {
      console.error('Failed to scan local project folders:', err);
    } finally {
      setProjectAssetsLoading(false);
    }
  };

  const loadRootSyncPreview = async () => {
    setRootSyncLoading(true);
    try {
      const token = await getAuthToken();
      const report = await fetchRootMediaSyncStatus({ authToken: token });
      if (report) setRootSyncReport(report);
    } catch (err) {
      console.error('Failed to check root media sync status:', err);
    } finally {
      setRootSyncLoading(false);
    }
  };

  const handleApplyRootMediaSync = async () => {
    setRootSyncApplying(true);
    try {
      const token = await getAuthToken();
      const csrfHeaders = await getCsrfHeaders().catch(() => ({}));
      const report = await triggerRootMediaSyncToDb({
        dryRun: false,
        authToken: token,
        csrfHeaders,
      });
      if (!report) {
        showNotice('error', 'Could not reach the root media sync endpoint.');
        return;
      }
      setRootSyncReport(report);
      if (!report.databaseConnected || !report.success) {
        showNotice('error', report.message || report.error || 'PostgreSQL database is not connected.');
        return;
      }
      showNotice('success', report.message);
      void loadProjectAssets();
      void fetchMedia();
    } catch (err: any) {
      showNotice('error', err?.message || 'Root media sync failed.');
    } finally {
      setRootSyncApplying(false);
    }
  };

  useEffect(() => {
    if (libraryViewTab === 'project_folders') {
      void loadProjectAssets();
      void loadRootSyncPreview();
    }
  }, [libraryViewTab, projectFolderFilter, projectTypeFilter, projectSearch]);

  const handleOpenImportProjectAsset = (asset: ProjectAssetEntry) => {
    const existing = asset.mediaLibraryItem;
    const defaultTitle =
      existing?.title ||
      asset.filename
        .replace(/\.[^/.]+$/, '')
        .replace(/[-_]+/g, ' ')
        .replace(/\b\w/g, (m) => m.toUpperCase());
    setImportingProjectAsset({
      asset,
      title: defaultTitle,
      altText: existing?.altText || defaultTitle,
      caption: existing?.caption || '',
      description: existing?.description || '',
      category: existing?.category || 'Project Assets',
      folder: existing?.folder || asset.folder || 'public',
      tags: Array.isArray(existing?.tags) ? existing.tags.join(', ') : '',
    });
  };

  const handleSubmitImportProjectAsset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!importingProjectAsset) return;
    setIsImportingProjectAsset(true);
    try {
      const res = await cmsFetch('/api/cms/media/project-assets/import', {
        method: 'POST',
        body: JSON.stringify({
          relativePath: importingProjectAsset.asset.relativePath,
          fileUrl: importingProjectAsset.asset.fileUrl,
          title: importingProjectAsset.title.trim(),
          altText: importingProjectAsset.altText.trim(),
          caption: importingProjectAsset.caption.trim() || null,
          description: importingProjectAsset.description.trim() || null,
          category: importingProjectAsset.category.trim() || 'Project Assets',
          folder: importingProjectAsset.folder.trim() || importingProjectAsset.asset.folder,
          tags: importingProjectAsset.tags,
        }),
      });
      if (res?.success && res.media) {
        showNotice(
          'success',
          `${res.created ? 'Registered' : 'Updated'} "${res.media.title}" (${res.media.fileUrl}) in Media Library.`
        );
        const importedMedia: MediaItem = res.media;
        setImportingProjectAsset(null);
        void loadProjectAssets();
        void fetchMedia();
        if (isPickerMode && onSelectMedia) {
          onSelectMedia(importedMedia);
        }
      }
    } catch (err: any) {
      showNotice('error', err?.message || 'Failed to register project file in Media Library.');
    } finally {
      setIsImportingProjectAsset(false);
    }
  };

  const handleUseProjectAssetDirectly = async (asset: ProjectAssetEntry) => {
    setQuickUsingUrl(asset.fileUrl);
    try {
      const existing = asset.mediaLibraryItem;
      const defaultTitle =
        existing?.title ||
        asset.filename
          .replace(/\.[^/.]+$/, '')
          .replace(/[-_]+/g, ' ')
          .replace(/\b\w/g, (m) => m.toUpperCase());
      const res = await cmsFetch('/api/cms/media/project-assets/import', {
        method: 'POST',
        body: JSON.stringify({
          relativePath: asset.relativePath,
          fileUrl: asset.fileUrl,
          title: defaultTitle,
          altText: existing?.altText || defaultTitle,
          caption: existing?.caption || null,
          description: existing?.description || null,
          category: existing?.category || 'Project Assets',
          folder: existing?.folder || asset.folder,
          tags: existing?.tags || [],
        }),
      });
      if (res?.success && res.media) {
        void loadProjectAssets();
        void fetchMedia();
        if (onSelectMedia) {
          onSelectMedia(res.media);
        } else {
          showNotice('success', `Project asset "${res.media.title}" ready at ${res.media.fileUrl}`);
        }
      }
    } catch (err: any) {
      showNotice('error', err?.message || 'Could not import project asset.');
    } finally {
      setQuickUsingUrl(null);
    }
  };

  useEffect(() => {
    fetchMedia();
  }, [selectedCategory, selectedType, searchQuery]);

  const handleCopyUrl = (url: string, id: number) => {
    navigator.clipboard.writeText(url);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const isUploadVideo =
    initialFilterType === 'video' ||
    uploadQueue.some((q) => q.kind === 'video') ||
    uploadUrlDirect.endsWith('.mp4') ||
    uploadUrlDirect.endsWith('.webm') ||
    uploadFolder === 'Videos';

  const isSafeUploadExtension = (filename: string): boolean => {
    const extMatch = filename.toLowerCase().match(/\.([a-z0-9]{1,8})$/);
    if (!extMatch) return false;
    const ext = `.${extMatch[1]}`;
    const blocked = /\.(exe|dll|bat|cmd|sh|ps1|vbs|js|mjs|cjs|php|py|rb|pl|cgi|jar|msi|scr|com|pif|hta|html|htm)$/i;
    if (blocked.test(ext)) return false;
    return SAFE_ADMIN_ALL_ACCEPT.toLowerCase().includes(ext);
  };

  const sanitizeSubfolderTag = (rawPath: string): string | undefined => {
    const clean = rawPath
      .replace(/^[A-Za-z]:[\\/]+/, '')
      .replace(/^\/+/, '')
      .replace(/\\/g, '/')
      .split('/')
      .slice(0, -1)
      .filter((seg) => seg && seg !== '.' && seg !== '..')
      .slice(-2)
      .join('/');
    return clean ? clean.slice(0, 80) : undefined;
  };

  const enqueueFiles = (
    fileList: FileList | File[],
    options?: { subfolderMap?: Map<File, string>; sourceFolderName?: string }
  ) => {
    const incomingAll = Array.from(fileList || []);
    if (incomingAll.length === 0) return;

    const accepted: File[] = [];
    let skipped = 0;
    for (const f of incomingAll) {
      if (f.name.startsWith('.')) {
        skipped++;
        continue;
      }
      if (options?.sourceFolderName && !isSafeUploadExtension(f.name) && !f.type.startsWith('image/') && !f.type.startsWith('video/')) {
        skipped++;
        continue;
      }
      accepted.push(f);
    }

    if (options?.sourceFolderName) {
      setDirectoryImportStats({
        folderName: options.sourceFolderName,
        accepted: accepted.length,
        skippedUnsupported: skipped,
      });
    }

    if (accepted.length === 0) {
      setUploadError('No supported media/document files were found in the selected directory.');
      return;
    }

    const newItems: QueuedUploadItem[] = accepted.map((file) => {
      const isVid = file.type.startsWith('video/') || /\.(mp4|webm|mov|m4v|avi|mkv)$/i.test(file.name);
      const isAud = file.type.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|aac|flac)$/i.test(file.name);
      const isImg =
        file.type.startsWith('image/') ||
        /\.(jpg|jpeg|png|webp|gif|avif|bmp|tif|tiff|svg|ico|heic|heif)$/i.test(file.name);
      let previewUrl: string | null = null;
      if (isImg || isVid) {
        previewUrl = URL.createObjectURL(file);
        previewUrlsRef.current.push(previewUrl);
      }
      const duplicateMatch =
        mediaList.find(
          (m) => m.filename === file.name && Number(m.fileSize || 0) === file.size && m.status === 'ACTIVE'
        ) || null;
      const relFromWebkit = (file as any).webkitRelativePath ? sanitizeSubfolderTag(String((file as any).webkitRelativePath)) : undefined;
      const relativeSubfolder = options?.subfolderMap?.get(file) || relFromWebkit;

      return {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        file,
        title: file.name.replace(/\.[^/.]+$/, ''),
        relativeSubfolder,
        previewUrl,
        kind: isVid ? 'video' : isAud ? 'audio' : isImg ? 'image' : 'document',
        status: 'queued',
        percent: 0,
        loadedBytes: 0,
        speedBytesPerSec: 0,
        etaSeconds: null,
        stageLabel: duplicateMatch
          ? 'Duplicate detected in library (ready to upload copy or remove)'
          : relativeSubfolder
            ? `Queued (${relativeSubfolder})`
            : 'Queued',
        duplicateMatch,
      };
    });

    setUploadQueue((prev) => {
      const merged = [...prev, ...newItems];
      if (!uploadTitle && merged.length === 1) {
        setUploadTitle(merged[0].title);
      }
      return merged;
    });
    setUploadError('');
  };

  const handleSelectDeviceDirectory = async () => {
    const showDirPicker = typeof window !== 'undefined' ? (window as any).showDirectoryPicker : null;
    if (typeof showDirPicker === 'function') {
      try {
        const rootHandle = await showDirPicker({ mode: 'read' });
        const collected: File[] = [];
        const subfolderMap = new Map<File, string>();

        const walkDir = async (dirHandle: any, relParts: string[], depth = 0) => {
          if (depth > 5 || collected.length >= 200) return;
          for await (const entry of dirHandle.values()) {
            if (collected.length >= 200) break;
            if (entry.kind === 'file') {
              try {
                const file = await entry.getFile();
                if (relParts.length > 0) {
                  subfolderMap.set(file, relParts.slice(0, 2).join('/'));
                }
                collected.push(file);
              } catch {}
            } else if (entry.kind === 'directory' && !String(entry.name || '').startsWith('.')) {
              await walkDir(entry, [...relParts, entry.name], depth + 1);
            }
          }
        };

        await walkDir(rootHandle, [String(rootHandle.name || 'Imported')], 0);
        enqueueFiles(collected, {
          subfolderMap,
          sourceFolderName: String(rootHandle.name || 'Selected Folder'),
        });
        return;
      } catch (err: any) {
        if (err?.name === 'AbortError') return;
        // Fall through cleanly to <input webkitdirectory> fallback
      }
    }
    directoryInputRef.current?.click();
  };

  const pauseOrResumeAllActive = (mode: 'pause' | 'resume') => {
    uploadQueue.forEach((item) => {
      if (mode === 'pause' && item.status === 'uploading') {
        togglePauseQueueItem(item.id);
      } else if (mode === 'resume' && item.status === 'paused') {
        togglePauseQueueItem(item.id);
      }
    });
  };

  const removeQueueItem = (itemId: string) => {
    const ctrl = itemControllersRef.current.get(itemId);
    if (ctrl) ctrl.abort();
    const resolver = pauseResolversRef.current.get(itemId);
    if (resolver) {
      resolver('abort');
      pauseResolversRef.current.delete(itemId);
    }
    pausedIdsRef.current.delete(itemId);
    setUploadQueue((prev) => {
      const target = prev.find((i) => i.id === itemId);
      if (target?.previewUrl) {
        try {
          URL.revokeObjectURL(target.previewUrl);
        } catch {}
      }
      return prev.filter((i) => i.id !== itemId);
    });
  };

  const togglePauseQueueItem = (itemId: string) => {
    if (pausedIdsRef.current.has(itemId)) {
      pausedIdsRef.current.delete(itemId);
      const resolver = pauseResolversRef.current.get(itemId);
      if (resolver) {
        resolver('resume');
        pauseResolversRef.current.delete(itemId);
      }
      setUploadQueue((prev) =>
        prev.map((q) => (q.id === itemId ? { ...q, status: 'uploading', stageLabel: 'Resuming upload...' } : q))
      );
    } else {
      pausedIdsRef.current.add(itemId);
      setUploadQueue((prev) =>
        prev.map((q) =>
          q.id === itemId
            ? { ...q, status: 'paused', stageLabel: 'Pausing after active chunk finishes...' }
            : q
        )
      );
    }
  };

  const uploadSingleQueueItem = async (
    item: QueuedUploadItem,
    totalCount: number,
    csrf: Record<string, string>,
    authToken: string | null
  ): Promise<boolean> => {
    const controller = new AbortController();
    itemControllersRef.current.set(item.id, controller);

    const resolveItemTitle = () => {
      if (totalCount === 1 && uploadTitle.trim()) return uploadTitle.trim();
      return item.title || item.file.name.replace(/\.[^/.]+$/, '');
    };

    try {
      let directRes: DirectUploadResult;
      if (item.uploadedResult?.url) {
        directRes = item.uploadedResult;
        setUploadQueue((prev) =>
          prev.map((q) =>
            q.id === item.id
              ? {
                  ...q,
                  status: 'verifying',
                  percent: 97,
                  error: undefined,
                  stageLabel: 'Retrying database registration (reusing uploaded file)...',
                }
              : q
          )
        );
      } else {
        setUploadQueue((prev) =>
          prev.map((q) =>
            q.id === item.id ? { ...q, status: 'uploading', error: undefined, stageLabel: 'Signing upload ticket...' } : q
          )
        );

        directRes = await uploadMediaAssetDirect({
          file: item.file,
          folder: `madecc/cms_media/${uploadFolder.toLowerCase()}`,
          fileType: uploadCategory === 'Logos' ? 'logo' : undefined,
          category: uploadCategory,
          accessLevel: uploadAccessLevel,
          authToken,
          csrfHeaders: csrf,
          useCmsEndpoint: true,
          signal: controller.signal,
          shouldPause: () => pausedIdsRef.current.has(item.id),
          waitWhilePaused: () =>
            new Promise<'resume' | 'abort'>((resolve) => {
              setUploadQueue((prev) =>
                prev.map((q) => (q.id === item.id ? { ...q, status: 'paused' } : q))
              );
              pauseResolversRef.current.set(item.id, resolve);
            }),
          onProgress: (p) => {
            setUploadQueue((prev) =>
              prev.map((q) =>
                q.id === item.id
                  ? {
                      ...q,
                      status: p.stage === 'paused' ? 'paused' : p.stage === 'verifying' ? 'verifying' : 'uploading',
                      percent: p.percent,
                      loadedBytes: p.loadedBytes,
                      speedBytesPerSec: p.speedBytesPerSec,
                      etaSeconds: p.etaSeconds,
                      stageLabel: p.label,
                      chunkText:
                        p.chunkIndex && p.totalChunks ? `Chunk ${p.chunkIndex}/${p.totalChunks}` : undefined,
                    }
                  : q
              )
            );
            if (totalCount === 1) {
              setUploadProgress(p.percent);
              setUploadStatusLabel(p.label);
            }
          },
        });
      }

      const mimeType = directRes.mimeType || item.file.type || 'application/octet-stream';
      const fileNameLower = (directRes.filename || item.file.name || '').toLowerCase();
      const resolvedTitle = resolveItemTitle();
      let finalFileType: 'image' | 'video' | 'audio' | 'document' | 'logo' = 'image';
      if (mimeType.startsWith('video/') || item.kind === 'video') {
        finalFileType = 'video';
      } else if (mimeType.startsWith('audio/') || item.kind === 'audio') {
        finalFileType = 'audio';
      } else if (uploadCategory === 'Logos' && (mimeType.startsWith('image/') || item.kind === 'image')) {
        finalFileType = 'logo';
      } else if (
        item.kind === 'document' ||
        mimeType === 'application/octet-stream' ||
        mimeType.includes('pdf') ||
        mimeType.includes('doc') ||
        mimeType.includes('sheet') ||
        mimeType.includes('presentation') ||
        mimeType.includes('zip') ||
        mimeType.includes('gzip') ||
        mimeType.includes('tar') ||
        mimeType.includes('rar') ||
        mimeType.includes('7z') ||
        mimeType.includes('pgp') ||
        mimeType.includes('epub') ||
        mimeType.startsWith('text/') ||
        /\.(pdf|docx?|xlsx?|pptx?|odt|ods|odp|rtf|epub|txt|csv|md|vtt|zip|tar|gz|tgz|bz2|7z|rar|gpg|pgp|asc|sig|dwg|dxf|ifc|step|stp|json|xml|ya?ml|kml|geojson)$/i.test(
          fileNameLower
        )
      ) {
        finalFileType = 'document';
      }

      setUploadQueue((prev) =>
        prev.map((q) =>
          q.id === item.id
            ? {
                ...q,
                status: 'verifying',
                percent: 97,
                uploadedResult: directRes,
                stageLabel: 'Saving asset metadata in Neon DB...',
              }
            : q
        )
      );

      const baseTags = uploadTags.split(',').map((t) => t.trim()).filter(Boolean);
      const tagsArray = item.relativeSubfolder && !baseTags.includes(item.relativeSubfolder)
        ? [...baseTags, item.relativeSubfolder]
        : baseTags;
      const regData = await cmsFetch('/api/cms/media', {
        method: 'POST',
        body: JSON.stringify({
          title: resolvedTitle,
          filename: directRes.filename || item.file.name,
          fileUrl: directRes.url,
          fileType: finalFileType,
          mimeType,
          fileSize: directRes.verifiedBytes || directRes.fileSize || item.file.size,
          verifiedBytes: directRes.verifiedBytes || directRes.fileSize || item.file.size,
          fallbackFrom: directRes.fallbackFrom || undefined,
          sha256Checksum: directRes.sha256Checksum || undefined,
          storageNode: directRes.storageNode || undefined,
          accessLevel: directRes.accessLevel || uploadAccessLevel,
          isPublic: (directRes.accessLevel || uploadAccessLevel) !== 'private',
          dimensions: directRes.dimensions,
          storageProvider: directRes.storageProvider,
          publicId: directRes.publicId || '',
          fileFingerprint: directRes.fileFingerprint,
          uploadStatus: 'COMPLETED',
          uploadCompletedAt: new Date().toISOString(),
          altText: totalCount === 1 && uploadAltText ? uploadAltText : resolvedTitle,
          caption: uploadCaption,
          description: uploadDescription,
          creditSource: uploadCreditSource,
          folder: uploadFolder,
          thumbnailUrl: uploadThumbnailUrl || undefined,
          subtitlesUrl: uploadSubtitlesUrl || undefined,
          transcript: uploadTranscript || undefined,
          durationSeconds: uploadDurationSeconds
            ? Number(uploadDurationSeconds)
            : directRes.durationSeconds || undefined,
          category: uploadCategory,
          tags: tagsArray,
        }),
      });

      if (!regData.success) {
        throw new Error(regData.error || 'Failed to register media in database');
      }

      if (assignTargetType !== 'none' && assignTargetRecordId) {
        await assignMediaToContentTarget({
          mediaUrl: directRes.url,
          mediaId: regData.media?.id || null,
          targetType: assignTargetType as MediaAssignmentTargetGroup['targetType'],
          targetRecordId: Number(assignTargetRecordId),
          mediaKind: finalFileType,
          authToken,
          csrfHeaders: csrf,
        }).catch(() => null);
      }

      setUploadQueue((prev) =>
        prev.map((q) =>
          q.id === item.id
            ? {
                ...q,
                status: 'completed',
                percent: 100,
                loadedBytes: item.file.size,
                speedBytesPerSec: 0,
                etaSeconds: 0,
                stageLabel: 'Saved & Verified',
                resultUrl: directRes.url,
              }
            : q
        )
      );
      void loadStorageOverview(false);
      return true;
    } catch (err: any) {
      void loadStorageOverview(false);
      const isAbort = err?.name === 'AbortError';
      setUploadQueue((prev) =>
        prev.map((q) =>
          q.id === item.id
            ? {
                ...q,
                status: isAbort ? 'cancelled' : 'error',
                speedBytesPerSec: 0,
                etaSeconds: null,
                error: isAbort ? 'Cancelled' : err?.message || 'Upload failed',
                stageLabel: isAbort ? 'Cancelled' : err?.message || 'Upload failed',
              }
            : q
        )
      );
      return false;
    } finally {
      itemControllersRef.current.delete(item.id);
      pausedIdsRef.current.delete(item.id);
      pauseResolversRef.current.delete(item.id);
    }
  };

  const retryQueueItem = async (itemId: string) => {
    const target = uploadQueue.find((q) => q.id === itemId);
    if (!target || isUploading) return;
    setIsUploading(true);
    try {
      const csrf = await getCsrfHeaders();
      const authToken = await getAuthToken();
      const ok = await uploadSingleQueueItem(target, uploadQueue.length, csrf, authToken);
      if (ok) {
        fetchMedia();
        showNotice('success', `Uploaded "${target.title}".`);
      }
    } finally {
      setIsUploading(false);
    }
  };

  const resetUploadModal = () => {
    previewUrlsRef.current.forEach((u) => {
      try {
        URL.revokeObjectURL(u);
      } catch {}
    });
    previewUrlsRef.current = [];
    setUploadQueue([]);
    setUploadTitle('');
    setUploadAltText('');
    setUploadCaption('');
    setUploadDescription('');
    setUploadCreditSource('');
    setUploadTags('');
    setUploadThumbnailUrl('');
    setUploadSubtitlesUrl('');
    setUploadTranscript('');
    setUploadDurationSeconds('');
    setUploadUrlDirect('');
    setUploadAccessLevel('public');
    setUploadError('');
    setUploadProgress(0);
    setUploadStatusLabel('');
    setAssignTargetType('none');
    setAssignTargetRecordId('');
    setDirectoryImportStats(null);
  };

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (uploadMode === 'file' && uploadQueue.length === 0) {
      setUploadError('Please select or drop at least one file to upload.');
      return;
    }
    if (uploadMode === 'file' && uploadQueue.length === 1 && !uploadTitle.trim()) {
      setUploadError('Please provide a title for the media item.');
      return;
    }
    if (uploadMode === 'url' && !uploadTitle.trim()) {
      setUploadError('Please provide a title for the media item.');
      return;
    }
    if (assignTargetType !== 'none' && !assignTargetRecordId) {
      setUploadError('Select a destination record for content assignment or choose "Keep in Media Library Only".');
      return;
    }

    const controller = new AbortController();
    setUploadAbortController(controller);
    setIsUploading(true);
    setUploadError('');
    setUploadProgress(5);
    setUploadStatusLabel('Preparing upload...');

    try {
      const csrf = await getCsrfHeaders();
      const authToken = await getAuthToken();

      if (uploadMode === 'file') {
        const pending = uploadQueue.filter(
          (q) => q.status === 'queued' || q.status === 'error' || q.status === 'cancelled'
        );
        let successCount = 0;
        let failCount = 0;

        // Concurrent worker pool (max 2 simultaneous uploads to stay fast and responsive on mobile & Netlify)
        const workQueue = [...pending];
        const workerCount = Math.min(2, Math.max(1, workQueue.length));
        await Promise.all(
          Array.from({ length: workerCount }, async () => {
            while (workQueue.length > 0 && !controller.signal.aborted) {
              const item = workQueue.shift();
              if (!item) break;
              const ok = await uploadSingleQueueItem(item, uploadQueue.length, csrf, authToken);
              if (ok) successCount++;
              else failCount++;
            }
          })
        );

        if (successCount > 0) {
          fetchMedia();
          void loadMediaHealth();
        }
        if (failCount === 0 && successCount > 0) {
          setShowUploadModal(false);
          resetUploadModal();
          showNotice(
            'success',
            successCount === 1
              ? 'Asset uploaded, verified & registered in CMS Media Library.'
              : `${successCount} assets uploaded, verified & registered in CMS Media Library.`
          );
        } else if (failCount > 0) {
          setUploadError(`${failCount} file(s) did not complete. Check individual queue status to retry.`);
        }
        return;
      }

      // Remote HTTPS URL safe ingestion path
      const finalFileUrl = uploadUrlDirect.trim();
      if (!finalFileUrl) {
        throw new Error('Please enter a valid HTTPS media URL.');
      }
      setUploadStatusLabel('Fetching & verifying remote HTTPS media safely...');
      setUploadProgress(35);
      const ingested = await ingestRemoteMediaUrl({
        url: finalFileUrl,
        folder: `madecc/cms_media/${uploadFolder.toLowerCase()}`,
        fileType: uploadCategory === 'Logos' ? 'logo' : undefined,
        authToken,
        csrfHeaders: csrf,
        signal: controller.signal,
      });

      let finalFileType: 'image' | 'video' | 'document' | 'logo' = 'image';
      if (ingested.mimeType.startsWith('video/') || initialFilterType === 'video') {
        finalFileType = 'video';
      } else if (uploadCategory === 'Logos') {
        finalFileType = 'logo';
      } else if (ingested.mimeType.includes('pdf')) {
        finalFileType = 'document';
      }

      setUploadProgress(92);
      setUploadStatusLabel('Saving asset metadata in Neon DB...');

      const tagsArray = uploadTags.split(',').map((t) => t.trim()).filter(Boolean);
      const regData = await cmsFetch('/api/cms/media', {
        method: 'POST',
        body: JSON.stringify({
          title: uploadTitle,
          filename: ingested.filename || undefined,
          fileUrl: ingested.url,
          fileType: finalFileType,
          mimeType: ingested.mimeType,
          fileSize: ingested.fileSize,
          storageProvider: ingested.storageProvider,
          publicId: ingested.publicId || '',
          uploadStatus: 'COMPLETED',
          uploadCompletedAt: new Date().toISOString(),
          altText: uploadAltText || uploadTitle,
          caption: uploadCaption,
          description: uploadDescription,
          creditSource: uploadCreditSource,
          folder: uploadFolder,
          accessLevel: uploadAccessLevel,
          isPublic: uploadAccessLevel !== 'private',
          thumbnailUrl: uploadThumbnailUrl || undefined,
          subtitlesUrl: uploadSubtitlesUrl || undefined,
          transcript: uploadTranscript || undefined,
          durationSeconds: uploadDurationSeconds ? Number(uploadDurationSeconds) : undefined,
          category: uploadCategory,
          tags: tagsArray,
        }),
      });

      if (!regData.success) {
        throw new Error(regData.error || 'Failed to register media in database');
      }

      if (assignTargetType !== 'none' && assignTargetRecordId) {
        await assignMediaToContentTarget({
          mediaUrl: ingested.url,
          mediaId: regData.media?.id || null,
          targetType: assignTargetType as MediaAssignmentTargetGroup['targetType'],
          targetRecordId: Number(assignTargetRecordId),
          mediaKind: finalFileType,
          authToken,
          csrfHeaders: csrf,
        }).catch(() => null);
      }

      setUploadProgress(100);
      setUploadStatusLabel('Saved!');
      setShowUploadModal(false);
      resetUploadModal();
      showNotice('success', 'Asset ingested & registered in CMS Media Library.');
      fetchMedia();
      void loadMediaHealth();
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        setUploadError('Upload cancelled.');
      } else {
        setUploadError(err.message || 'Upload process failed');
      }
    } finally {
      setUploadAbortController(null);
      setIsUploading(false);
    }
  };

  const handleOpenEdit = (item: MediaItem) => {
    setEditingMedia(item);
    setEditTitle(item.title);
    setEditAltText(item.altText || '');
    setEditCaption(item.caption || '');
    setEditDescription(item.description || '');
    setEditCreditSource(item.creditSource || '');
    setEditFolder(item.folder || 'Root');
    setEditCategory(item.category || 'General');
    setEditTags(Array.isArray(item.tags) ? item.tags.join(', ') : '');
    setEditThumbnailUrl(item.thumbnailUrl || '');
    setEditSubtitlesUrl(item.subtitlesUrl || '');
    setEditTranscript(item.transcript || '');
    setEditDurationSeconds(item.durationSeconds ? String(item.durationSeconds) : '');
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMedia) return;

    setIsSavingEdit(true);
    try {
      const tagsArray = editTags.split(',').map((t) => t.trim()).filter(Boolean);
      await cmsFetch(`/api/cms/media/${editingMedia.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          title: editTitle,
          altText: editAltText,
          caption: editCaption,
          description: editDescription,
          creditSource: editCreditSource,
          folder: editFolder,
          category: editCategory,
          tags: tagsArray,
          thumbnailUrl: editThumbnailUrl || null,
          subtitlesUrl: editSubtitlesUrl || null,
          transcript: editTranscript || null,
          durationSeconds: editDurationSeconds ? Number(editDurationSeconds) : null,
        }),
      });
      setEditingMedia(null);
      showNotice('success', 'Media metadata saved.');
      fetchMedia();
    } catch (err: any) {
      showNotice('error', err.message || 'Failed to update media item.');
    } finally {
      setIsSavingEdit(false);
    }
  };

  const handleCheckUsage = async (item: MediaItem) => {
    setUsageModal({ item, usedIn: item.usedIn || [], loading: true });
    try {
      const res = await cmsFetch(`/api/cms/media/${item.id}/usage`);
      setUsageModal({ item, usedIn: res.usedIn || [], loading: false });
    } catch (err: any) {
      setUsageModal(null);
      showNotice('error', err.message || 'Failed to check asset usage.');
    }
  };

  const handleAttemptDelete = async (item: MediaItem, force = false) => {
    try {
      const csrf = await getCsrfHeaders();
      const authToken = await getAuthToken();
      const headers: Record<string, string> = { ...csrf };
      if (authToken) headers['Authorization'] = `Bearer ${authToken}`;

      const res = await fetch(`/api/cms/media/${item.id}${force ? '?force=true' : ''}`, {
        method: 'DELETE',
        headers,
        credentials: 'include',
      });
      const data = await res.json().catch(() => ({}));

      if (res.status === 409 && data.requiresConfirmation) {
        setDeleteConfirmModal({
          item,
          usedIn: Array.isArray(data.usedIn) ? data.usedIn : [],
          message: data.error || 'This asset is currently referenced on live pages.',
        });
        return;
      }

      if (!res.ok) {
        throw new Error(data.error || `Delete failed (${res.status})`);
      }

      setDeleteConfirmModal(null);
      setMediaList((prev) => prev.filter((m) => m.id !== item.id));
      void loadStorageOverview(false);
      showNotice('success', `Deleted "${item.title}" from Media Library.`);
    } catch (err: any) {
      showNotice('error', err.message || 'Failed to delete media asset.');
    }
  };

  const handleOpenReplace = (item: MediaItem) => {
    setReplaceModal(item);
    setReplaceUrl(item.fileUrl);
    setReplaceFile(null);
    setReplaceUpdateRefs(true);
  };

  const handleSubmitReplace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!replaceModal) return;
    setIsReplacing(true);
    setReplaceProgressText('Preparing replacement...');
    try {
      let nextUrl = replaceUrl.trim();
      let mimeType = replaceModal.mimeType;
      let fileSize = replaceModal.fileSize;
      let filename = replaceModal.filename;
      let storageProvider = replaceModal.storageProvider;
      let publicId = replaceModal.publicId;

      const csrf = await getCsrfHeaders();
      const authToken = await getAuthToken();

      if (replaceFile) {
        const directRes = await uploadMediaAssetDirect({
          file: replaceFile,
          folder: `madecc/cms_media/${(replaceModal.folder || 'root').toLowerCase()}`,
          authToken,
          csrfHeaders: csrf,
          useCmsEndpoint: true,
          onProgress: (p) => {
            setReplaceProgressText(p.label);
          },
        });
        nextUrl = directRes.url;
        mimeType = directRes.mimeType;
        fileSize = directRes.fileSize;
        filename = directRes.filename;
        storageProvider = directRes.storageProvider;
        publicId = directRes.publicId;
      } else if (nextUrl && nextUrl !== replaceModal.fileUrl) {
        if (nextUrl.startsWith('/')) {
          setReplaceProgressText('Linking local project file path...');
          filename = nextUrl.split('/').pop() || filename;
          storageProvider = nextUrl.startsWith('/uploads/') ? 'local' : 'project_public';
          publicId =
            storageProvider === 'local' ? `local:${filename}` : `project_public:${nextUrl}`;
        } else {
          setReplaceProgressText('Ingesting & validating remote HTTPS URL...');
          const ingested = await ingestRemoteMediaUrl({
            url: nextUrl,
            folder: `madecc/cms_media/${(replaceModal.folder || 'root').toLowerCase()}`,
            authToken,
            csrfHeaders: csrf,
          });
          nextUrl = ingested.url;
          mimeType = ingested.mimeType;
          fileSize = ingested.fileSize;
          filename = ingested.filename;
          storageProvider = ingested.storageProvider;
          publicId = ingested.publicId;
        }
      }

      if (!nextUrl) throw new Error('Provide a replacement file or URL.');

      setReplaceProgressText('Updating references in Neon DB...');
      const res = await cmsFetch(`/api/cms/media/${replaceModal.id}/replace`, {
        method: 'POST',
        body: JSON.stringify({
          newFileUrl: nextUrl,
          filename,
          mimeType,
          fileSize,
          storageProvider,
          publicId,
          updateReferences: replaceUpdateRefs,
        }),
      });

      setReplaceModal(null);
      setReplaceProgressText('');
      showNotice(
        'success',
        `Asset replaced cleanly (${res.updatedRefsCount || 0} hero banner reference(s) updated).`
      );
      fetchMedia();
      void loadStorageOverview(false);
    } catch (err: any) {
      showNotice('error', err.message || 'Failed to replace asset.');
    } finally {
      setIsReplacing(false);
      setReplaceProgressText('');
    }
  };

  const displayedMedia = mediaList.filter((item) => {
    if (selectedFolder === 'All') return true;
    return (item.folder || 'Root').toLowerCase() === selectedFolder.toLowerCase();
  });

  const isVideoMode = selectedType === 'video';

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl p-6 shadow-xl text-slate-200" id="cms-media-library">
      {statusNotice && (
        <div
          className={`mb-4 p-3 rounded-lg border text-xs flex items-center justify-between ${
            statusNotice.type === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
              : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
          }`}
        >
          <span>{statusNotice.text}</span>
          <button onClick={() => setStatusNotice(null)} className="opacity-70 hover:opacity-100">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-slate-800">
        <div>
          <h2 className="text-xl font-bold text-white flex items-center gap-2.5">
            <Film className="w-5 h-5 text-amber-500" />
            {isVideoMode ? 'Video Library (Reels, Subtitles & Transcripts)' : 'Central Media & Video Library'}
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            {isVideoMode
              ? 'Manage project videos, poster thumbnails, WebVTT subtitles, transcripts, and durations stored in Neon DB.'
              : 'Store, check page usage, replace assets safely, and organize photos, videos, blueprints, and branding assets.'}
          </p>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={() => {
              fetchMedia();
              void loadStorageOverview(true);
            }}
            className="p-2.5 bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white rounded-lg transition-colors border border-slate-700"
            title="Refresh Media & Storage Telemetry"
          >
            <RefreshCw className={`w-4 h-4 ${loading || storageOverviewLoading ? 'animate-spin text-amber-500' : ''}`} />
          </button>

          <button
            onClick={() => setShowUploadModal(true)}
            className="flex items-center gap-2 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold px-4 py-2.5 rounded-lg text-sm transition-all shadow-md shadow-amber-500/10"
            id="cms-upload-media-btn"
          >
            <Upload className="w-4 h-4" /> Upload New Asset
          </button>
        </div>
      </div>

      {/* View Mode Switcher (Media Assets / Project Folders / Media Delivery Health / Storage Overview) */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-4 pb-1">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            id="media-tab-assets"
            onClick={() => setLibraryViewTab('assets')}
            className={`px-3.5 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors border ${
              libraryViewTab === 'assets'
                ? 'bg-amber-500 text-slate-950 border-amber-400 shadow'
                : 'bg-slate-950 text-slate-300 border-slate-800 hover:border-slate-700'
            }`}
          >
            <ImageIcon className="w-3.5 h-3.5" />
            Media Assets ({mediaList.length})
          </button>
          <button
            type="button"
            id="media-tab-project-folders"
            onClick={() => setLibraryViewTab('project_folders')}
            className={`px-3.5 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors border ${
              libraryViewTab === 'project_folders'
                ? 'bg-amber-500 text-slate-950 border-amber-400 shadow'
                : 'bg-slate-950 text-slate-300 border-slate-800 hover:border-slate-700'
            }`}
          >
            <FolderOpen className="w-3.5 h-3.5" />
            Project Folders (public/, assets/, images/)
            {projectAssetsTotal > 0 && (
              <span className="ml-0.5 px-1.5 py-0.5 rounded bg-slate-900/60 text-[10px] font-mono">
                {projectAssetsTotal}
              </span>
            )}
          </button>
          {!isPickerMode && (
            <>
              <button
                type="button"
                id="media-tab-health"
                onClick={() => {
                  setLibraryViewTab('health');
                  if (!healthReport && !healthLoading) void loadMediaHealth();
                }}
                className={`px-3.5 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors border ${
                  libraryViewTab === 'health'
                    ? 'bg-amber-500 text-slate-950 border-amber-400 shadow'
                    : 'bg-slate-950 text-slate-300 border-slate-800 hover:border-slate-700'
                }`}
              >
                <Activity className="w-3.5 h-3.5" />
                Media Delivery Health
                {healthReport && healthReport.summary.atRiskCount > 0 && (
                  <span className="ml-1 px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 border border-rose-500/40 text-[10px]">
                    {healthReport.summary.atRiskCount} risk
                  </span>
                )}
              </button>
              <button
                type="button"
                id="media-tab-storage"
                onClick={() => {
                  setLibraryViewTab('storage');
                  setStorageDetailsOpen(true);
                }}
                className={`px-3.5 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors border ${
                  libraryViewTab === 'storage'
                    ? 'bg-amber-500 text-slate-950 border-amber-400 shadow'
                    : 'bg-slate-950 text-slate-300 border-slate-800 hover:border-slate-700'
                }`}
              >
                <HardDrive className="w-3.5 h-3.5" />
                Storage Overview (200 GB)
              </button>
            </>
          )}
        </div>
        {!isPickerMode && healthReport && (
          <div className="text-[11px] text-slate-400 font-mono">
            Audited {healthReport.summary.totalUniqueUrls} unique URLs across {healthReport.summary.totalReferences} references
          </div>
        )}
      </div>

      {/* Project Folders Local Media Browser (public/, public/assets/, public/images/, public/videos/, public/screenshots/, uploads/) */}
      {libraryViewTab === 'project_folders' && (
        <div className="mt-4 rounded-xl bg-slate-950/80 border border-slate-800 p-4 space-y-4" id="madecc-project-folders-browser">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <FolderOpen className="w-4 h-4 text-amber-500" />
                Local Project Folders Browser (VS Code / Repository Media)
              </h3>
              <p className="text-[11px] text-slate-400 mt-0.5">
                Automatically scans <span className="font-mono text-slate-200">public/images</span>,{' '}
                <span className="font-mono text-slate-200">public/videos</span>,{' '}
                <span className="font-mono text-slate-200">public/assets</span>,{' '}
                <span className="font-mono text-slate-200">public/screenshots</span>, and{' '}
                <span className="font-mono text-slate-200">uploads/</span> on disk so you can browse, register metadata, or sync portable root-relative paths into PostgreSQL.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-mono text-slate-400">
                {projectAssetsTotal} scanned · {projectRegisteredCount} in DB
              </span>
              <button
                type="button"
                onClick={() => {
                  void loadProjectAssets();
                  void loadRootSyncPreview();
                }}
                disabled={projectAssetsLoading || rootSyncLoading}
                className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs text-slate-200 flex items-center gap-1.5"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${projectAssetsLoading || rootSyncLoading ? 'animate-spin text-amber-400' : ''}`} />
                Rescan Folders
              </button>
              <button
                type="button"
                onClick={() => void handleApplyRootMediaSync()}
                disabled={rootSyncApplying || rootSyncLoading}
                className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-slate-950 font-bold text-xs flex items-center gap-1.5"
              >
                <Database className={`w-3.5 h-3.5 ${rootSyncApplying ? 'animate-pulse' : ''}`} />
                {rootSyncApplying ? 'Syncing to PostgreSQL...' : 'Sync Root Media to PostgreSQL'}
              </button>
            </div>
          </div>

          {rootSyncReport && (
            <div
              className={`rounded-lg border p-3 text-xs space-y-2 ${
                !rootSyncReport.databaseConnected
                  ? 'bg-red-950/30 border-red-800/60 text-red-200'
                  : rootSyncReport.changes.length > 0
                    ? 'bg-amber-950/25 border-amber-700/50 text-amber-100'
                    : 'bg-emerald-950/25 border-emerald-800/50 text-emerald-200'
              }`}
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-semibold">
                  <Database className="w-4 h-4 shrink-0" />
                  <span>{rootSyncReport.message}</span>
                </div>
                {rootSyncReport.databaseConnected && (
                  <span className="text-[11px] font-mono opacity-80 shrink-0">
                    {rootSyncReport.dryRun
                      ? `${rootSyncReport.totalUpdated} pending DB updates · ${rootSyncReport.mediaLibraryNewlyRegistered} unregistered`
                      : `${rootSyncReport.totalUpdated} DB updates applied`}
                  </span>
                )}
              </div>
              {rootSyncReport.changes.length > 0 && (
                <div className="max-h-32 overflow-y-auto bg-slate-950/60 rounded border border-slate-800/80 p-2 space-y-1 font-mono text-[11px]">
                  {rootSyncReport.changes.slice(0, 12).map((ch, idx) => (
                    <div key={`${ch.table}-${ch.recordId}-${ch.field}-${idx}`} className="truncate text-slate-300">
                      <span className="text-amber-400">{ch.table}</span> ({ch.recordLabel}) · {ch.field} →{' '}
                      <span className="text-emerald-400">{ch.nextValue}</span>
                    </div>
                  ))}
                  {rootSyncReport.changes.length > 12 && (
                    <div className="text-slate-400">
                      ...and {rootSyncReport.changes.length - 12} more pending updates across content tables.
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
            <div className="sm:col-span-6 relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Filter by filename, folder, or /path..."
                value={projectSearch}
                onChange={(e) => setProjectSearch(e.target.value)}
                className="w-full bg-slate-900 border border-slate-800 rounded-lg pl-9 pr-4 py-2 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-amber-500/70"
              />
            </div>
            <div className="sm:col-span-3">
              <select
                value={projectFolderFilter}
                onChange={(e) => setProjectFolderFilter(e.target.value)}
                className="w-full bg-slate-900 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-amber-500/70"
              >
                <option value="ALL">All Scanned Folders ({projectAssetsTotal})</option>
                {projectFolders.map((f) => (
                  <option key={f.folder} value={f.folder}>
                    {f.folder} ({f.count})
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-3">
              <select
                value={projectTypeFilter}
                onChange={(e) => setProjectTypeFilter(e.target.value)}
                className="w-full bg-slate-900 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-amber-500/70"
              >
                <option value="all">All Asset Types</option>
                <option value="image">Images &amp; Logos</option>
                <option value="video">Videos</option>
                <option value="document">Documents &amp; Archives</option>
              </select>
            </div>
          </div>

          {projectFolders.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setProjectFolderFilter('ALL')}
                className={`px-2.5 py-1 rounded-md text-[11px] font-mono border transition-colors ${
                  projectFolderFilter === 'ALL'
                    ? 'bg-amber-500 text-slate-950 border-amber-400 font-bold'
                    : 'bg-slate-900 text-slate-300 border-slate-800 hover:border-slate-700'
                }`}
              >
                ALL ({projectAssetsTotal})
              </button>
              {projectFolders.map((f) => (
                <button
                  key={f.folder}
                  type="button"
                  onClick={() => setProjectFolderFilter(f.folder)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-mono border transition-colors ${
                    projectFolderFilter === f.folder
                      ? 'bg-amber-500 text-slate-950 border-amber-400 font-bold'
                      : 'bg-slate-900 text-slate-300 border-slate-800 hover:border-slate-700'
                  }`}
                >
                  {f.folder} ({f.count})
                </button>
              ))}
            </div>
          )}

          {projectAssetsLoading ? (
            <div className="py-16 text-center">
              <div className="w-8 h-8 border-4 border-slate-800 border-t-amber-500 rounded-full animate-spin mx-auto mb-2" />
              <p className="text-xs font-mono text-slate-400">Scanning project media directories on disk...</p>
            </div>
          ) : projectAssets.length === 0 ? (
            <div className="py-14 text-center border border-dashed border-slate-800 rounded-xl bg-slate-900/40">
              <FolderOpen className="w-10 h-10 text-slate-600 mx-auto mb-2" />
              <p className="text-xs text-slate-300 font-semibold">No matching project files found in local folders.</p>
              <p className="text-[11px] text-slate-500 mt-1">
                Place images, videos, or documents inside <span className="font-mono">public/images/</span> or <span className="font-mono">public/assets/</span> and click Rescan Folders.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
              {projectAssets.map((asset) => {
                const isVideoAsset = asset.fileType === 'video';
                const isImageAsset = asset.fileType === 'image' || asset.fileType === 'logo';
                return (
                  <div
                    key={asset.relativePath}
                    className="bg-slate-900 border border-slate-800 hover:border-amber-500/50 rounded-xl overflow-hidden flex flex-col justify-between transition-all"
                  >
                    <div className="relative aspect-video bg-slate-950 flex items-center justify-center overflow-hidden">
                      {isVideoAsset ? (
                        <div className="relative w-full h-full flex items-center justify-center bg-slate-950">
                          <video src={asset.fileUrl} className="w-full h-full object-cover" preload="metadata" muted />
                          <button
                            type="button"
                            onClick={() => setPreviewVideoUrl(asset.fileUrl)}
                            className="absolute w-9 h-9 rounded-full bg-amber-500 text-slate-950 flex items-center justify-center shadow-lg hover:scale-110 transition-transform"
                            title="Preview Project Video"
                          >
                            <Play className="w-4 h-4 fill-current ml-0.5" />
                          </button>
                        </div>
                      ) : isImageAsset ? (
                        <img
                          src={asset.fileUrl}
                          alt={asset.mediaLibraryItem?.altText || asset.filename}
                          className="w-full h-full object-cover"
                          loading="lazy"
                        />
                      ) : (
                        <div className="flex flex-col items-center justify-center gap-1 p-3 text-center">
                          <FileText className="w-7 h-7 text-sky-400" />
                          <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-800 text-slate-300">
                            {asset.mimeType}
                          </span>
                        </div>
                      )}
                      <span
                        className={`absolute top-2 left-2 px-1.5 py-0.5 rounded text-[9px] font-mono font-bold border ${
                          asset.isRegistered
                            ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                            : 'bg-sky-500/20 text-sky-300 border-sky-500/40'
                        }`}
                      >
                        {asset.isRegistered ? 'IN LIBRARY' : 'PROJECT FILE'}
                      </span>
                      <span className="absolute top-2 right-2 px-1.5 py-0.5 rounded bg-slate-950/85 border border-slate-700 text-[9px] font-mono text-slate-300">
                        {formatBytes(asset.fileSize)}
                      </span>
                    </div>

                    <div className="p-3 space-y-2 flex-1 flex flex-col justify-between">
                      <div>
                        <div className="text-xs font-bold text-white truncate" title={asset.mediaLibraryItem?.title || asset.filename}>
                          {asset.mediaLibraryItem?.title || asset.filename}
                        </div>
                        <div className="text-[10px] font-mono text-amber-300/90 truncate mt-0.5" title={asset.fileUrl}>
                          {asset.fileUrl}
                        </div>
                        <div className="text-[10px] font-mono text-slate-500 truncate">
                          {asset.folder}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-800/80">
                        {isPickerMode && (
                          <button
                            type="button"
                            disabled={quickUsingUrl === asset.fileUrl}
                            onClick={() => void handleUseProjectAssetDirectly(asset)}
                            className="w-full py-1.5 rounded bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-[11px] flex items-center justify-center gap-1 disabled:opacity-50"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            {quickUsingUrl === asset.fileUrl ? 'Importing...' : 'Use Asset'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard.writeText(asset.fileUrl);
                            setCopiedProjectUrl(asset.fileUrl);
                            setTimeout(() => setCopiedProjectUrl(null), 1800);
                          }}
                          className="flex-1 py-1 px-2 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[10px] font-medium flex items-center justify-center gap-1"
                          title="Copy portable root-relative path"
                        >
                          {copiedProjectUrl === asset.fileUrl ? (
                            <>
                              <Check className="w-3 h-3 text-emerald-400" /> Copied
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" /> Copy Path
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleOpenImportProjectAsset(asset)}
                          className="flex-1 py-1 px-2 rounded bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 text-[10px] font-semibold flex items-center justify-center gap-1"
                        >
                          <Plus className="w-3 h-3" /> {asset.isRegistered ? 'Edit / Sync' : 'Add to Library'}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Media Delivery Health Console Tab */}
      {!isPickerMode && libraryViewTab === 'health' && (
        <div className="mt-4 rounded-xl bg-slate-950/80 border border-slate-800 p-4 space-y-4" id="madecc-media-health-console">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Activity className="w-4 h-4 text-amber-500" />
                Production Media Delivery Health Audit (Dev → Netlify Parity)
              </h3>
              <p className="text-[11px] text-slate-400 mt-0.5">
                Read-only inventory across Neon PostgreSQL tables (Hero Banners, Projects, Blog, Team, Bookshop, Documents, Media Library). Flags localhost leaks, ephemeral /uploads/ paths, HTML share links, and HTTP 4xx/5xx failures without deleting any records.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={loadMediaHealth}
                disabled={healthLoading || healthProbing}
                className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs text-slate-200 flex items-center gap-1.5 disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${healthLoading ? 'animate-spin text-amber-400' : ''}`} />
                Re-Scan DB
              </button>
              <button
                type="button"
                id="verify-live-media-urls-btn"
                onClick={() => handleRunLiveMediaVerification(false)}
                disabled={healthProbing || healthLoading}
                className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs flex items-center gap-1.5 disabled:opacity-50"
              >
                <ShieldCheck className={`w-3.5 h-3.5 ${healthProbing ? 'animate-pulse' : ''}`} />
                {healthProbing ? 'Probing Live URLs...' : 'Verify Live URLs (HEAD/GET)'}
              </button>
            </div>
          </div>

          {healthReport ? (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 text-xs tabular-nums">
                <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800">
                  <div className="text-[10px] uppercase text-slate-400">Unique URLs</div>
                  <div className="text-lg font-bold text-white">{healthReport.summary.totalUniqueUrls}</div>
                </div>
                <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800">
                  <div className="text-[10px] uppercase text-slate-400">Cloud / CDN OK</div>
                  <div className="text-lg font-bold text-emerald-400">{healthReport.summary.healthyCount}</div>
                </div>
                <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800">
                  <div className="text-[10px] uppercase text-slate-400">At Risk (Static)</div>
                  <div className={`text-lg font-bold ${healthReport.summary.atRiskCount > 0 ? 'text-amber-400' : 'text-emerald-400'}`}>
                    {healthReport.summary.atRiskCount}
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800">
                  <div className="text-[10px] uppercase text-slate-400">HTML Share Links</div>
                  <div className={`text-lg font-bold ${healthReport.summary.htmlShareUrlCount > 0 ? 'text-amber-400' : 'text-slate-300'}`}>
                    {healthReport.summary.htmlShareUrlCount}
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800">
                  <div className="text-[10px] uppercase text-slate-400">Localhost / Ephemeral</div>
                  <div className={`text-lg font-bold ${healthReport.summary.localhostLeakCount + healthReport.summary.ephemeralUploadCount > 0 ? 'text-rose-400' : 'text-slate-300'}`}>
                    {healthReport.summary.localhostLeakCount + healthReport.summary.ephemeralUploadCount}
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800">
                  <div className="text-[10px] uppercase text-slate-400">Live Probe</div>
                  <div className="text-sm font-bold text-white mt-0.5">
                    <span className="text-emerald-400">{healthReport.summary.liveVerifiedOkCount} OK</span>
                    {' / '}
                    <span className={healthReport.summary.liveVerifiedBrokenCount > 0 ? 'text-rose-400' : 'text-slate-400'}>
                      {healthReport.summary.liveVerifiedBrokenCount} ERR
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    { id: 'all', label: `All URLs (${healthReport.entries.length})` },
                    { id: 'at_risk', label: `At-Risk / Warnings (${healthReport.summary.atRiskCount})` },
                    {
                      id: 'live_broken',
                      label: `Live Probe Issues (${
                        healthReport.entries.filter(
                          (e) => e.liveProbe && e.liveProbe.status !== 'healthy' && e.liveProbe.status !== 'healthy_local'
                        ).length
                      })`,
                    },
                    { id: 'ok', label: `CDN Healthy (${healthReport.summary.healthyCount})` },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setHealthFilter(f.id)}
                    className={`px-2.5 py-1 rounded text-[11px] font-semibold border ${
                      healthFilter === f.id
                        ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                        : 'bg-slate-900 text-slate-400 border-slate-800 hover:text-white'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              <div className="space-y-2 max-h-[520px] overflow-y-auto pr-1">
                {healthReport.entries
                  .filter((entry) => {
                    if (healthFilter === 'at_risk') return entry.staticStatus !== 'ok_remote';
                    if (healthFilter === 'ok') return entry.staticStatus === 'ok_remote';
                    if (healthFilter === 'live_broken') {
                      return Boolean(
                        entry.liveProbe &&
                          entry.liveProbe.status !== 'healthy' &&
                          entry.liveProbe.status !== 'healthy_local'
                      );
                    }
                    return true;
                  })
                  .map((entry, idx) => {
                    const matchedMediaItem = entry.mediaLibraryId
                      ? mediaList.find((m) => m.id === entry.mediaLibraryId) || null
                      : null;
                    const isHealthy = entry.staticStatus === 'ok_remote';
                    return (
                      <div
                        key={`${entry.url}-${idx}`}
                        className="p-3 rounded-lg bg-slate-900 border border-slate-800 space-y-2 text-xs"
                      >
                        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={`px-2 py-0.5 rounded font-mono text-[10px] font-bold uppercase ${
                                  isHealthy
                                    ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                                    : entry.staticStatus.startsWith('risk_')
                                      ? 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
                                      : 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                                }`}
                              >
                                {entry.staticStatus.replace(/_/g, ' ')}
                              </span>
                              <span className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 font-mono text-[10px]">
                                {entry.provider} · {entry.expectedKind}
                              </span>
                              {entry.liveProbe && (
                                <span
                                  className={`px-2 py-0.5 rounded font-mono text-[10px] ${
                                    entry.liveProbe.status === 'healthy' || entry.liveProbe.status === 'healthy_local'
                                      ? 'bg-emerald-500/20 text-emerald-300'
                                      : 'bg-rose-500/20 text-rose-300'
                                  }`}
                                >
                                  LIVE: {entry.liveProbe.httpStatus || entry.liveProbe.status} ({entry.liveProbe.latencyMs}ms)
                                </span>
                              )}
                            </div>
                            <div className="font-mono text-[11px] text-slate-200 break-all">{entry.url}</div>
                            <p className="text-[11px] text-slate-400">
                              {entry.liveProbe ? entry.liveProbe.message : entry.staticReason}
                            </p>
                            <div className="flex flex-wrap gap-1.5 pt-0.5">
                              {entry.references.slice(0, 6).map((ref, rIdx) => (
                                <span
                                  key={`${ref.table}-${ref.recordId}-${rIdx}`}
                                  className="px-2 py-0.5 rounded bg-slate-950 border border-slate-800 text-[10px] text-slate-300"
                                >
                                  {ref.label}: <strong>{ref.recordTitle}</strong> ({ref.field})
                                </span>
                              ))}
                              {entry.references.length > 6 && (
                                <span className="text-[10px] text-slate-500">
                                  +{entry.references.length - 6} more reference(s)
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                navigator.clipboard.writeText(entry.url);
                                showNotice('success', 'Copied URL to clipboard.');
                              }}
                              className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] flex items-center gap-1"
                            >
                              <Copy className="w-3 h-3" /> Copy
                            </button>
                            {matchedMediaItem && (
                              <button
                                type="button"
                                onClick={() => handleOpenReplace(matchedMediaItem)}
                                className="px-2 py-1 rounded bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-300 text-[11px] flex items-center gap-1"
                              >
                                <Replace className="w-3 h-3" /> Replace
                              </button>
                            )}
                            {entry.url.startsWith('http') && (
                              <a
                                href={entry.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="p-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300"
                                title="Open URL in new tab"
                              >
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
              </div>
            </>
          ) : (
            <p className="text-xs text-slate-400">
              {healthLoading ? 'Scanning Neon PostgreSQL media references...' : 'Click Re-Scan DB to inspect media delivery health.'}
            </p>
          )}
        </div>
      )}

      {/* Integrated 200 GB Real-Time Storage Capacity Overview (Existing MADECC Media Library) */}
      {!isPickerMode && (libraryViewTab === 'storage' || libraryViewTab === 'assets') && (
        <div className="mt-4 rounded-xl bg-slate-950/80 border border-slate-800 p-4 space-y-3" id="madecc-storage-overview">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-white flex flex-wrap items-center gap-2">
                <HardDrive className="w-4 h-4 text-amber-500" />
                Storage Overview — 200 GB MADECC-Owned Allocation
                <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">
                  10 GB → 200 GB (+190 GB)
                </span>
                <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                  MADECC-Owned · Self-Hosted Only
                </span>
              </h3>
              <p className="text-[11px] text-slate-400 mt-0.5">
                Preferred fallback order: <span className="text-slate-200 font-medium">1. Cloudinary</span> →{' '}
                <span className="text-slate-200 font-medium">2. Supabase Storage</span> →{' '}
                <span className="text-amber-300 font-medium">3. MADECC-Owned Media Library (200 GB usable quota)</span>
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => loadStorageOverview(true)}
                disabled={storageOverviewLoading}
                className="text-[11px] px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 flex items-center gap-1.5"
              >
                <RefreshCw className={`w-3 h-3 ${storageOverviewLoading ? 'animate-spin text-amber-400' : ''}`} />
                Sync Telemetry
              </button>
              <button
                type="button"
                onClick={() => setStorageDetailsOpen((v) => !v)}
                className="text-[11px] px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 flex items-center gap-1.5"
              >
                {storageDetailsOpen ? (
                  <>
                    <ChevronUp className="w-3.5 h-3.5" /> Hide Breakdowns
                  </>
                ) : (
                  <>
                    <ChevronDown className="w-3.5 h-3.5" /> View Breakdowns &amp; Logs
                  </>
                )}
              </button>
            </div>
          </div>

          {storageOverview ? (
            <>
              {/* Threshold Alert Banner (70 / 80 / 90 / 95 / 100%) */}
              {storageOverview.madeccLibrary.alert.level !== 'NORMAL' && (
                <div
                  className={`p-3 rounded-lg border text-xs flex items-start gap-2.5 ${
                    storageOverview.madeccLibrary.alert.level === 'FULL' ||
                    storageOverview.madeccLibrary.alert.level === 'CRITICAL'
                      ? 'bg-rose-500/15 border-rose-500/40 text-rose-200'
                      : storageOverview.madeccLibrary.alert.level === 'HIGH_WARNING'
                        ? 'bg-orange-500/15 border-orange-500/40 text-orange-200'
                        : storageOverview.madeccLibrary.alert.level === 'WARNING'
                          ? 'bg-amber-500/15 border-amber-500/40 text-amber-200'
                          : 'bg-sky-500/15 border-sky-500/40 text-sky-200'
                  }`}
                >
                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                  <div className="flex-1">
                    <div className="font-bold">{storageOverview.madeccLibrary.alert.label}</div>
                    <p className="text-[11px] opacity-90 mt-0.5">{storageOverview.madeccLibrary.alert.message}</p>
                  </div>
                </div>
              )}

              {/* Honest Physical Backend Provisioning Notice (never hides unprovisioned external storage) */}
              {storageOverview.madeccLibrary.backend.provisioningRequired && (
                <div className="p-2.5 rounded-lg border border-amber-500/30 bg-amber-500/10 text-[11px] text-amber-200 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 text-amber-400 mt-0.5" />
                  <div>
                    <span className="font-semibold text-amber-300">Physical Storage Verification Notice: </span>
                    {storageOverview.madeccLibrary.backend.statusNote}
                  </div>
                </div>
              )}

              {/* 3 Distinct Provider Capacity Cards (Zero double-counting across providers) */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 tabular-nums">
                {/* Card 1: MADECC-Owned Media Library 200 GB Allocation */}
                <div className="rounded-lg bg-slate-900 border border-slate-800 p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-white flex items-center gap-1.5">
                      <HardDrive className="w-3.5 h-3.5 text-amber-400" />
                      MADECC-Owned Library (Tier 3)
                    </span>
                    <span
                      className={`text-[10px] font-mono px-1.5 py-0.5 rounded border ${
                        storageOverview.madeccLibrary.alert.uploadsBlocked
                          ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                          : storageOverview.madeccLibrary.backend.meetsFull200GbUsable
                            ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                            : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                      }`}
                    >
                      {storageOverview.madeccLibrary.alert.uploadsBlocked
                        ? 'FULL (100%)'
                        : storageOverview.madeccLibrary.backend.meetsFull200GbUsable
                          ? '200 GB Verified'
                          : storageOverview.madeccLibrary.backend.mode === 'ephemeral_blocked'
                            ? 'Server Required'
                            : 'Quota Set · Needs Disk'}
                    </span>
                  </div>
                  <div className="flex items-baseline justify-between text-xs">
                    <span className="text-white font-bold">
                      {formatBytes(storageOverview.madeccLibrary.usedBytes)}{' '}
                      <span className="text-slate-400 font-normal">
                        / {formatBytes(storageOverview.madeccLibrary.allocatedQuotaBytes)}
                      </span>
                    </span>
                    <span className="font-mono text-[11px] text-amber-300">
                      {storageOverview.madeccLibrary.usagePercent.toFixed(2)}%
                    </span>
                  </div>
                  <progress
                    value={Math.min(100, storageOverview.madeccLibrary.usagePercent)}
                    max={100}
                    aria-label="MADECC Media Library 200 GB usage"
                    className={`w-full h-2 rounded-full overflow-hidden [&::-webkit-progress-bar]:bg-slate-800 ${
                      storageOverview.madeccLibrary.usagePercent >= 95
                        ? '[&::-webkit-progress-value]:bg-rose-500 [&::-moz-progress-bar]:bg-rose-500'
                        : storageOverview.madeccLibrary.usagePercent >= 90
                          ? '[&::-webkit-progress-value]:bg-orange-500 [&::-moz-progress-bar]:bg-orange-500'
                          : storageOverview.madeccLibrary.usagePercent >= 80
                            ? '[&::-webkit-progress-value]:bg-amber-500 [&::-moz-progress-bar]:bg-amber-500'
                            : '[&::-webkit-progress-value]:bg-emerald-500 [&::-moz-progress-bar]:bg-emerald-500'
                    }`}
                  />
                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span>Remaining: {formatBytes(storageOverview.madeccLibrary.remainingBytes)}</span>
                    <span>{storageOverview.madeccLibrary.fileCount} file(s)</span>
                  </div>
                  <div className="text-[10px] text-slate-400 space-y-0.5">
                    <div className="truncate" title={storageOverview.madeccLibrary.backend.locationLabel}>
                      Node: {storageOverview.madeccLibrary.backend.label}
                    </div>
                    {storageOverview.madeccLibrary.backend.physicalTotalBytes !== null && (
                      <div>
                        Physical: {formatBytes(storageOverview.madeccLibrary.backend.physicalTotalBytes)} · Usable after{' '}
                        {formatBytes(storageOverview.madeccLibrary.backend.fsOverheadReserveBytes)} reserve:{' '}
                        <strong className={storageOverview.madeccLibrary.backend.meetsFull200GbUsable ? 'text-emerald-300' : 'text-amber-300'}>
                          {storageOverview.madeccLibrary.backend.usableCapacityAfterOverheadBytes !== null
                            ? formatBytes(storageOverview.madeccLibrary.backend.usableCapacityAfterOverheadBytes)
                            : '0 B'}
                        </strong>
                        {storageOverview.madeccLibrary.backend.missingPhysicalBytesFor200Gb > 0 && (
                          <span className="text-amber-400">
                            {' '}({formatBytes(storageOverview.madeccLibrary.backend.missingPhysicalBytesFor200Gb)} short)
                          </span>
                        )}
                      </div>
                    )}
                    <div className="text-slate-500">
                      Backups (separate from 200 GB):{' '}
                      {storageOverview.madeccLibrary.backend.backup.separateFromLibrary
                        ? `${formatBytes(storageOverview.backups.totalBackupBytesSeparate)} (${storageOverview.backups.runsCount} snapshot(s))`
                        : 'Not mounted yet'}
                    </div>
                  </div>
                </div>

                {/* Card 2: Cloudinary Primary CDN */}
                <div className="rounded-lg bg-slate-900 border border-slate-800 p-3 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-white flex items-center gap-1.5">
                      <Cloud className="w-3.5 h-3.5 text-sky-400" />
                      Cloudinary CDN (Tier 1)
                    </span>
                    <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30">
                      {storageOverview.providers.cloudinary.configured
                        ? storageOverview.providers.cloudinary.plan
                        : 'Unconfigured'}
                    </span>
                  </div>
                  <div className="text-xs text-slate-200">
                    Library assets:{' '}
                    <strong className="text-white">
                      {formatBytes(storageOverview.providers.cloudinary.libraryBytes)}
                    </strong>{' '}
                    <span className="text-slate-400">
                      ({storageOverview.providers.cloudinary.libraryFileCount} files)
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Account total:{' '}
                    {storageOverview.providers.cloudinary.accountStorageUsageBytes !== null
                      ? formatBytes(storageOverview.providers.cloudinary.accountStorageUsageBytes)
                      : 'Unavailable'}
                    {storageOverview.providers.cloudinary.creditsUsagePercent !== null
                      ? ` · ${storageOverview.providers.cloudinary.creditsUsagePercent.toFixed(1)}% credits`
                      : ''}
                  </div>
                  <div className="text-[10px] text-slate-500">
                    Single-file cap: {formatBytes(storageOverview.providers.cloudinary.imageMaxBytes)} img/doc ·{' '}
                    {formatBytes(storageOverview.providers.cloudinary.videoMaxBytes)} video
                  </div>
                </div>

                {/* Card 3: Supabase Secondary Storage */}
                <div className="rounded-lg bg-slate-900 border border-slate-800 p-3 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-white flex items-center gap-1.5">
                      <Database className="w-3.5 h-3.5 text-emerald-400" />
                      Supabase Storage (Tier 2)
                    </span>
                    <span
                      className={`text-[10px] font-mono px-1.5 py-0.5 rounded border ${
                        storageOverview.providers.supabase.probeStatus === 'verified'
                          ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                          : storageOverview.providers.supabase.configured
                            ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                            : 'bg-slate-800 text-slate-400 border-slate-700'
                      }`}
                    >
                      {storageOverview.providers.supabase.probeStatus === 'verified'
                        ? 'Live'
                        : storageOverview.providers.supabase.configured
                          ? 'Probe Error'
                          : 'Unconfigured'}
                    </span>
                  </div>
                  <div className="text-xs text-slate-200">
                    Library assets:{' '}
                    <strong className="text-white">
                      {formatBytes(storageOverview.providers.supabase.libraryBytes)}
                    </strong>{' '}
                    <span className="text-slate-400">
                      ({storageOverview.providers.supabase.libraryFileCount} files)
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-400 truncate" title={storageOverview.providers.supabase.probeError || ''}>
                    Bucket: {storageOverview.providers.supabase.bucketName || '—'}
                    {storageOverview.providers.supabase.probeError
                      ? ` (${storageOverview.providers.supabase.probeError})`
                      : ''}
                  </div>
                  <div className="text-[10px] text-slate-500">
                    Max single file:{' '}
                    {storageOverview.providers.supabase.effectiveMaxBytes > 0
                      ? formatBytes(storageOverview.providers.supabase.effectiveMaxBytes)
                      : 'Unavailable'}
                  </div>
                </div>
              </div>

              {/* Quick KPI Totals Strip */}
              <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[11px] text-slate-400 pt-1 border-t border-slate-800/80 tabular-nums">
                <span>
                  Active Files: <strong className="text-white">{storageOverview.totals.totalActiveFiles}</strong>
                </span>
                <span>
                  Managed Footprint:{' '}
                  <strong className="text-white">
                    {formatBytes(storageOverview.totals.totalManagedCloudAndLibraryBytes)}
                  </strong>
                </span>
                <span>
                  External HTTPS Refs:{' '}
                  <strong className="text-slate-200">
                    {storageOverview.providers.externalUrl.libraryFileCount} (
                    {formatBytes(storageOverview.providers.externalUrl.libraryBytes)})
                  </strong>
                </span>
                <span>
                  Private: <strong className="text-slate-200">{storageOverview.totals.privateFilesCount}</strong>
                </span>
                <span>
                  SHA-256 Verified: <strong className="text-emerald-300">{storageOverview.totals.checksumVerifiedCount}</strong>
                </span>
                <span>
                  Fallbacks: <strong className="text-amber-300">{storageOverview.totals.fallbackUploadsCount}</strong>
                </span>
                <span>
                  Failed:{' '}
                  <strong
                    className={
                      storageOverview.totals.failedUploadsCount > 0 ? 'text-rose-400' : 'text-emerald-400'
                    }
                  >
                    {storageOverview.totals.failedUploadsCount}
                  </strong>
                </span>
                <span className="text-[10px] text-slate-500 ml-auto">
                  Alerts at {storageOverview.thresholds.monitoring}% / {storageOverview.thresholds.warning}% /{' '}
                  {storageOverview.thresholds.high}% / {storageOverview.thresholds.critical}% /{' '}
                  {storageOverview.thresholds.full}%
                </span>
              </div>

              {/* Expandable Detailed Breakdowns, Recent Uploads, Failed Uploads, Alert Audit Log, Backups & Access Logs */}
              {storageDetailsOpen && (
                <div className="pt-3 border-t border-slate-800 space-y-3">
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        { id: 'provider', label: 'By Provider' },
                        { id: 'file_type', label: 'By File Type' },
                        { id: 'category', label: 'By Category' },
                        { id: 'recent', label: `Recent Uploads (${storageOverview.recentUploads.length})` },
                        { id: 'failed', label: `Failed Uploads (${storageOverview.failedUploads.length})` },
                        { id: 'alerts', label: `Alerts (${storageOverview.alerts.length})` },
                        { id: 'backups', label: `Backups & Recovery (${storageOverview.backups.runsCount})` },
                        { id: 'access_logs', label: `Access Logs (${storageOverview.accessLogs.length})` },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setStorageDetailTab(tab.id)}
                        className={`px-2.5 py-1 rounded text-[11px] font-semibold transition-colors ${
                          storageDetailTab === tab.id
                            ? 'bg-amber-500 text-slate-950'
                            : 'bg-slate-900 text-slate-300 hover:bg-slate-800 border border-slate-800'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>

                  {storageDetailTab === 'provider' && (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs tabular-nums">
                        <thead className="text-[10px] uppercase text-slate-400 border-b border-slate-800">
                          <tr>
                            <th className="py-1.5 pr-3">Storage Provider</th>
                            <th className="py-1.5 px-3">Files</th>
                            <th className="py-1.5 px-3">Tracked Size</th>
                            <th className="py-1.5 px-3">Share</th>
                            <th className="py-1.5 pl-3">Counts vs 200 GB</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/60">
                          {storageOverview.breakdownByProvider.map((row) => (
                            <tr key={row.provider}>
                              <td className="py-2 pr-3 font-medium text-slate-200">{row.label}</td>
                              <td className="py-2 px-3 text-slate-300">{row.fileCount}</td>
                              <td className="py-2 px-3 text-white font-semibold">{formatBytes(row.bytes)}</td>
                              <td className="py-2 px-3 text-slate-400">{row.sharePercent.toFixed(1)}%</td>
                              <td className="py-2 pl-3">
                                <span
                                  className={`text-[10px] px-1.5 py-0.5 rounded font-mono ${
                                    row.countsTowardMadecc200Gb
                                      ? 'bg-amber-500/20 text-amber-300'
                                      : 'bg-slate-800 text-slate-400'
                                  }`}
                                >
                                  {row.countsTowardMadecc200Gb ? 'YES (Own Quota)' : 'NO (Separate)'}
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {storageDetailTab === 'file_type' && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 tabular-nums">
                      {storageOverview.breakdownByFileType.length === 0 ? (
                        <p className="text-xs text-slate-400 col-span-full">No verified media records found.</p>
                      ) : (
                        storageOverview.breakdownByFileType.map((row) => (
                          <div key={row.fileType} className="p-2.5 rounded-lg bg-slate-900 border border-slate-800 space-y-1">
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-semibold uppercase text-white">{row.fileType}</span>
                              <span className="text-slate-300 font-mono">{formatBytes(row.bytes)}</span>
                            </div>
                            <progress
                              value={Math.min(100, row.sharePercent)}
                              max={100}
                              aria-label={`${row.fileType} storage share`}
                              className="w-full h-1.5 rounded-full overflow-hidden [&::-webkit-progress-bar]:bg-slate-800 [&::-webkit-progress-value]:bg-amber-500 [&::-moz-progress-bar]:bg-amber-500"
                            />
                            <div className="flex items-center justify-between text-[10px] text-slate-400">
                              <span>{row.fileCount} file(s) · {row.sharePercent.toFixed(1)}%</span>
                              <span>MADECC Lib: {formatBytes(row.madeccLibraryBytes)}</span>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  )}

                  {storageDetailTab === 'category' && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 tabular-nums">
                      {storageOverview.breakdownByCategory.length === 0 ? (
                        <p className="text-xs text-slate-400 col-span-full">No verified media records found.</p>
                      ) : (
                        storageOverview.breakdownByCategory.map((row) => (
                          <div key={row.category} className="p-2.5 rounded-lg bg-slate-900 border border-slate-800 space-y-1">
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-semibold text-white truncate">{row.category}</span>
                              <span className="text-slate-300 font-mono">{formatBytes(row.bytes)}</span>
                            </div>
                            <progress
                              value={Math.min(100, row.sharePercent)}
                              max={100}
                              aria-label={`${row.category} storage share`}
                              className="w-full h-1.5 rounded-full overflow-hidden [&::-webkit-progress-bar]:bg-slate-800 [&::-webkit-progress-value]:bg-sky-500 [&::-moz-progress-bar]:bg-sky-500"
                            />
                            <div className="flex items-center justify-between text-[10px] text-slate-400">
                              <span>{row.fileCount} file(s) · {row.sharePercent.toFixed(1)}%</span>
                              <span>MADECC Lib: {formatBytes(row.madeccLibraryBytes)}</span>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  )}

                  {storageDetailTab === 'recent' && (
                    <div className="max-h-56 overflow-y-auto divide-y divide-slate-800/70 text-xs">
                      {storageOverview.recentUploads.length === 0 ? (
                        <p className="text-slate-400 py-3">No recent verified uploads yet.</p>
                      ) : (
                        storageOverview.recentUploads.map((u) => (
                          <div key={u.id} className="py-2 flex items-center justify-between gap-3">
                            <div className="min-w-0">
                              <div className="font-medium text-white truncate flex items-center gap-1.5">
                                <Clock className="w-3 h-3 text-slate-400 shrink-0" />
                                {u.title}
                              </div>
                              <div className="text-[10px] text-slate-400 truncate">
                                {u.fileType.toUpperCase()} · {u.category} · {new Date(u.createdAt).toLocaleString()}
                                {u.fallbackFrom ? ` · Fallback from ${u.fallbackFrom}` : ''}
                              </div>
                            </div>
                            <div className="flex items-center gap-2 shrink-0 tabular-nums">
                              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">
                                {u.canonicalProvider}
                              </span>
                              <span className="text-slate-200 font-semibold">{formatBytes(u.fileSize)}</span>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  )}

                  {storageDetailTab === 'failed' && (
                    <div className="max-h-56 overflow-y-auto divide-y divide-slate-800/70 text-xs">
                      {storageOverview.failedUploads.length === 0 ? (
                        <p className="text-emerald-400/90 py-3 flex items-center gap-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5" /> No failed or quota-rejected uploads recorded.
                        </p>
                      ) : (
                        storageOverview.failedUploads.map((f) => (
                          <div key={`${f.source}-${f.id}`} className="py-2 space-y-0.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-medium text-rose-200 truncate flex items-center gap-1.5">
                                <XCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                                {f.filename}
                              </span>
                              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 shrink-0">
                                {f.status}{f.errorCode ? ` · ${f.errorCode}` : ''}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-300">{f.errorMessage || 'Upload failed.'}</div>
                            <div className="text-[10px] text-slate-500 tabular-nums">
                              Attempted: {f.attemptedProvider} · Size: {formatBytes(f.fileSize)} ·{' '}
                              {new Date(f.createdAt).toLocaleString()}
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  )}

                  {storageDetailTab === 'alerts' && (
                    <div className="max-h-56 overflow-y-auto divide-y divide-slate-800/70 text-xs">
                      {storageOverview.alerts.length === 0 ? (
                        <p className="text-slate-400 py-3 flex items-center gap-1.5">
                          <Bell className="w-3.5 h-3.5" /> No threshold alerts triggered yet (thresholds: 70%, 80%, 90%, 95%, 100%).
                        </p>
                      ) : (
                        storageOverview.alerts.map((a) => (
                          <div key={a.id} className="py-2 flex items-start justify-between gap-3">
                            <div className="space-y-0.5">
                              <div className="flex items-center gap-2">
                                <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300">
                                  {a.level} ({a.thresholdPercent}%)
                                </span>
                                <span className="text-[10px] text-slate-400">
                                  {new Date(a.createdAt).toLocaleString()}
                                  {a.emailNotified ? ' · Admin Email Sent' : ''}
                                </span>
                              </div>
                              <p className="text-[11px] text-slate-200">{a.message}</p>
                            </div>
                            {!a.acknowledged ? (
                              <button
                                type="button"
                                disabled={acknowledgingAlertId === a.id}
                                onClick={() => handleAcknowledgeAlert(a.id)}
                                className="text-[10px] px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 shrink-0"
                              >
                                {acknowledgingAlertId === a.id ? 'Saving...' : 'Acknowledge'}
                              </button>
                            ) : (
                              <span className="text-[10px] text-emerald-400 shrink-0">Acknowledged</span>
                            )}
                          </div>
                        ))
                      )}
                    </div>
                  )}
                  {storageDetailTab === 'backups' && (
                    <div className="space-y-3 text-xs">
                      <div className="p-3 rounded-lg bg-slate-900 border border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-3">
                        <div className="space-y-0.5">
                          <div className="font-semibold text-white flex items-center gap-1.5">
                            <Archive className="w-3.5 h-3.5 text-emerald-400" />
                            Separate Backup Allocation (Excluded from 200 GB Library Quota)
                          </div>
                          <p className="text-[11px] text-slate-400">
                            {storageOverview.madeccLibrary.backend.backup.separateFromLibrary
                              ? `Mounted at ${storageOverview.madeccLibrary.backend.backup.backupLocation} · ${formatBytes(storageOverview.backups.totalBackupBytesSeparate)} used across ${storageOverview.backups.runsCount} snapshot(s).`
                              : `No separate backup volume mounted yet. Recommended dedicated backup disk: ${formatBytes(storageOverview.upgradeSummary.recommendedSeparateBackupBytes)} (set MADECC_MEDIA_BACKUP_DIR or connect MADECC_STORAGE_SERVER_URL).`}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={handleRunBackup}
                          disabled={backupRunning}
                          className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-bold text-[11px] shrink-0 flex items-center gap-1.5"
                        >
                          <Archive className="w-3.5 h-3.5" />
                          {backupRunning ? 'Running Snapshot...' : 'Run Backup Now'}
                        </button>
                      </div>

                      <form
                        onSubmit={handleSaveBackupSchedule}
                        className="p-3 rounded-lg bg-slate-900 border border-slate-800 grid grid-cols-1 sm:grid-cols-4 gap-2 items-end"
                      >
                        <div>
                          <label className="block text-[10px] uppercase text-slate-400 mb-1">Schedule (Cron)</label>
                          <input
                            type="text"
                            value={backupCronInput}
                            onChange={(e) => setBackupCronInput(e.target.value)}
                            className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1 text-xs font-mono text-white"
                            placeholder="0 2 * * *"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] uppercase text-slate-400 mb-1">Retention (Days)</label>
                          <input
                            type="number"
                            min={1}
                            max={3650}
                            value={backupRetentionInput}
                            onChange={(e) => setBackupRetentionInput(Number(e.target.value))}
                            className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1 text-xs font-mono text-white"
                          />
                        </div>
                        <label className="flex items-center gap-2 text-[11px] text-slate-200 pb-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={backupEnabledInput}
                            onChange={(e) => setBackupEnabledInput(e.target.checked)}
                            className="rounded border-slate-700 bg-slate-950"
                          />
                          Automated Daily Backups
                        </label>
                        <button
                          type="submit"
                          disabled={backupSavingSchedule}
                          className="px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 text-[11px] font-semibold"
                        >
                          {backupSavingSchedule ? 'Saving...' : 'Save Schedule'}
                        </button>
                      </form>

                      <div className="max-h-56 overflow-y-auto divide-y divide-slate-800/70">
                        {storageOverview.backups.runs.length === 0 ? (
                          <p className="text-slate-400 py-3">
                            No backup snapshots recorded yet. Run a snapshot once a separate backup disk or MADECC storage server is attached.
                          </p>
                        ) : (
                          storageOverview.backups.runs.map((run) => (
                            <div key={run.id} className="py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                              <div className="min-w-0 space-y-0.5">
                                <div className="font-mono text-[11px] text-white flex flex-wrap items-center gap-1.5">
                                  <span>{run.snapshotId}</span>
                                  <span
                                    className={`text-[10px] px-1.5 py-0.5 rounded ${
                                      run.verifiedOk
                                        ? 'bg-emerald-500/20 text-emerald-300'
                                        : 'bg-rose-500/20 text-rose-300'
                                    }`}
                                  >
                                    {run.verifiedOk ? 'SHA-256 OK' : run.status}
                                  </span>
                                  {run.restoreTestStatus && (
                                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-300">
                                      {run.restoreTestStatus}
                                    </span>
                                  )}
                                </div>
                                <div className="text-[10px] text-slate-400 truncate">
                                  {run.filesBackedUp} file(s) · {formatBytes(run.backupBytes)} ·{' '}
                                  {new Date(run.createdAt).toLocaleString()}
                                  {run.manifestSha256 ? ` · Manifest: ${run.manifestSha256.slice(0, 14)}…` : ''}
                                </div>
                                {run.restoreTestDetails && (
                                  <div className="text-[10px] text-slate-500">{run.restoreTestDetails}</div>
                                )}
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  disabled={backupTestingKey !== null}
                                  onClick={() => handleTestRecovery(run.id, 'verify')}
                                  className="text-[10px] px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-emerald-300 border border-slate-700"
                                >
                                  {backupTestingKey === `${run.id}:verify` ? 'Verifying...' : 'Verify SHA-256'}
                                </button>
                                <button
                                  type="button"
                                  disabled={backupTestingKey !== null}
                                  onClick={() => handleTestRecovery(run.id, 'restore')}
                                  className="text-[10px] px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-amber-300 border border-slate-700"
                                >
                                  {backupTestingKey === `${run.id}:restore` ? 'Restoring...' : 'Test Restore'}
                                </button>
                              </div>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  )}

                  {storageDetailTab === 'access_logs' && (
                    <div className="max-h-60 overflow-x-auto overflow-y-auto text-xs tabular-nums">
                      {storageOverview.accessLogs.length === 0 ? (
                        <p className="text-slate-400 py-3 flex items-center gap-1.5">
                          <Activity className="w-3.5 h-3.5" /> No media delivery, download, or integrity audit entries recorded yet.
                        </p>
                      ) : (
                        <table className="w-full text-left text-[11px]">
                          <thead className="text-[10px] uppercase text-slate-400 border-b border-slate-800">
                            <tr>
                              <th className="py-1.5 pr-2">Action</th>
                              <th className="py-1.5 px-2">File</th>
                              <th className="py-1.5 px-2">Access</th>
                              <th className="py-1.5 px-2">Actor</th>
                              <th className="py-1.5 px-2">HTTP</th>
                              <th className="py-1.5 px-2">Bytes</th>
                              <th className="py-1.5 pl-2">Time</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-800/60">
                            {storageOverview.accessLogs.map((log) => (
                              <tr key={log.id}>
                                <td className="py-1.5 pr-2 font-mono text-[10px] text-amber-300">{log.action}</td>
                                <td className="py-1.5 px-2 text-slate-200 truncate max-w-[160px]" title={log.filename || ''}>
                                  {log.filename || (log.mediaId ? `#${log.mediaId}` : '—')}
                                </td>
                                <td className="py-1.5 px-2">
                                  <span
                                    className={`text-[9px] font-mono px-1.5 py-0.5 rounded uppercase ${
                                      log.accessLevel === 'private'
                                        ? 'bg-rose-500/20 text-rose-300'
                                        : 'bg-slate-800 text-slate-300'
                                    }`}
                                  >
                                    {log.accessLevel}
                                  </span>
                                </td>
                                <td className="py-1.5 px-2 text-slate-400 truncate max-w-[130px]">
                                  {log.actorEmail || 'public'}
                                </td>
                                <td className="py-1.5 px-2 font-mono">
                                  <span className={log.statusCode >= 400 ? 'text-rose-400' : 'text-emerald-400'}>
                                    {log.statusCode}
                                  </span>
                                </td>
                                <td className="py-1.5 px-2 text-slate-300">
                                  {log.bytesServed > 0 ? formatBytes(log.bytesServed) : '—'}
                                </td>
                                <td className="py-1.5 pl-2 text-slate-500 whitespace-nowrap">
                                  {new Date(log.createdAt).toLocaleString()}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                    </div>
                  )}
                </div>
              )}
            </>
          ) : (
            <p className="text-xs text-slate-400">
              {storageOverviewLoading
                ? 'Calculating real-time Neon DB usage & probing storage providers...'
                : 'Sign in with Staff/Admin privileges to load live 200 GB storage telemetry.'}
            </p>
          )}
        </div>
      )}

      {/* Filter & Search Toolbar (Assets View) */}
      {libraryViewTab === 'assets' && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 py-4">
            <div className="sm:col-span-4 relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Search by title, filename, tags..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full bg-slate-950 border border-slate-800 rounded-lg pl-9 pr-4 py-2 text-sm text-slate-200 placeholder-slate-500 focus:outline-none focus:border-amber-500/70"
              />
            </div>

            <div className="sm:col-span-3">
              <select
                value={selectedFolder}
                onChange={(e) => setSelectedFolder(e.target.value)}
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm text-slate-200 focus:outline-none focus:border-amber-500/70"
              >
                {FOLDERS.map((f) => (
                  <option key={f} value={f}>{f === 'All' ? 'All Folders' : `Folder: ${f}`}</option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-3">
              <select
                value={selectedCategory}
                onChange={(e) => setSelectedCategory(e.target.value)}
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm text-slate-200 focus:outline-none focus:border-amber-500/70"
              >
                {categories.map((c) => (
                  <option key={c} value={c}>{c === 'All' ? 'All Categories' : c}</option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <select
                value={selectedType}
                onChange={(e) => setSelectedType(e.target.value)}
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm text-slate-200 focus:outline-none focus:border-amber-500/70"
              >
                {mediaTypes.map((t) => (
                  <option key={t.value} value={t.value}>{t.label}</option>
                ))}
              </select>
            </div>
          </div>

          {/* Media Grid */}
          {loading ? (
        <div className="py-24 text-center">
          <div className="w-10 h-10 border-4 border-slate-800 border-t-amber-500 rounded-full animate-spin mx-auto mb-3" />
          <p className="text-xs font-mono uppercase tracking-widest text-slate-400">Loading Media Library...</p>
        </div>
      ) : displayedMedia.length === 0 ? (
        <div className="py-20 text-center border-2 border-dashed border-slate-800 rounded-xl bg-slate-950/40">
          <ImageIcon className="w-12 h-12 text-slate-600 mx-auto mb-3" />
          <h3 className="text-base font-semibold text-slate-300">No media assets found</h3>
          <p className="text-xs text-slate-500 max-w-sm mx-auto mt-1">
            Upload your first video, site photo, or architectural blueprint to begin managing your media library.
          </p>
          <button
            onClick={() => setShowUploadModal(true)}
            className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 bg-amber-500/10 border border-amber-500/30 text-amber-400 text-xs font-bold rounded-lg hover:bg-amber-500/20"
          >
            <Plus className="w-3.5 h-3.5" /> Upload Asset Now
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 mt-2">
          {displayedMedia.map((item) => {
            const mediaKind = isPreviewableClientMedia(item.mimeType, item.filename, item.fileUrl);
            const isVideo = item.fileType === 'video' || mediaKind.kind === 'video';
            const isAudio = item.fileType === 'audio' || mediaKind.kind === 'audio';
            const isNonPreviewable = mediaKind.kind === 'non_previewable' || mediaKind.kind === 'pdf';
            const isPrivate =
              item.isPublic === false || String(item.accessLevel || '').toLowerCase() === 'private';
            const deliverUrl = `/api/media/deliver/${item.id}`;
            const downloadUrl = `/api/media/deliver/${item.id}?download=1`;
            const isMadeccOwnedAsset =
              item.storageProvider === 'madecc_library' ||
              item.storageTier === 'madecc_library' ||
              String(item.publicId || '').startsWith('madecc_node:') ||
              String(item.publicId || '').startsWith('local:') ||
              String(item.fileUrl || '').startsWith('/uploads/');

            return (
              <div
                key={item.id}
                className="group relative bg-slate-950 border border-slate-800 hover:border-amber-500/50 rounded-xl overflow-hidden transition-all shadow-md flex flex-col justify-between"
              >
                {/* Thumbnail / Honest Format Preview Frame */}
                <div className="relative aspect-video bg-slate-900 overflow-hidden flex items-center justify-center">
                  {isVideo ? (
                    <div className="relative w-full h-full flex items-center justify-center bg-slate-900 group-hover:scale-105 transition-transform duration-500">
                      <video
                        src={item.fileUrl}
                        poster={item.thumbnailUrl || undefined}
                        className="w-full h-full object-cover"
                        preload="metadata"
                        muted
                      />
                      <div className="absolute inset-0 bg-slate-950/40 flex items-center justify-center">
                        <button
                          onClick={() => setPreviewVideoUrl(item.fileUrl)}
                          className="w-10 h-10 rounded-full bg-amber-500 text-slate-950 flex items-center justify-center shadow-lg hover:scale-110 transition-transform"
                          title="Watch Video Preview"
                        >
                          <Play className="w-4 h-4 fill-current ml-0.5" />
                        </button>
                      </div>
                      <span className="absolute top-2 left-2 px-2 py-0.5 bg-rose-500/90 text-white font-mono text-[10px] font-bold rounded">
                        VIDEO {item.durationSeconds ? `• ${item.durationSeconds}s` : ''}
                      </span>
                    </div>
                  ) : isAudio ? (
                    <div className="w-full h-full flex flex-col items-center justify-center p-3 gap-2 bg-slate-900 text-center">
                      <span className="px-2 py-0.5 rounded bg-sky-500/20 border border-sky-500/40 text-sky-300 font-mono text-[10px] font-bold">
                        {mediaKind.badge}
                      </span>
                      <audio controls preload="metadata" src={isPrivate ? deliverUrl : item.fileUrl} className="w-full h-8" />
                    </div>
                  ) : isNonPreviewable ? (
                    <div className="w-full h-full flex flex-col items-center justify-center p-3 gap-1.5 bg-slate-900 text-center">
                      {mediaKind.badge.startsWith('ARCHIVE') ? (
                        <Archive className="w-7 h-7 text-amber-400" />
                      ) : mediaKind.badge.startsWith('PGP') ? (
                        <KeyRound className="w-7 h-7 text-emerald-400" />
                      ) : (
                        <FileText className="w-7 h-7 text-sky-400" />
                      )}
                      <span className="px-2 py-0.5 rounded bg-slate-800 border border-slate-700 text-slate-200 font-mono text-[10px] font-bold">
                        {mediaKind.badge}
                      </span>
                      <p className="text-[10px] text-slate-400 leading-tight max-w-[180px]">
                        {mediaKind.kind === 'pdf'
                          ? 'PDF document — open or download safely'
                          : 'Preview unavailable — download safely via central delivery'}
                      </p>
                      <a
                        href={downloadUrl}
                        className="mt-0.5 inline-flex items-center gap-1 text-[10px] font-semibold text-amber-400 hover:text-amber-300"
                      >
                        <Download className="w-3 h-3" /> Safe Download
                      </a>
                    </div>
                  ) : (
                    <img
                      src={getOptimizedImageUrl(item.fileUrl, 400, 75)}
                      alt={item.altText || item.title}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                      loading="lazy"
                      referrerPolicy="no-referrer"
                    />
                  )}

                  {isPrivate && (
                    <span
                      className="absolute bottom-2 left-2 px-1.5 py-0.5 bg-rose-600/90 text-white font-mono text-[9px] font-bold rounded flex items-center gap-1"
                      title="Private asset — requires signed expiring URL or Staff/Admin auth"
                    >
                      <Lock className="w-2.5 h-2.5" /> PRIVATE
                    </span>
                  )}

                  <span className="absolute top-2 right-2 px-2 py-0.5 bg-slate-900/80 backdrop-blur-sm border border-slate-700 text-slate-300 font-mono text-[10px] rounded">
                    {item.folder || 'Root'} / {item.category}
                  </span>
                </div>

                {/* Info Block */}
                <div className="p-3.5 flex-1 flex flex-col justify-between">
                  <div>
                    <h4 className="font-semibold text-sm text-white truncate" title={item.title}>
                      {item.title}
                    </h4>
                    <p className="text-[11px] text-slate-400 line-clamp-1 mt-0.5" title={item.altText || ''}>
                      {item.altText || item.filename}
                    </p>
                    <div className="flex items-center gap-2 mt-1 text-[10px] text-slate-500 font-mono">
                      {item.fileSize ? <span>{formatBytes(Number(item.fileSize))}</span> : null}
                      {item.sha256Checksum && (
                        <span className="text-emerald-400/80 truncate" title={`SHA-256: ${item.sha256Checksum}`}>
                          SHA-256:{item.sha256Checksum.slice(0, 8)}…
                        </span>
                      )}
                    </div>
                    {item.creditSource && (
                      <p className="text-[10px] text-slate-500 truncate mt-0.5">Credit: {item.creditSource}</p>
                    )}
                  </div>

                  {/* Action Bar */}
                  <div className="flex items-center justify-between pt-3 mt-3 border-t border-slate-800/80 text-xs">
                    {isPickerMode ? (
                      <button
                        onClick={() => onSelectMedia && onSelectMedia(item)}
                        className="w-full bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold py-1.5 rounded text-xs transition-colors flex items-center justify-center gap-1.5"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" /> Use this Asset
                      </button>
                    ) : (
                      <>
                        <button
                          onClick={() =>
                            isPrivate
                              ? handleCopySignedUrl(item)
                              : handleCopyUrl(item.fileUrl, item.id)
                          }
                          disabled={signingAssetId === item.id}
                          className="flex items-center gap-1 text-slate-400 hover:text-amber-400 transition-colors text-[11px]"
                          title={isPrivate ? 'Copy 15-min Expiring Signed URL' : 'Copy Direct URL'}
                        >
                          {copiedId === item.id ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-emerald-400" /> Copied
                            </>
                          ) : isPrivate ? (
                            <>
                              <KeyRound className="w-3.5 h-3.5 text-amber-400" />{' '}
                              {signingAssetId === item.id ? 'Signing...' : 'Signed Link'}
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" /> Copy
                            </>
                          )}
                        </button>

                        <div className="flex items-center gap-0.5">
                          <a
                            href={downloadUrl}
                            className="p-1 text-slate-400 hover:text-amber-400 rounded hover:bg-slate-800 transition-colors"
                            title="Safe Download via Central Delivery"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </a>
                          {isMadeccOwnedAsset && (
                            <button
                              type="button"
                              disabled={verifyingAssetId === item.id}
                              onClick={() => handleVerifyIntegrity(item)}
                              className="p-1 text-slate-400 hover:text-emerald-400 rounded hover:bg-slate-800 transition-colors"
                              title="Verify Live SHA-256 Checksum"
                            >
                              <ShieldCheck className={`w-3.5 h-3.5 ${verifyingAssetId === item.id ? 'animate-pulse text-amber-400' : ''}`} />
                            </button>
                          )}
                          <button
                            onClick={() => handleCheckUsage(item)}
                            className="p-1 text-slate-400 hover:text-sky-400 rounded hover:bg-slate-800 transition-colors"
                            title="Check Where Used"
                          >
                            <Link2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => handleOpenReplace(item)}
                            className="p-1 text-slate-400 hover:text-emerald-400 rounded hover:bg-slate-800 transition-colors"
                            title="Replace Asset File/URL"
                          >
                            <Replace className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => handleOpenEdit(item)}
                            className="p-1 text-slate-400 hover:text-white rounded hover:bg-slate-800 transition-colors"
                            title="Edit Metadata"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => handleAttemptDelete(item, false)}
                            className="p-1 text-slate-400 hover:text-rose-400 rounded hover:bg-slate-800 transition-colors"
                            title="Delete Asset"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
        </>
      )}

      {/* Upload Media Modal (Multi-File Resumable Queue + Live Provider Limits) */}
      {showUploadModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-slate-900 border border-slate-800 rounded-xl max-w-2xl w-full p-6 shadow-2xl my-8 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-4 border-b border-slate-800">
              <h3 className="text-lg font-bold text-white flex items-center gap-2">
                <Upload className="w-5 h-5 text-amber-500" /> Upload Assets to CMS
              </h3>
              <button
                onClick={() => {
                  if (!isUploading) setShowUploadModal(false);
                }}
                className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Live Storage Capacity Telemetry (Strictly reflects real configured provider caps) */}
            <div className="mt-4 p-3 rounded-lg bg-slate-950 border border-slate-800 text-xs space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-200 flex items-center gap-1.5">
                  <HardDrive className="w-3.5 h-3.5 text-amber-500" />
                  Active Cloud Upload Capacity
                </span>
                <button
                  type="button"
                  onClick={() => loadCapabilities(true)}
                  disabled={capabilitiesLoading}
                  className="text-[11px] text-slate-400 hover:text-amber-400 flex items-center gap-1"
                >
                  <RefreshCw className={`w-3 h-3 ${capabilitiesLoading ? 'animate-spin' : ''}`} />
                  Refresh Limits
                </button>
              </div>
              {capabilities ? (
                <div className="space-y-1 text-[11px] text-slate-400 tabular-nums">
                  <div className="flex flex-wrap gap-x-3 gap-y-1 text-slate-300">
                    <span>
                      Cloudinary ({capabilities.cloudinary.plan}):{' '}
                      <strong className="text-white">
                        {formatBytes(capabilities.cloudinary.imageMaxBytes)} img/doc ·{' '}
                        {formatBytes(capabilities.cloudinary.videoMaxBytes)} video
                      </strong>
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      Supabase TUS:{' '}
                      <strong className={capabilities.supabase.configured ? 'text-emerald-400' : 'text-slate-400'}>
                        {capabilities.supabase.configured
                          ? `Up to ${formatBytes(capabilities.supabase.effectiveMaxBytes)} (${capabilities.supabase.bucketName})`
                          : 'Not configured'}
                      </strong>
                    </span>
                  </div>
                  <div className="text-slate-400">
                    MADECC Media Library fallback quota:{' '}
                    <strong className={storageOverview?.madeccLibrary.alert.uploadsBlocked ? 'text-rose-400' : 'text-emerald-400'}>
                      {storageOverview
                        ? `${formatBytes(storageOverview.madeccLibrary.remainingBytes)} free of ${formatBytes(storageOverview.madeccLibrary.allocatedQuotaBytes)} (${storageOverview.madeccLibrary.usagePercent.toFixed(2)}% used)`
                        : '200 GB total allocation'}
                    </strong>
                    {' · '}Single-file direct cap:{' '}
                    <strong className="text-amber-400">{formatBytes(capabilities.overallMaxUploadBytes)}</strong>
                  </div>
                  <div className="text-[10px] text-slate-500">
                    Automatic upload order: 1. Cloudinary → 2. Supabase Storage → 3. MADECC Media Library (stops at 100% full).
                  </div>
                  {storageOverview?.madeccLibrary.alert.uploadsBlocked && (
                    <p className="text-[10px] text-rose-300 font-semibold">
                      MADECC Media Library has reached 100% capacity — Tier-3 fallback uploads are currently paused.
                    </p>
                  )}
                  {capabilities.limitations.length > 0 && !capabilities.supports10Gb && (
                    <p className="text-[10px] text-amber-300/90 leading-relaxed">
                      {capabilities.limitations[0]}
                    </p>
                  )}
                </div>
              ) : (
                <p className="text-[11px] text-slate-400">Inspecting live Cloudinary &amp; Supabase storage limits...</p>
              )}
            </div>

            <form onSubmit={handleUploadSubmit} className="space-y-3 pt-4 text-sm">
              {uploadError && (
                <div className="p-3 bg-rose-500/10 border border-rose-500/30 text-rose-300 rounded-lg text-xs">
                  {uploadError}
                </div>
              )}

              <div className="flex rounded-lg bg-slate-950 p-1 border border-slate-800">
                <button
                  type="button"
                  onClick={() => setUploadMode('file')}
                  className={`flex-1 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                    uploadMode === 'file' ? 'bg-amber-500 text-slate-950 shadow' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Upload Files (Direct / Chunked / TUS)
                </button>
                <button
                  type="button"
                  onClick={() => setUploadMode('url')}
                  className={`flex-1 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                    uploadMode === 'url' ? 'bg-amber-500 text-slate-950 shadow' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Remote HTTPS URL
                </button>
              </div>

              {uploadMode === 'file' ? (
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDraggingFile(true);
                  }}
                  onDragLeave={() => setIsDraggingFile(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setIsDraggingFile(false);
                    if (e.dataTransfer.files?.length) {
                      enqueueFiles(e.dataTransfer.files);
                    }
                  }}
                  className={`rounded-xl border-2 border-dashed p-3.5 transition-colors space-y-2.5 ${
                    isDraggingFile ? 'border-amber-400 bg-amber-500/10' : 'border-slate-800 bg-slate-950'
                  }`}
                >
                  <label className="block text-xs font-medium text-slate-300">
                    Select or Drop Files or Import a Device Folder (Max{' '}
                    {capabilities ? formatBytes(capabilities.overallMaxUploadBytes) : 'Configured Limit'})
                  </label>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="file"
                      multiple
                      accept={SAFE_ADMIN_ALL_ACCEPT}
                      onChange={(e) => {
                        if (e.target.files?.length) {
                          enqueueFiles(e.target.files);
                          e.target.value = '';
                        }
                      }}
                      className="flex-1 text-xs text-slate-400 file:mr-3 file:py-2 file:px-4 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-slate-800 file:text-amber-400 hover:file:bg-slate-700 bg-slate-900 border border-slate-800 rounded-lg p-2"
                    />
                    <button
                      type="button"
                      id="cms-select-device-folder-btn"
                      onClick={handleSelectDeviceDirectory}
                      className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-amber-300 flex items-center justify-center gap-1.5 shrink-0"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      Select Device Folder
                    </button>
                    <input
                      ref={directoryInputRef}
                      type="file"
                      multiple
                      {...({ webkitdirectory: '', directory: '' } as any)}
                      className="hidden"
                      onChange={(e) => {
                        if (e.target.files?.length) {
                          enqueueFiles(e.target.files, { sourceFolderName: 'Selected Device Folder' });
                          e.target.value = '';
                        }
                      }}
                    />
                  </div>
                  {directoryImportStats && (
                    <div className="p-2 rounded bg-emerald-500/10 border border-emerald-500/30 text-[11px] text-emerald-300">
                      Scanned <strong>{directoryImportStats.folderName}</strong>: {directoryImportStats.accepted} supported file(s) queued
                      {directoryImportStats.skippedUnsupported > 0 ? ` (${directoryImportStats.skippedUnsupported} unsupported/hidden skipped)` : ''}. Local device filesystem paths are stripped automatically.
                    </div>
                  )}
                  <p className="text-[10px] text-slate-400 leading-relaxed">
                    Supported: {SAFE_ADMIN_SUPPORTED_FORMATS_LABEL}.{' '}
                    {supportsDirectoryPickerApi
                      ? 'Folder tree scanning preserves clean subfolder tags without storing raw local disk paths.'
                      : 'On mobile browsers without folder-picker API support, use the multi-file selector above.'}
                  </p>

                  {isUploading && uploadQueue.length > 1 && (
                    <div className="flex items-center justify-between gap-2 pt-1 text-[11px]">
                      <span className="text-slate-400">
                        Batch queue ({uploadQueue.filter((q) => q.status === 'completed').length}/{uploadQueue.length} completed)
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => pauseOrResumeAllActive('pause')}
                          className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-amber-300 font-semibold"
                        >
                          Pause Active
                        </button>
                        <button
                          type="button"
                          onClick={() => pauseOrResumeAllActive('resume')}
                          className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-emerald-300 font-semibold"
                        >
                          Resume Paused
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Multi-File Resumable Upload Queue */}
                  {uploadQueue.length > 0 && (
                    <div className="space-y-2 pt-1 max-h-56 overflow-y-auto">
                      {uploadQueue.map((item) => (
                        <div
                          key={item.id}
                          className="p-2.5 rounded-lg bg-slate-900 border border-slate-800 flex items-start gap-3 text-xs"
                        >
                          <div className="w-12 h-12 rounded bg-slate-950 border border-slate-800 overflow-hidden shrink-0 flex items-center justify-center">
                            {item.previewUrl && item.kind === 'image' ? (
                              <img src={item.previewUrl} alt={item.file.name} className="w-full h-full object-cover" />
                            ) : item.previewUrl && item.kind === 'video' ? (
                              <video src={item.previewUrl} className="w-full h-full object-cover" muted />
                            ) : (
                              <FileText className="w-5 h-5 text-slate-400" />
                            )}
                          </div>

                          <div className="flex-1 min-w-0 space-y-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-white truncate" title={item.file.name}>
                                {item.file.name}
                              </span>
                              <span className="text-[11px] font-mono text-slate-400 shrink-0 tabular-nums">
                                {formatBytes(item.file.size)}
                              </span>
                            </div>

                            {item.duplicateMatch && item.status === 'queued' && (
                              <p className="text-[11px] text-amber-400">
                                Already in library as “{item.duplicateMatch.title}”. Upload anyway or remove.
                              </p>
                            )}

                            <div className="w-full bg-slate-800 h-1.5 rounded-full overflow-hidden">
                              <div
                                className={`h-full origin-left transition-transform duration-150 ${
                                  item.status === 'error'
                                    ? 'bg-rose-500'
                                    : item.status === 'completed'
                                      ? 'bg-emerald-500'
                                      : item.status === 'paused'
                                        ? 'bg-sky-400'
                                        : 'bg-amber-500'
                                }`}
                                style={{ transform: `scaleX(${Math.max(0.02, item.percent / 100)})` }}
                              />
                            </div>

                            <div className="flex items-center justify-between text-[11px] text-slate-400 tabular-nums gap-2">
                              <span className="truncate">{item.stageLabel}</span>
                              <span className="shrink-0 font-mono">
                                {item.percent}%
                                {item.speedBytesPerSec > 0 ? ` · ${formatSpeed(item.speedBytesPerSec)}` : ''}
                                {item.etaSeconds !== null && item.status === 'uploading'
                                  ? ` · ETA ${formatEta(item.etaSeconds)}`
                                  : ''}
                              </span>
                            </div>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            {(item.status === 'uploading' || item.status === 'paused') && (
                              <button
                                type="button"
                                onClick={() => togglePauseQueueItem(item.id)}
                                className="p-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200"
                                title={item.status === 'paused' ? 'Resume Upload' : 'Pause Upload'}
                              >
                                {item.status === 'paused' ? (
                                  <Play className="w-3.5 h-3.5 text-emerald-400" />
                                ) : (
                                  <Pause className="w-3.5 h-3.5 text-amber-400" />
                                )}
                              </button>
                            )}
                            {(item.status === 'error' || item.status === 'cancelled') && !isUploading && (
                              <button
                                type="button"
                                onClick={() => retryQueueItem(item.id)}
                                className="p-1.5 rounded bg-slate-800 hover:bg-slate-700 text-amber-400"
                                title="Retry Upload"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => removeQueueItem(item.id)}
                              className="p-1.5 rounded bg-slate-800 hover:bg-rose-600/20 text-slate-400 hover:text-rose-400"
                              title="Cancel & Remove"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Direct Media URL</label>
                  <input
                    type="url"
                    placeholder="https://example.com/construction-hero.mp4"
                    value={uploadUrlDirect}
                    onChange={(e) => setUploadUrlDirect(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-amber-500"
                    required
                  />
                </div>
              )}

              {(uploadMode === 'url' || uploadQueue.length <= 1) && (
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Asset Title {uploadQueue.length <= 1 ? '*' : '(Auto-derived from filenames for batch)'}
                  </label>
                  <input
                    type="text"
                    value={uploadTitle}
                    onChange={(e) => setUploadTitle(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-white"
                    required={uploadMode === 'url' || uploadQueue.length <= 1}
                  />
                </div>
              )}

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Folder</label>
                  <select
                    value={uploadFolder}
                    onChange={(e) => setUploadFolder(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2 py-2 text-xs text-white"
                  >
                    {FOLDERS.filter((f) => f !== 'All').map((f) => (
                      <option key={f} value={f}>{f}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Category</label>
                  <select
                    value={uploadCategory}
                    onChange={(e) => setUploadCategory(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2 py-2 text-xs text-white"
                  >
                    {categories.filter((c) => c !== 'All').map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Credit / Source</label>
                  <input
                    type="text"
                    value={uploadCreditSource}
                    onChange={(e) => setUploadCreditSource(e.target.value)}
                    placeholder="e.g., MADECC Site Team"
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2 py-2 text-xs text-white"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between gap-3 p-2.5 rounded-lg bg-slate-950 border border-slate-800 text-xs">
                <div>
                  <div className="font-medium text-slate-200 flex items-center gap-1.5">
                    {uploadAccessLevel === 'private' ? (
                      <Lock className="w-3.5 h-3.5 text-rose-400" />
                    ) : (
                      <Globe className="w-3.5 h-3.5 text-emerald-400" />
                    )}
                    Delivery Access Level
                  </div>
                  <p className="text-[10px] text-slate-400 mt-0.5">
                    {uploadAccessLevel === 'private'
                      ? 'Private — central delivery requires Staff/Admin session or expiring HMAC signed link.'
                      : 'Public — deliverable across website pages, bookshop & client portals.'}
                  </p>
                </div>
                <div className="flex rounded-md bg-slate-900 p-0.5 border border-slate-800 shrink-0">
                  <button
                    type="button"
                    onClick={() => setUploadAccessLevel('public')}
                    className={`px-2.5 py-1 rounded text-[11px] font-semibold transition-colors ${
                      uploadAccessLevel === 'public'
                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    Public
                  </button>
                  <button
                    type="button"
                    onClick={() => setUploadAccessLevel('private')}
                    className={`px-2.5 py-1 rounded text-[11px] font-semibold transition-colors ${
                      uploadAccessLevel === 'private'
                        ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    Private
                  </button>
                </div>
              </div>

              <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800 space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-medium text-slate-200 flex items-center gap-1.5">
                    <Link2 className="w-3.5 h-3.5 text-amber-400" />
                    Content Assignment Target (Optional)
                  </span>
                  {assignmentLoading && <span className="text-[10px] text-slate-400">Loading targets...</span>}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <select
                    value={assignTargetType}
                    onChange={(e) => {
                      setAssignTargetType(e.target.value);
                      setAssignTargetRecordId('');
                    }}
                    className="bg-slate-900 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-white"
                  >
                    <option value="none">Keep in Media Library Only (Default)</option>
                    {assignmentTargets
                      .filter((g) => g.records.length > 0)
                      .map((g) => (
                        <option key={g.targetType} value={g.targetType}>
                          {g.label} ({g.records.length})
                        </option>
                      ))}
                  </select>
                  {assignTargetType !== 'none' && (
                    <select
                      value={assignTargetRecordId}
                      onChange={(e) => setAssignTargetRecordId(e.target.value)}
                      className="bg-slate-900 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-white"
                    >
                      <option value="">Select existing record...</option>
                      {(assignmentTargets.find((g) => g.targetType === assignTargetType)?.records || []).map((rec) => (
                        <option key={rec.id} value={String(rec.id)}>
                          {rec.title}
                          {rec.subtitle ? ` — ${rec.subtitle}` : ''}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
                <p className="text-[10px] text-slate-400">
                  Attach uploaded files directly to an existing website record or leave unassigned in the library.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Alt Text (SEO)</label>
                  <input
                    type="text"
                    value={uploadAltText}
                    onChange={(e) => setUploadAltText(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Tags (comma separated)</label>
                  <input
                    type="text"
                    value={uploadTags}
                    onChange={(e) => setUploadTags(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Caption / Description</label>
                <input
                  type="text"
                  value={uploadDescription}
                  onChange={(e) => setUploadDescription(e.target.value)}
                  placeholder="Optional editorial caption or asset notes"
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-white"
                />
              </div>

              {isUploadVideo && (
                <div className="p-3 rounded-lg bg-slate-950 border border-slate-800 space-y-2">
                  <div className="text-[11px] font-bold text-amber-400">Video Metadata (Optional)</div>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={uploadThumbnailUrl}
                      onChange={(e) => setUploadThumbnailUrl(e.target.value)}
                      placeholder="Poster Thumbnail URL (/images/... or https://...)"
                      className="bg-slate-900 border border-slate-800 rounded px-2.5 py-1.5 text-xs text-white"
                    />
                    <input
                      type="number"
                      value={uploadDurationSeconds}
                      onChange={(e) => setUploadDurationSeconds(e.target.value)}
                      placeholder="Duration (seconds)"
                      className="bg-slate-900 border border-slate-800 rounded px-2.5 py-1.5 text-xs text-white"
                    />
                  </div>
                  <input
                    type="text"
                    value={uploadSubtitlesUrl}
                    onChange={(e) => setUploadSubtitlesUrl(e.target.value)}
                    placeholder="Subtitles / Captions WebVTT (.vtt) URL or /path"
                    className="w-full bg-slate-900 border border-slate-800 rounded px-2.5 py-1.5 text-xs text-white"
                  />
                  <textarea
                    rows={2}
                    value={uploadTranscript}
                    onChange={(e) => setUploadTranscript(e.target.value)}
                    placeholder="Accessibility transcript text..."
                    className="w-full bg-slate-900 border border-slate-800 rounded px-2.5 py-1.5 text-xs text-white"
                  />
                </div>
              )}

              {isUploading && uploadMode === 'url' && (
                <div className="space-y-1.5 pt-2">
                  <div className="flex justify-between text-[11px] text-slate-300 font-mono">
                    <span className="truncate pr-2">{uploadStatusLabel || 'Ingesting & Registering...'}</span>
                    <span>{uploadProgress}%</span>
                  </div>
                  <div className="w-full bg-slate-800 h-2 rounded-full overflow-hidden">
                    <div
                      className="bg-amber-500 h-full origin-left transition-transform duration-200"
                      style={{ transform: `scaleX(${Math.max(0.05, uploadProgress / 100)})` }}
                    />
                  </div>
                </div>
              )}

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    if (isUploading) {
                      uploadAbortController?.abort();
                      itemControllersRef.current.forEach((ctrl) => ctrl.abort());
                      pauseResolversRef.current.forEach((res) => res('abort'));
                    } else {
                      setShowUploadModal(false);
                    }
                  }}
                  className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold rounded-lg"
                >
                  {isUploading ? 'Abort Active Uploads' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={isUploading}
                  className="px-5 py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs rounded-lg flex items-center gap-1.5 disabled:opacity-50"
                >
                  {isUploading
                    ? 'Uploading Queue...'
                    : uploadQueue.length > 1
                      ? `Upload ${uploadQueue.length} Files to Library`
                      : 'Save to Media Library'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Metadata Modal */}
      {editingMedia && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-slate-900 border border-slate-800 rounded-xl max-w-lg w-full p-6 shadow-2xl my-8">
            <div className="flex items-center justify-between pb-4 border-b border-slate-800">
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                <Edit3 className="w-4 h-4 text-amber-500" /> Edit Media Metadata
              </h3>
              <button onClick={() => setEditingMedia(null)} className="text-slate-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="space-y-3 pt-4 text-xs">
              <div>
                <label className="block text-slate-300 font-medium mb-1">Title</label>
                <input
                  type="text"
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded px-3 py-2 text-white"
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-slate-300 font-medium mb-1">Folder</label>
                  <select
                    value={editFolder}
                    onChange={(e) => setEditFolder(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded px-3 py-2 text-white"
                  >
                    {FOLDERS.filter((f) => f !== 'All').map((f) => (
                      <option key={f} value={f}>{f}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-slate-300 font-medium mb-1">Category</label>
                  <select
                    value={editCategory}
                    onChange={(e) => setEditCategory(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded px-3 py-2 text-white"
                  >
                    {categories.filter((c) => c !== 'All').map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-slate-300 font-medium mb-1">Alt Text (SEO)</label>
                <input
                  type="text"
                  value={editAltText}
                  onChange={(e) => setEditAltText(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded px-3 py-2 text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-slate-300 font-medium mb-1">Caption</label>
                  <input
                    type="text"
                    value={editCaption}
                    onChange={(e) => setEditCaption(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded px-3 py-2 text-white"
                  />
                </div>
                <div>
                  <label className="block text-slate-300 font-medium mb-1">Credit / Source</label>
                  <input
                    type="text"
                    value={editCreditSource}
                    onChange={(e) => setEditCreditSource(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded px-3 py-2 text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-slate-300 font-medium mb-1">Description</label>
                <input
                  type="text"
                  value={editDescription}
                  onChange={(e) => setEditDescription(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded px-3 py-2 text-white"
                />
              </div>

              <div>
                <label className="block text-slate-300 font-medium mb-1">Tags</label>
                <input
                  type="text"
                  value={editTags}
                  onChange={(e) => setEditTags(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded px-3 py-2 text-white"
                />
              </div>

              {editingMedia.fileType === 'video' && (
                <div className="p-3 rounded-lg bg-slate-950 border border-slate-800 space-y-2">
                  <div className="font-bold text-amber-400">Video Subtitles, Thumbnail &amp; Transcript</div>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={editThumbnailUrl}
                      onChange={(e) => setEditThumbnailUrl(e.target.value)}
                      placeholder="Poster Thumbnail URL (/images/... or https://...)"
                      className="bg-slate-900 border border-slate-800 rounded px-2.5 py-1.5 text-white"
                    />
                    <input
                      type="number"
                      value={editDurationSeconds}
                      onChange={(e) => setEditDurationSeconds(e.target.value)}
                      placeholder="Duration (sec)"
                      className="bg-slate-900 border border-slate-800 rounded px-2.5 py-1.5 text-white"
                    />
                  </div>
                  <input
                    type="text"
                    value={editSubtitlesUrl}
                    onChange={(e) => setEditSubtitlesUrl(e.target.value)}
                    placeholder="Subtitles URL (.vtt)"
                    className="w-full bg-slate-900 border border-slate-800 rounded px-2.5 py-1.5 text-white"
                  />
                  <textarea
                    rows={2}
                    value={editTranscript}
                    onChange={(e) => setEditTranscript(e.target.value)}
                    placeholder="Transcript..."
                    className="w-full bg-slate-900 border border-slate-800 rounded px-2.5 py-1.5 text-white"
                  />
                </div>
              )}

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setEditingMedia(null)}
                  className="px-3 py-1.5 bg-slate-800 text-slate-300 rounded"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingEdit}
                  className="px-4 py-1.5 bg-amber-500 text-slate-950 font-bold rounded"
                >
                  {isSavingEdit ? 'Saving...' : 'Update Details'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Asset Usage Check Modal */}
      {usageModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-xl max-w-md w-full p-5 shadow-2xl space-y-3">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <FolderOpen className="w-4 h-4 text-sky-400" /> Asset Reference Checker
              </h3>
              <button onClick={() => setUsageModal(null)} className="text-slate-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-300 font-semibold">{usageModal.item.title}</p>
            {usageModal.loading ? (
              <p className="text-xs text-slate-400">Scanning Neon DB pages, banners, services, projects &amp; legal documents...</p>
            ) : usageModal.usedIn.length === 0 ? (
              <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-300">
                No active references found across CMS pages, services, projects, blogs, hero banners, or legal documents. Safe to delete.
              </div>
            ) : (
              <div className="space-y-1.5 max-h-56 overflow-y-auto">
                <div className="text-xs text-amber-300 font-semibold">
                  Referenced in {usageModal.usedIn.length} location(s):
                </div>
                {usageModal.usedIn.map((loc, i) => (
                  <div key={i} className="px-2.5 py-1.5 rounded bg-slate-950 border border-slate-800 text-xs text-slate-200 font-mono">
                    {loc}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Replace Asset Modal */}
      {replaceModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-xl max-w-md w-full p-5 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Replace className="w-4 h-4 text-emerald-400" /> Replace Media Asset
              </h3>
              <button onClick={() => setReplaceModal(null)} className="text-slate-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSubmitReplace} className="space-y-3 pt-4 text-xs">
              <p className="text-slate-300">
                Replacing: <strong>{replaceModal.title}</strong>
              </p>
              <div>
                <label className="block text-slate-400 mb-1">Upload Replacement File (Optional)</label>
                <input
                  type="file"
                  accept={SAFE_ADMIN_ALL_ACCEPT}
                  onChange={(e) => setReplaceFile(e.target.files?.[0] || null)}
                  className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-slate-300"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Or Replacement URL / Project Path (/images/... or https://...)</label>
                <input
                  type="text"
                  value={replaceUrl}
                  onChange={(e) => setReplaceUrl(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded px-3 py-2 text-white"
                  required={!replaceFile}
                />
              </div>
              <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={replaceUpdateRefs}
                  onChange={(e) => setReplaceUpdateRefs(e.target.checked)}
                />
                <span>Automatically update Hero Banner image/video references</span>
              </label>
              {isReplacing && replaceProgressText && (
                <p className="text-[11px] font-mono text-amber-300 truncate">{replaceProgressText}</p>
              )}
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setReplaceModal(null)}
                  className="px-3 py-1.5 bg-slate-800 text-slate-300 rounded"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isReplacing}
                  className="px-4 py-1.5 bg-emerald-500 text-slate-950 font-bold rounded disabled:opacity-50"
                >
                  {isReplacing ? 'Replacing...' : 'Replace Asset'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Referenced Asset Delete Confirmation Modal */}
      {deleteConfirmModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-rose-500/40 rounded-xl max-w-md w-full p-5 shadow-2xl space-y-3">
            <div className="flex items-center gap-2 text-rose-400 font-bold text-sm">
              <AlertTriangle className="w-4 h-4" />
              <span>Asset In Use — Confirm Deletion</span>
            </div>
            <p className="text-xs text-slate-300">{deleteConfirmModal.message}</p>
            {deleteConfirmModal.usedIn.length > 0 && (
              <div className="max-h-36 overflow-y-auto space-y-1">
                {deleteConfirmModal.usedIn.map((loc, idx) => (
                  <div key={idx} className="text-[11px] font-mono bg-slate-950 border border-slate-800 px-2 py-1 rounded text-amber-300">
                    {loc}
                  </div>
                ))}
              </div>
            )}
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-800">
              <button
                onClick={() => setDeleteConfirmModal(null)}
                className="px-3 py-1.5 bg-slate-800 text-slate-300 rounded text-xs"
              >
                Keep Asset
              </button>
              <button
                onClick={() => handleAttemptDelete(deleteConfirmModal.item, true)}
                className="px-3 py-1.5 bg-rose-600 hover:bg-rose-500 text-white font-bold rounded text-xs"
              >
                Force Delete Anyway
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Import / Register Local Project File Modal */}
      {importingProjectAsset && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-xl max-w-lg w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <FolderOpen className="w-4 h-4 text-amber-400" />
                {importingProjectAsset.asset.isRegistered
                  ? 'Sync Project Asset Metadata'
                  : 'Register Project Asset in Media Library'}
              </h3>
              <button onClick={() => setImportingProjectAsset(null)} className="text-slate-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800 text-[11px] font-mono space-y-1">
              <div className="text-amber-300 break-all">{importingProjectAsset.asset.fileUrl}</div>
              <div className="text-slate-400">
                Disk: {importingProjectAsset.asset.relativePath} · {formatBytes(importingProjectAsset.asset.fileSize)} · {importingProjectAsset.asset.mimeType}
              </div>
            </div>

            <form onSubmit={handleSubmitImportProjectAsset} className="space-y-3 text-xs">
              <div>
                <label className="block text-slate-300 font-medium mb-1">Asset Title</label>
                <input
                  type="text"
                  required
                  value={importingProjectAsset.title}
                  onChange={(e) =>
                    setImportingProjectAsset((prev) => (prev ? { ...prev, title: e.target.value } : prev))
                  }
                  className="w-full bg-slate-950 border border-slate-800 rounded px-3 py-2 text-white"
                />
              </div>
              <div>
                <label className="block text-slate-300 font-medium mb-1">Alt Text (SEO &amp; Accessibility)</label>
                <input
                  type="text"
                  value={importingProjectAsset.altText}
                  onChange={(e) =>
                    setImportingProjectAsset((prev) => (prev ? { ...prev, altText: e.target.value } : prev))
                  }
                  className="w-full bg-slate-950 border border-slate-800 rounded px-3 py-2 text-white"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-slate-300 font-medium mb-1">Category</label>
                  <select
                    value={importingProjectAsset.category}
                    onChange={(e) =>
                      setImportingProjectAsset((prev) => (prev ? { ...prev, category: e.target.value } : prev))
                    }
                    className="w-full bg-slate-950 border border-slate-800 rounded px-3 py-2 text-white"
                  >
                    <option value="Project Assets">Project Assets</option>
                    {categories
                      .filter((c) => c !== 'All')
                      .map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                  </select>
                </div>
                <div>
                  <label className="block text-slate-300 font-medium mb-1">Tags (comma-separated)</label>
                  <input
                    type="text"
                    value={importingProjectAsset.tags}
                    onChange={(e) =>
                      setImportingProjectAsset((prev) => (prev ? { ...prev, tags: e.target.value } : prev))
                    }
                    placeholder="hero, logo, cameroon"
                    className="w-full bg-slate-950 border border-slate-800 rounded px-3 py-2 text-white"
                  />
                </div>
              </div>
              <div>
                <label className="block text-slate-300 font-medium mb-1">Caption</label>
                <input
                  type="text"
                  value={importingProjectAsset.caption}
                  onChange={(e) =>
                    setImportingProjectAsset((prev) => (prev ? { ...prev, caption: e.target.value } : prev))
                  }
                  className="w-full bg-slate-950 border border-slate-800 rounded px-3 py-2 text-white"
                />
              </div>
              <div>
                <label className="block text-slate-300 font-medium mb-1">Description / Notes</label>
                <input
                  type="text"
                  value={importingProjectAsset.description}
                  onChange={(e) =>
                    setImportingProjectAsset((prev) => (prev ? { ...prev, description: e.target.value } : prev))
                  }
                  className="w-full bg-slate-950 border border-slate-800 rounded px-3 py-2 text-white"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setImportingProjectAsset(null)}
                  className="px-3 py-1.5 bg-slate-800 text-slate-300 rounded"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isImportingProjectAsset}
                  className="px-4 py-1.5 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold rounded disabled:opacity-50"
                >
                  {isImportingProjectAsset
                    ? 'Saving...'
                    : isPickerMode
                      ? 'Save & Use Asset'
                      : 'Save to Media Library'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Video Preview Modal */}
      {previewVideoUrl && (
        <div className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-md flex items-center justify-center p-4">
          <div className="max-w-4xl w-full bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-2xl relative">
            <button
              onClick={() => setPreviewVideoUrl(null)}
              className="absolute top-4 right-4 z-20 p-2 bg-slate-950/80 text-white rounded-full hover:bg-rose-600 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
            <video src={previewVideoUrl} controls autoPlay className="w-full aspect-video object-contain bg-black" />
          </div>
        </div>
      )}
    </div>
  );
}
