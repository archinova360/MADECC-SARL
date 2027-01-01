import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { formatErrorText } from '../lib/formatApiError.ts';
import {
  AlertTriangle,
  ArrowLeftRight,
  CheckCircle2,
  Copy,
  Database,
  Download,
  Edit3,
  Eye,
  FileCode2,
  Globe,
  KeyRound,
  Layers,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { getAuthToken } from '../lib/firebase.ts';
import VisualSiteBuilderStudio from './VisualSiteBuilderStudio.tsx';

type SectionKey =
  | 'overview'
  | 'connections'
  | 'bridges'
  | 'databases'
  | 'domains'
  | 'sync'
  | 'builder';

interface AdapterDescriptor {
  type: string;
  label: string;
  category: string;
  summary: string;
  requiresNodeOnTarget: boolean;
  supportedAuthMethods: string[];
  defaultAuthMethod: string;
  defaultDataOwner: string;
  defaultSyncDirection: string;
  supportedDataTypes: string[];
  hostingNotes: string;
  supportsLiveTest: boolean;
  supportsBrowse: boolean;
  supportsContentPush: boolean;
  downloadableArtifact?: 'php_bridge' | 'wp_plugin';
}

interface FieldMappingRule {
  sourceField: string;
  targetField: string;
  transform: 'none' | 'lowercase' | 'uppercase' | 'strip_html' | 'iso_date' | 'json_stringify';
}

interface IntegrationRecord {
  id: number;
  name: string;
  adapterType: string;
  description: string;
  baseUrl: string;
  authMethod: string;
  credentialHints: Record<string, string | boolean>;
  hasStoredCredentials: boolean;
  config: Record<string, any>;
  dataOwner: string;
  syncDirection: string;
  syncFrequency: string;
  supportedDataTypes: string[];
  fieldMappings: FieldMappingRule[];
  conflictResolution: string;
  status: 'awaiting_credentials' | 'untested' | 'connected' | 'error' | 'restricted';
  lastTestAt: string | null;
  lastTestResult: Record<string, any> | null;
  lastSyncAt: string | null;
  lastError: string | null;
  updatedAt: string;
}

interface SyncRunRow {
  id: number;
  integration_id: number | null;
  integration_name: string;
  adapter_type: string;
  action: string;
  direction: string;
  resource_type: string;
  status: string;
  items_processed: number;
  items_created: number;
  items_updated: number;
  conflicts_detected: number;
  summary: string;
  triggered_by: string | null;
  started_at: string;
}

interface ConflictRow {
  id: number;
  integration_id: number;
  integration_name?: string;
  adapter_type?: string;
  resource_type: string;
  external_id: string;
  local_key: string;
  title: string;
  local_hash: string;
  remote_hash: string;
  local_snapshot: Record<string, any>;
  remote_snapshot: Record<string, any>;
  status: string;
  resolution_action: string | null;
  resolution_note: string | null;
  resolved_by: string | null;
  resolved_at: string | null;
  created_at: string;
}

interface DomainMappingRow {
  id: number;
  domain_name: string;
  registrar_provider: string;
  dns_provider: string;
  hosting_target_type: string;
  target_endpoint: string;
  integration_id: number | null;
  integration_name?: string | null;
  expected_records_json: Array<{ type: string; host: string; value: string }>;
  last_dns_check_at: string | null;
  last_dns_result_json: any;
  ssl_status: string;
  ssl_details_json: any;
  notes: string;
}

interface Props {
  initialSection?: SectionKey;
  onOpenInternalCms?: () => void;
}

const SAMPLE_PG_DDL = `CREATE TABLE "site_pages" (
  "id" SERIAL PRIMARY KEY,
  "slug" VARCHAR(191) NOT NULL UNIQUE,
  "title" TEXT NOT NULL,
  "is_published" BOOLEAN NOT NULL DEFAULT false,
  "metadata" JSONB,
  "created_at" TIMESTAMP WITHOUT TIME ZONE DEFAULT now()
);`;

const SAMPLE_MYSQL_DDL = `CREATE TABLE \`wp_custom_items\` (
  \`id\` INT(11) UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  \`code\` VARCHAR(64) NOT NULL,
  \`active\` TINYINT(1) NOT NULL DEFAULT 1,
  \`payload\` JSON,
  \`body\` LONGTEXT,
  \`updated_at\` DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`;

const DIALECT_MATRIX = [
  { pg: 'SERIAL / BIGSERIAL', mysql: 'INT / BIGINT AUTO_INCREMENT', note: 'Auto-incrementing surrogate keys' },
  { pg: 'JSONB', mysql: 'JSON', note: 'No DEFAULT on JSON in MySQL 5.7' },
  { pg: 'BOOLEAN (true / false)', mysql: 'TINYINT(1) (1 / 0)', note: 'Converted automatically in bridge' },
  { pg: 'TIMESTAMPTZ / TIMESTAMP', mysql: 'DATETIME', note: 'Store UTC across platforms' },
  { pg: 'UUID', mysql: 'CHAR(36)', note: 'Generate in app on older hosts' },
  { pg: 'BYTEA', mysql: 'LONGBLOB', note: 'Prefer cloud URLs over raw blobs' },
  { pg: 'TEXT (indexed)', mysql: 'VARCHAR(191–255)', note: 'utf8mb4 key length limits' },
];

function formatDate(iso: string | null | undefined): string {
  if (!iso) return 'Never';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

function statusMeta(status: string): { label: string; dotClass: string; textClass: string } {
  switch (status) {
    case 'connected':
    case 'valid':
    case 'verified':
    case 'SUCCESS':
    case 'RESOLVED':
      return { label: status.replace(/_/g, ' '), dotClass: 'bg-emerald-400', textClass: 'text-emerald-400' };
    case 'restricted':
    case 'expiring_soon':
    case 'RESTRICTED':
    case 'CONFLICT':
    case 'PENDING':
      return { label: status.replace(/_/g, ' '), dotClass: 'bg-amber-400', textClass: 'text-amber-400' };
    case 'error':
    case 'expired':
    case 'invalid_chain':
    case 'FAILED':
      return { label: status.replace(/_/g, ' '), dotClass: 'bg-rose-400', textClass: 'text-rose-400' };
    case 'untested':
    case 'unchecked':
      return { label: status.replace(/_/g, ' '), dotClass: 'bg-sky-400', textClass: 'text-sky-400' };
    default:
      return { label: status.replace(/_/g, ' '), dotClass: 'bg-slate-500', textClass: 'text-slate-400' };
  }
}

async function apiHeaders(json = true): Promise<Record<string, string>> {
  const token = await getAuthToken();
  const h: Record<string, string> = {};
  if (json) h['Content-Type'] = 'application/json';
  if (token) h['Authorization'] = `Bearer ${token}`;
  return h;
}

function triggerFileDownload(filename: string, mime: string, text: string) {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function AdminUniversalIntegrationsHub({
  initialSection = 'overview',
  onOpenInternalCms,
}: Props) {
  const [section, setSection] = useState<SectionKey>(initialSection);
  useEffect(() => {
    setSection(initialSection);
  }, [initialSection]);

  const [notice, setNotice] = useState<{ kind: 'success' | 'error' | 'info'; message: string } | null>(null);
  const notify = useCallback((kind: 'success' | 'error' | 'info', message: unknown) => {
    setNotice({ kind, message: formatErrorText(message, kind === 'error' ? 'Operation failed.' : '') });
  }, []);

  // Core state
  const [catalog, setCatalog] = useState<AdapterDescriptor[]>([]);
  const [persistentKeyOk, setPersistentKeyOk] = useState<boolean>(true);
  const [integrations, setIntegrations] = useState<IntegrationRecord[]>([]);
  const [runs, setRuns] = useState<SyncRunRow[]>([]);
  const [conflicts, setConflicts] = useState<ConflictRow[]>([]);
  const [domains, setDomains] = useState<DomainMappingRow[]>([]);
  const [reportData, setReportData] = useState<any>(null);
  const [reportMarkdown, setReportMarkdown] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Action busy flags
  const [testingId, setTestingId] = useState<number | null>(null);
  const [syncingId, setSyncingId] = useState<number | null>(null);
  const [verifyingDomainId, setVerifyingDomainId] = useState<number | null>(null);
  const [resolvingConflictId, setResolvingConflictId] = useState<number | null>(null);
  const [conflictNotes, setConflictNotes] = useState<Record<number, string>>({});

  // Connections filter & modal
  const [catFilter, setCatFilter] = useState<string>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingRow, setEditingRow] = useState<IntegrationRecord | null>(null);
  const [formState, setFormState] = useState<any>({
    name: '',
    adapterType: 'wordpress_rest',
    description: '',
    baseUrl: '',
    authMethod: 'app_password',
    dataOwner: 'external_platform',
    syncDirection: 'manual_only',
    syncFrequency: 'manual',
    conflictResolution: 'manual_review',
    config: {},
    credentials: {},
    fieldMappings: [] as FieldMappingRule[],
    clearCredentials: false,
  });
  const [savingForm, setSavingForm] = useState(false);

  // Remote browser drawer
  const [browseTarget, setBrowseTarget] = useState<IntegrationRecord | null>(null);
  const [browseType, setBrowseType] = useState('pages');
  const [browseSearch, setBrowseSearch] = useState('');
  const [browseLoading, setBrowseLoading] = useState(false);
  const [browseResult, setBrowseResult] = useState<{ items: any[]; total: number; message: string; ok: boolean } | null>(null);

  // Bridges state
  const [generatedSecret, setGeneratedSecret] = useState<string>('');
  const [generatingSecret, setGeneratingSecret] = useState(false);
  const [downloadingArtifact, setDownloadingArtifact] = useState<string | null>(null);

  // Database translator state
  const [sqlDirection, setSqlDirection] = useState<'pg_to_mysql' | 'mysql_to_pg'>('pg_to_mysql');
  const [sqlInput, setSqlInput] = useState<string>(SAMPLE_PG_DDL);
  const [sqlOutput, setSqlOutput] = useState<string>('');
  const [sqlMappings, setSqlMappings] = useState<string[]>([]);
  const [sqlWarnings, setSqlWarnings] = useState<string[]>([]);
  const [translatingSql, setTranslatingSql] = useState(false);

  // Domain modal state
  const [domainModalOpen, setDomainModalOpen] = useState(false);
  const [expandedDomainId, setExpandedDomainId] = useState<number | null>(null);
  const [domainForm, setDomainForm] = useState({
    domainName: '',
    registrarProvider: 'cloudflare',
    dnsProvider: 'cloudflare',
    hostingTargetType: 'madecc_node',
    targetEndpoint: '',
    integrationId: '',
    notes: '',
    expectedRecords: [] as Array<{ type: string; host: string; value: string }>,
  });
  const [savingDomain, setSavingDomain] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const headers = await apiHeaders(false);
      const [catRes, intRes, repRes, runRes, confRes, domRes] = await Promise.all([
        fetch('/api/admin/integrations/catalog', { headers }),
        fetch('/api/admin/integrations', { headers }),
        fetch('/api/admin/integrations/implementation-report', { headers }),
        fetch('/api/admin/integrations/runs', { headers }),
        fetch('/api/admin/integrations/conflicts', { headers }),
        fetch('/api/admin/integrations/domains', { headers }),
      ]);

      if (catRes.ok) {
        const d = await catRes.json();
        setCatalog(d.adapters || []);
        setPersistentKeyOk(Boolean(d.persistentEncryptionKeyConfigured));
      }
      if (intRes.ok) {
        const d = await intRes.json();
        setIntegrations(d.integrations || []);
      }
      if (repRes.ok) {
        const d = await repRes.json();
        setReportData(d.report || null);
        setReportMarkdown(d.markdown || '');
      }
      if (runRes.ok) {
        const d = await runRes.json();
        setRuns(d.runs || []);
      }
      if (confRes.ok) {
        const d = await confRes.json();
        setConflicts(d.conflicts || []);
      }
      if (domRes.ok) {
        const d = await domRes.json();
        setDomains(d.domains || []);
      }
    } catch (err: any) {
      setLoadError(err?.message || 'Unable to load integration workspace.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const pendingConflictsCount = useMemo(
    () => conflicts.filter((c) => c.status === 'PENDING').length,
    [conflicts]
  );

  const openCreateModal = (adapterType: string) => {
    const desc = catalog.find((a) => a.type === adapterType) || catalog[0];
    setEditingRow(null);
    setFormState({
      name: desc ? desc.label : '',
      adapterType: desc ? desc.type : adapterType,
      description: '',
      baseUrl: '',
      authMethod: desc?.defaultAuthMethod || 'manual',
      dataOwner: desc?.defaultDataOwner || 'external_platform',
      syncDirection: desc?.defaultSyncDirection || 'manual_only',
      syncFrequency: 'manual',
      conflictResolution: 'manual_review',
      config: adapterType === 'domain_dns' ? { provider: 'cloudflare' } : adapterType === 'mysql_mariadb' ? { port: 3306 } : {},
      credentials: {},
      fieldMappings: [],
      clearCredentials: false,
    });
    setModalOpen(true);
  };

  const openEditModal = (row: IntegrationRecord) => {
    setEditingRow(row);
    setFormState({
      name: row.name,
      adapterType: row.adapterType,
      description: row.description || '',
      baseUrl: row.baseUrl || '',
      authMethod: row.authMethod,
      dataOwner: row.dataOwner,
      syncDirection: row.syncDirection,
      syncFrequency: row.syncFrequency,
      conflictResolution: row.conflictResolution,
      config: { ...(row.config || {}) },
      credentials: {},
      fieldMappings: Array.isArray(row.fieldMappings) ? row.fieldMappings.map((m) => ({ ...m })) : [],
      clearCredentials: false,
    });
    setModalOpen(true);
  };

  const handleSaveIntegration = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formState.name.trim()) {
      notify('error', 'Integration name is required.');
      return;
    }
    setSavingForm(true);
    try {
      const headers = await apiHeaders(true);
      const url = editingRow
        ? `/api/admin/integrations/${editingRow.id}`
        : '/api/admin/integrations';
      const res = await fetch(url, {
        method: editingRow ? 'PUT' : 'POST',
        headers,
        body: JSON.stringify(formState),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        notify('error', data.error || 'Failed to save integration.');
        return;
      }
      setModalOpen(false);
      notify(
        'success',
        editingRow
          ? `Updated "${data.integration.name}". Run Test Connection to verify changes.`
          : `Saved "${data.integration.name}" as ${data.integration.status.replace('_', ' ')}. Run Test Connection to verify.`
      );
      await loadAll();
    } catch (err: any) {
      notify('error', err?.message || 'Save request failed.');
    } finally {
      setSavingForm(false);
    }
  };

  const handleDeleteIntegration = async (row: IntegrationRecord) => {
    try {
      const headers = await apiHeaders(false);
      const res = await fetch(`/api/admin/integrations/${row.id}`, { method: 'DELETE', headers });
      const data = await res.json();
      if (!res.ok || !data.success) {
        notify('error', data.error || 'Delete failed.');
        return;
      }
      notify('success', `Removed "${row.name}".`);
      await loadAll();
    } catch (err: any) {
      notify('error', err?.message || 'Delete request failed.');
    }
  };

  const handleTestConnection = async (row: IntegrationRecord) => {
    setTestingId(row.id);
    try {
      const headers = await apiHeaders(true);
      const res = await fetch(`/api/admin/integrations/${row.id}/test`, { method: 'POST', headers });
      const data = await res.json();
      if (!res.ok || !data.success) {
        notify('error', data.error || 'Live connection test failed.');
        return;
      }
      const outcome = data.outcome;
      notify(
        outcome.ok ? 'success' : outcome.status === 'restricted' ? 'info' : 'error',
        `${row.name}: ${outcome.message} (${outcome.latencyMs} ms)`
      );
      await loadAll();
    } catch (err: any) {
      notify('error', err?.message || 'Connection test request failed.');
    } finally {
      setTestingId(null);
    }
  };

  const handleRunBrowse = async (row: IntegrationRecord, resourceType = browseType, search = browseSearch) => {
    setBrowseTarget(row);
    setBrowseType(resourceType);
    setBrowseLoading(true);
    try {
      const headers = await apiHeaders(true);
      const res = await fetch(`/api/admin/integrations/${row.id}/browse`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ resourceType, page: 1, perPage: 20, search }),
      });
      const data = await res.json();
      setBrowseResult({
        ok: Boolean(data.ok),
        items: Array.isArray(data.items) ? data.items : [],
        total: Number(data.total || 0),
        message: data.message || data.error || '',
      });
    } catch (err: any) {
      setBrowseResult({ ok: false, items: [], total: 0, message: err?.message || 'Browse request failed.' });
    } finally {
      setBrowseLoading(false);
    }
  };

  const handleRunSync = async (row: IntegrationRecord) => {
    setSyncingId(row.id);
    try {
      const defaultType = row.adapterType === 'neon_postgres' ? 'tables' : row.adapterType === 'domain_dns' ? 'zones' : 'pages';
      const headers = await apiHeaders(true);
      const res = await fetch(`/api/admin/integrations/${row.id}/sync`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ resourceType: defaultType }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        notify('error', data.error || 'Sync failed.');
        return;
      }
      notify(data.stats?.conflicts > 0 ? 'info' : 'success', data.summary);
      await loadAll();
    } catch (err: any) {
      notify('error', err?.message || 'Sync request failed.');
    } finally {
      setSyncingId(null);
    }
  };

  const handleGenerateHmac = async () => {
    setGeneratingSecret(true);
    try {
      const headers = await apiHeaders(true);
      const res = await fetch('/api/admin/integrations/secrets/generate-hmac', { method: 'POST', headers });
      const data = await res.json();
      if (res.ok && data.secret) {
        setGeneratedSecret(data.secret);
        notify('success', 'Generated a new cryptographically random HMAC-SHA256 shared secret.');
      } else {
        notify('error', data.error || 'Could not generate secret.');
      }
    } catch (err: any) {
      notify('error', err?.message || 'Secret request failed.');
    } finally {
      setGeneratingSecret(false);
    }
  };

  const handleDownloadBridge = async (kind: 'php-bridge' | 'wp-plugin') => {
    setDownloadingArtifact(kind);
    try {
      const headers = await apiHeaders(false);
      const res = await fetch(`/api/admin/integrations/artifacts/${kind}`, { headers });
      if (!res.ok) {
        notify('error', `Download failed with HTTP ${res.status}.`);
        return;
      }
      const text = await res.text();
      const filename = kind === 'php-bridge' ? 'madecc-php-bridge.php' : 'madecc-wp-connector.php';
      triggerFileDownload(filename, 'application/x-httpd-php; charset=utf-8', text);
      notify('success', `Downloaded ${filename}. Insert your shared HMAC secret before uploading.`);
    } catch (err: any) {
      notify('error', err?.message || 'Download request failed.');
    } finally {
      setDownloadingArtifact(null);
    }
  };

  const handleTranslateSql = async () => {
    if (!sqlInput.trim()) return;
    setTranslatingSql(true);
    try {
      const headers = await apiHeaders(true);
      const res = await fetch('/api/admin/integrations/db-mapper/translate', {
        method: 'POST',
        headers,
        body: JSON.stringify({ sql: sqlInput, direction: sqlDirection }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        notify('error', data.error || 'SQL translation failed.');
        return;
      }
      setSqlOutput(data.translatedSql || '');
      setSqlMappings(Array.isArray(data.mappingsApplied) ? data.mappingsApplied : []);
      setSqlWarnings(Array.isArray(data.warnings) ? data.warnings : []);
    } catch (err: any) {
      notify('error', err?.message || 'Translation request failed.');
    } finally {
      setTranslatingSql(false);
    }
  };

  const handleSaveDomain = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!domainForm.domainName.trim()) {
      notify('error', 'Enter a domain name.');
      return;
    }
    setSavingDomain(true);
    try {
      const headers = await apiHeaders(true);
      const res = await fetch('/api/admin/integrations/domains', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          ...domainForm,
          integrationId: domainForm.integrationId ? Number(domainForm.integrationId) : null,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        notify('error', data.error || 'Failed to save domain.');
        return;
      }
      setDomainModalOpen(false);
      setDomainForm({
        domainName: '',
        registrarProvider: 'cloudflare',
        dnsProvider: 'cloudflare',
        hostingTargetType: 'madecc_node',
        targetEndpoint: '',
        integrationId: '',
        notes: '',
        expectedRecords: [],
      });
      notify('success', `Saved domain ${data.domain.domain_name}. Run Verify DNS & SSL to inspect live records.`);
      await loadAll();
    } catch (err: any) {
      notify('error', err?.message || 'Save domain failed.');
    } finally {
      setSavingDomain(false);
    }
  };

  const handleVerifyDomain = async (dom: DomainMappingRow) => {
    setVerifyingDomainId(dom.id);
    try {
      const headers = await apiHeaders(true);
      const res = await fetch(`/api/admin/integrations/domains/${dom.id}/verify`, { method: 'POST', headers });
      const data = await res.json();
      if (!res.ok || !data.success) {
        notify('error', data.error || 'DNS/SSL verification failed.');
        return;
      }
      setExpandedDomainId(dom.id);
      notify(
        data.verification?.sslStatus === 'valid' ? 'success' : 'info',
        `${dom.domain_name}: DNS ${data.verification?.dnsResolved ? 'resolved' : 'unresolved'} · SSL ${data.verification?.sslStatus}`
      );
      await loadAll();
    } catch (err: any) {
      notify('error', err?.message || 'Verification request failed.');
    } finally {
      setVerifyingDomainId(null);
    }
  };

  const handleDeleteDomain = async (dom: DomainMappingRow) => {
    try {
      const headers = await apiHeaders(false);
      const res = await fetch(`/api/admin/integrations/domains/${dom.id}`, { method: 'DELETE', headers });
      if (res.ok) {
        notify('success', `Removed ${dom.domain_name}.`);
        await loadAll();
      }
    } catch {
      notify('error', 'Failed to delete domain.');
    }
  };

  const handleResolveConflict = async (c: ConflictRow, action: 'keep_madecc' | 'accept_external' | 'skip') => {
    setResolvingConflictId(c.id);
    try {
      const headers = await apiHeaders(true);
      const res = await fetch(`/api/admin/integrations/conflicts/${c.id}/resolve`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ action, note: conflictNotes[c.id] || '' }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        notify('error', data.error || 'Could not resolve conflict.');
        return;
      }
      notify('success', `Conflict #${c.id} resolved (${action.replace('_', ' ')}).`);
      await loadAll();
    } catch (err: any) {
      notify('error', err?.message || 'Resolution failed.');
    } finally {
      setResolvingConflictId(null);
    }
  };

  const selectedDescriptor = useMemo(
    () => catalog.find((a) => a.type === formState.adapterType),
    [catalog, formState.adapterType]
  );

  const filteredCatalog = useMemo(
    () => (catFilter === 'all' ? catalog : catalog.filter((a) => a.category === catFilter)),
    [catalog, catFilter]
  );

  const navItems: Array<{ key: SectionKey; label: string; count?: number }> = [
    { key: 'overview', label: 'Overview & Report' },
    { key: 'connections', label: 'Connections', count: integrations.length || undefined },
    { key: 'bridges', label: 'PHP & WP Bridges' },
    { key: 'databases', label: 'Database Mapper' },
    { key: 'domains', label: 'Domains & SSL', count: domains.length || undefined },
    { key: 'sync', label: 'Sync & Conflicts', count: pendingConflictsCount || undefined },
    { key: 'builder', label: 'Visual Site Builder' },
  ];

  const copyText = (text: string, label: string) => {
    navigator.clipboard?.writeText(text).then(
      () => notify('success', `${label} copied to clipboard.`),
      () => notify('error', 'Clipboard access unavailable in this browser.')
    );
  };

  return (
    <div className="space-y-6 text-slate-100">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-white">
            {section === 'builder' ? 'Visual Site Builder & Exporter' : 'Universal Platform Integrations'}
          </h2>
          <p className="text-sm text-slate-400 mt-1 max-w-3xl">
            Connect WordPress, shared PHP/InfinityFree hosts, external MySQL/MariaDB databases, object storage, and domain registrars while keeping MADECC GROUP&rsquo;s Node.js, Express, React, and Neon PostgreSQL core intact.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadAll()}
          disabled={loading}
          className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-200 border border-slate-700 rounded-lg hover:bg-slate-800 disabled:opacity-50 transition-colors"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh Status
        </button>
      </div>

      {/* Persistent Underline Navigation */}
      <nav className="flex items-center gap-6 overflow-x-auto border-b border-slate-800">
        {navItems.map((tab) => {
          const active = section === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setSection(tab.key)}
              className={`pb-3 text-sm font-medium whitespace-nowrap border-b-2 transition-colors inline-flex items-center gap-2 ${
                active
                  ? 'border-amber-500 text-amber-400'
                  : 'border-transparent text-slate-400 hover:text-slate-100'
              }`}
            >
              <span>{tab.label}</span>
              {typeof tab.count === 'number' && (
                <span className={`text-xs font-mono tabular-nums ${tab.key === 'sync' ? 'text-amber-400' : 'text-slate-500'}`}>
                  {tab.count}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Inline Feedback Banner */}
      {notice && (
        <div
          className={`flex items-start justify-between gap-3 px-4 py-3 rounded-xl border text-sm ${
            notice.kind === 'success'
              ? 'bg-emerald-950/30 border-emerald-800/70 text-emerald-200'
              : notice.kind === 'error'
                ? 'bg-rose-950/30 border-rose-800/70 text-rose-200'
                : 'bg-amber-950/30 border-amber-800/70 text-amber-200'
          }`}
        >
          <span>{notice.message}</span>
          <button type="button" onClick={() => setNotice(null)} className="text-current opacity-70 hover:opacity-100">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {!persistentKeyOk && (
        <div className="flex items-start gap-3 px-4 py-3 rounded-xl border border-amber-800/60 bg-amber-950/20 text-xs text-amber-200">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
          <div>
            <span className="font-semibold">Ephemeral encryption key active:</span> Set{' '}
            <code className="font-mono text-amber-300">INTEGRATION_ENCRYPTION_KEY</code> in your server environment so stored external credentials remain decryptable after server restarts.
          </div>
        </div>
      )}

      {loadError && (
        <div className="px-4 py-3 rounded-xl border border-rose-800/70 bg-rose-950/30 text-sm text-rose-200">
          {loadError}
        </div>
      )}

      {/* ==================== 1. OVERVIEW & REPORT ==================== */}
      {section === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              {
                label: 'Verified Connected',
                value: reportData?.externalIntegrationsSummary?.connected ?? 0,
                hint: `of ${reportData?.externalIntegrationsSummary?.total ?? 0} registered`,
              },
              {
                label: 'Awaiting Credentials',
                value:
                  (reportData?.externalIntegrationsSummary?.awaiting_credentials ?? 0) +
                  (reportData?.externalIntegrationsSummary?.untested ?? 0),
                hint: 'never marked connected until tested',
              },
              {
                label: 'Pending Conflicts',
                value: reportData?.operationsSummary?.pendingConflicts ?? pendingConflictsCount,
                hint: 'manual review required',
              },
              {
                label: 'Tracked Domains',
                value: reportData?.operationsSummary?.domainsTracked ?? domains.length,
                hint: `${reportData?.operationsSummary?.domainsWithValidSsl ?? 0} valid SSL`,
              },
            ].map((kpi) => (
              <div key={kpi.label} className="border border-slate-800 bg-slate-900/70 rounded-xl p-5">
                <div className="text-xs font-medium text-slate-400">{kpi.label}</div>
                <div className="text-3xl font-bold text-white tabular-nums mt-2">{kpi.value}</div>
                <div className="text-xs text-slate-500 mt-1">{kpi.hint}</div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Central Stack Health */}
            <div className="lg:col-span-6 border border-slate-800 bg-slate-900/70 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-semibold text-white">Central MADECC Stack</h3>
                  <p className="text-xs text-slate-400 mt-0.5">Preserved as the authoritative core platform</p>
                </div>
                <ShieldCheck className="w-4 h-4 text-amber-400" />
              </div>
              <div className="divide-y divide-slate-800/80 text-sm">
                {[
                  { k: 'Runtime', v: reportData?.existingStack?.runtime || 'Node.js' },
                  { k: 'Backend', v: reportData?.existingStack?.backend || 'Express.js' },
                  { k: 'Frontend', v: reportData?.existingStack?.frontend || 'React + TSX + TypeScript' },
                  { k: 'Primary Database', v: reportData?.existingStack?.primaryDatabase || 'Checking…' },
                  { k: 'Cloudinary Media CDN', v: reportData?.existingStack?.cloudinary || 'unconfigured' },
                  { k: 'Supabase Storage', v: reportData?.existingStack?.supabase || 'unconfigured' },
                  { k: 'SMTP Mail', v: reportData?.existingStack?.smtp || 'unconfigured' },
                  { k: 'Credential Vault Key', v: reportData?.existingStack?.encryptionKey || 'checking' },
                ].map((row) => (
                  <div key={row.k} className="px-5 py-3 flex items-center justify-between gap-4">
                    <span className="text-slate-400 text-xs">{row.k}</span>
                    <span className="text-slate-100 text-xs font-mono text-right">{row.v}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Live Implementation Report */}
            <div className="lg:col-span-6 border border-slate-800 bg-slate-900/70 rounded-xl overflow-hidden flex flex-col">
              <div className="px-5 py-4 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-white">Live Implementation Report</h3>
                  <p className="text-xs text-slate-400 mt-0.5 font-mono">
                    {reportData?.generatedAt ? formatDate(reportData.generatedAt) : 'Computing…'}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={!reportMarkdown}
                    onClick={() => triggerFileDownload('madecc-compatibility-report.md', 'text/markdown; charset=utf-8', reportMarkdown)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-200 border border-slate-700 rounded-lg hover:bg-slate-800 disabled:opacity-40"
                  >
                    <Download className="w-3.5 h-3.5" /> Markdown
                  </button>
                  <button
                    type="button"
                    disabled={!reportData}
                    onClick={() => triggerFileDownload('madecc-compatibility-report.json', 'application/json; charset=utf-8', JSON.stringify(reportData, null, 2))}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-200 border border-slate-700 rounded-lg hover:bg-slate-800 disabled:opacity-40"
                  >
                    <Download className="w-3.5 h-3.5" /> JSON
                  </button>
                </div>
              </div>

              <div className="p-5 space-y-4 text-xs flex-1">
                <div>
                  <div className="font-semibold text-slate-200 mb-2">Open Items &amp; Honest Notes</div>
                  <ul className="space-y-1.5 text-slate-300">
                    {(reportData?.actionItemsAndLimitations || []).map((item: string, idx: number) => (
                      <li key={idx} className="flex items-start gap-2">
                        <span className="text-amber-400 mt-0.5">·</span>
                        <span>{item}</span>
                      </li>
                    ))}
                    {(!reportData?.actionItemsAndLimitations || reportData.actionItemsAndLimitations.length === 0) && (
                      <li className="text-emerald-400">No open warnings detected.</li>
                    )}
                  </ul>
                </div>

                <div className="pt-3 border-t border-slate-800">
                  <div className="font-semibold text-slate-200 mb-2">Active Compatibility Modules</div>
                  <ul className="space-y-1.5 text-slate-400">
                    {(reportData?.completedModules || []).map((m: string, idx: number) => (
                      <li key={idx} className="flex items-start gap-2">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                        <span>{m}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==================== 2. CONNECTIONS ==================== */}
      {section === 'connections' && (
        <div className="space-y-6">
          {/* Registered Integrations Table */}
          <div className="border border-slate-800 bg-slate-900/70 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-white">Registered Platforms</h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Credentials are encrypted server-side with AES-256-GCM and never returned to the browser.
                </p>
              </div>
              <button
                type="button"
                onClick={() => openCreateModal('wordpress_rest')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-amber-500 text-slate-950 rounded-lg hover:bg-amber-400 transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Integration
              </button>
            </div>

            {integrations.length === 0 ? (
              <div className="px-5 py-12 text-center">
                <p className="text-sm text-slate-300">No external platforms have been registered yet.</p>
                <p className="text-xs text-slate-500 mt-1">
                  Pick any of the 10 modular adapters below to configure credentials and run a live connection test.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-800 text-slate-400">
                    <tr>
                      <th className="px-5 py-3 font-medium">Platform</th>
                      <th className="px-4 py-3 font-medium">Adapter &amp; Policy</th>
                      <th className="px-4 py-3 font-medium">Live Status</th>
                      <th className="px-4 py-3 font-medium">Last Verified</th>
                      <th className="px-5 py-3 font-medium text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/80">
                    {integrations.map((row) => {
                      const sm = statusMeta(row.status);
                      const desc = catalog.find((c) => c.type === row.adapterType);
                      return (
                        <tr key={row.id} className="hover:bg-slate-800/30 transition-colors">
                          <td className="px-5 py-3.5">
                            <div className="font-semibold text-slate-100 text-sm">{row.name}</div>
                            <div className="text-slate-400 font-mono text-[11px] truncate max-w-xs mt-0.5">
                              {row.baseUrl || row.config?.host || row.config?.provider || 'Uses server environment'}
                            </div>
                            {row.lastError && row.status !== 'connected' && (
                              <div className="text-[11px] text-amber-300/90 mt-1 max-w-sm line-clamp-2">
                                {formatErrorText(row.lastError, '')}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3.5 text-slate-300">
                            <div>{desc?.label || row.adapterType}</div>
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              Owner: {row.dataOwner.replace(/_/g, ' ')} · {row.syncDirection.replace(/_/g, ' ')} · {row.syncFrequency}
                            </div>
                          </td>
                          <td className="px-4 py-3.5">
                            <span className={`inline-flex items-center gap-1.5 font-medium capitalize ${sm.textClass}`}>
                              <span className={`w-1.5 h-1.5 rounded-full ${sm.dotClass}`} />
                              {sm.label}
                            </span>
                            {row.lastTestResult?.detectedVersion && (
                              <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                                {row.lastTestResult.detectedVersion}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3.5 text-slate-400 font-mono tabular-nums whitespace-nowrap">
                            <div>{formatDate(row.lastTestAt)}</div>
                            {row.lastSyncAt && (
                              <div className="text-[11px] text-slate-500">Sync: {formatDate(row.lastSyncAt)}</div>
                            )}
                          </td>
                          <td className="px-5 py-3.5">
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                disabled={testingId === row.id}
                                onClick={() => void handleTestConnection(row)}
                                className="px-2.5 py-1.5 text-[11px] font-medium text-amber-300 border border-amber-500/40 rounded-lg hover:bg-amber-500/10 disabled:opacity-40"
                              >
                                {testingId === row.id ? 'Testing…' : 'Test'}
                              </button>
                              {desc?.supportsBrowse && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleRunBrowse(
                                      row,
                                      row.adapterType === 'neon_postgres' ? 'tables' : row.adapterType === 'domain_dns' ? 'zones' : 'pages',
                                      ''
                                    )
                                  }
                                  className="px-2.5 py-1.5 text-[11px] font-medium text-slate-200 border border-slate-700 rounded-lg hover:bg-slate-800"
                                >
                                  Browse
                                </button>
                              )}
                              {desc?.supportsBrowse && (
                                <button
                                  type="button"
                                  disabled={syncingId === row.id || row.status !== 'connected'}
                                  onClick={() => void handleRunSync(row)}
                                  title={row.status !== 'connected' ? 'Verify connection first' : 'Run controlled hash-checked sync'}
                                  className="px-2.5 py-1.5 text-[11px] font-medium text-slate-200 border border-slate-700 rounded-lg hover:bg-slate-800 disabled:opacity-35"
                                >
                                  {syncingId === row.id ? 'Syncing…' : 'Sync'}
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => openEditModal(row)}
                                className="p-1.5 text-slate-400 hover:text-slate-100 border border-slate-700 rounded-lg hover:bg-slate-800"
                                title="Edit settings"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDeleteIntegration(row)}
                                className="p-1.5 text-slate-400 hover:text-rose-400 border border-slate-700 rounded-lg hover:bg-slate-800"
                                title="Delete integration"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* 10-Adapter Modular Directory */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-white">Supported Platform Adapters ({catalog.length})</h3>
                <p className="text-xs text-slate-400">External hosts keep their native stack — Node.js is never required on target servers.</p>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-xs">
                {[
                  { id: 'all', label: 'All' },
                  { id: 'cms', label: 'CMS' },
                  { id: 'hosting_bridge', label: 'Hosting Bridge' },
                  { id: 'database', label: 'Database' },
                  { id: 'storage', label: 'Storage' },
                  { id: 'domain_dns', label: 'Domain & DNS' },
                  { id: 'api', label: 'REST API' },
                ].map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setCatFilter(f.id)}
                    className={`transition-colors ${
                      catFilter === f.id ? 'text-amber-400 font-semibold' : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filteredCatalog.map((adapter) => (
                <div
                  key={adapter.type}
                  className="border border-slate-800 bg-slate-900/70 rounded-xl p-5 flex flex-col justify-between gap-4"
                >
                  <div>
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <h4 className="text-sm font-semibold text-white">{adapter.label}</h4>
                        <div className="text-[11px] text-slate-500 mt-0.5 capitalize">
                          {adapter.category.replace('_', ' ')} · Auth: {adapter.supportedAuthMethods.map((m) => m.replace('_', ' ')).join(', ')}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => openCreateModal(adapter.type)}
                        className="shrink-0 px-3 py-1.5 text-xs font-medium text-amber-400 border border-amber-500/40 rounded-lg hover:bg-amber-500/10"
                      >
                        Configure
                      </button>
                    </div>
                    <p className="text-xs text-slate-300 leading-relaxed mt-3">{adapter.summary}</p>
                  </div>
                  <div className="pt-3 border-t border-slate-800/80 flex items-center justify-between gap-2 text-[11px] text-slate-400">
                    <span className="truncate">{adapter.hostingNotes}</span>
                    {adapter.downloadableArtifact && (
                      <button
                        type="button"
                        onClick={() => setSection('bridges')}
                        className="shrink-0 text-amber-400 hover:underline font-medium"
                      >
                        Get Bridge
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ==================== 3. PHP & WORDPRESS BRIDGES ==================== */}
      {section === 'bridges' && (
        <div className="space-y-6">
          <div className="border border-slate-800 bg-slate-900/70 rounded-xl p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-amber-400" />
                  HMAC-SHA256 Shared Pairing Secret
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Generate a fresh 192-bit secret, paste it into your uploaded bridge script, and store the same value inside the encrypted MADECC integration record.
                </p>
              </div>
              <button
                type="button"
                disabled={generatingSecret}
                onClick={() => void handleGenerateHmac()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-amber-500 text-slate-950 rounded-lg hover:bg-amber-400 disabled:opacity-50"
              >
                {generatingSecret ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <KeyRound className="w-3.5 h-3.5" />}
                Generate New Secret
              </button>
            </div>
            {generatedSecret && (
              <div className="flex items-center gap-2 bg-slate-950 border border-slate-700 rounded-lg px-3 py-2">
                <code className="flex-1 text-xs font-mono text-amber-300 break-all">{generatedSecret}</code>
                <button
                  type="button"
                  onClick={() => copyText(generatedSecret, 'Shared secret')}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs text-slate-200 border border-slate-700 rounded hover:bg-slate-800"
                >
                  <Copy className="w-3.5 h-3.5" /> Copy
                </button>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Standalone PHP / InfinityFree Bridge */}
            <div className="border border-slate-800 bg-slate-900/70 rounded-xl p-6 flex flex-col justify-between gap-5">
              <div className="space-y-3">
                <div className="flex items-center gap-2 text-amber-400 text-xs font-semibold">
                  <FileCode2 className="w-4 h-4" />
                  PHP 7.4 – 8.4 · Zero Dependencies
                </div>
                <h3 className="text-lg font-semibold text-white">Standalone PHP / InfinityFree Bridge</h3>
                <p className="text-xs text-slate-300 leading-relaxed">
                  Single-file script (<code className="font-mono text-slate-200">madecc-php-bridge.php</code>) for shared PHP hosting such as InfinityFree, cPanel, or Plesk. Connects to local MySQL/MariaDB via prepared PDO statements or operates in filesystem-only mode for synced HTML pages.
                </p>
                <div className="pt-2 border-t border-slate-800 space-y-1.5 text-xs text-slate-400">
                  <div>· Constant-time HMAC-SHA256 verification with 300 s timestamp + nonce replay guard</div>
                  <div>· Actions: health, db_schema, content_list, sync_push, export_package, import_package, files_list</div>
                  <div>· Built-in conflict detection (HTTP 409) when remote content hash diverges</div>
                  <div>· No Composer, no Node.js, no SSH required</div>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={downloadingArtifact === 'php-bridge'}
                  onClick={() => void handleDownloadBridge('php-bridge')}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-amber-500 text-slate-950 rounded-lg hover:bg-amber-400 disabled:opacity-50"
                >
                  {downloadingArtifact === 'php-bridge' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                  Download madecc-php-bridge.php
                </button>
                <button
                  type="button"
                  onClick={() => openCreateModal('php_bridge')}
                  className="px-3.5 py-2 text-xs font-medium text-slate-200 border border-slate-700 rounded-lg hover:bg-slate-800"
                >
                  Register Bridge URL
                </button>
              </div>
            </div>

            {/* WordPress Connector Plugin */}
            <div className="border border-slate-800 bg-slate-900/70 rounded-xl p-6 flex flex-col justify-between gap-5">
              <div className="space-y-3">
                <div className="flex items-center gap-2 text-amber-400 text-xs font-semibold">
                  <Layers className="w-4 h-4" />
                  WordPress 5.8+ · REST API Extension
                </div>
                <h3 className="text-lg font-semibold text-white">MADECC WordPress Connector Plugin</h3>
                <p className="text-xs text-slate-300 leading-relaxed">
                  Optional lightweight plugin (<code className="font-mono text-slate-200">madecc-wp-connector.php</code>) extending standard WordPress REST API v2 with HMAC-signed navigation menu, post-type schema, health, and sanitized sync endpoints.
                </p>
                <div className="pt-2 border-t border-slate-800 space-y-1.5 text-xs text-slate-400">
                  <div>· Registers <code className="font-mono text-slate-300">/wp-json/madecc-connector/v1/*</code> routes</div>
                  <div>· Supports both WordPress Application Passwords and HMAC-SHA256 pairing</div>
                  <div>· Transient-backed nonce replay protection and <code className="font-mono text-slate-300">wp_kses_post</code> sanitization</div>
                  <div>· Keeps your existing WordPress theme, plugins, and MySQL database untouched</div>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={downloadingArtifact === 'wp-plugin'}
                  onClick={() => void handleDownloadBridge('wp-plugin')}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-amber-500 text-slate-950 rounded-lg hover:bg-amber-400 disabled:opacity-50"
                >
                  {downloadingArtifact === 'wp-plugin' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                  Download madecc-wp-connector.php
                </button>
                <button
                  type="button"
                  onClick={() => openCreateModal('wordpress_plugin')}
                  className="px-3.5 py-2 text-xs font-medium text-slate-200 border border-slate-700 rounded-lg hover:bg-slate-800"
                >
                  Register WP Site
                </button>
              </div>
            </div>
          </div>

          <div className="border border-slate-800 bg-slate-900/70 rounded-xl p-5 text-xs text-slate-300 space-y-1.5">
            <div className="font-semibold text-white">InfinityFree &amp; Free Shared Hosting Guidance</div>
            <p className="text-slate-400 leading-relaxed">
              Free shared hosting tiers typically enforce two platform restrictions: (1) MySQL accepts connections only from the hosting container itself (never over public port 3306), and (2) an automated JavaScript browser check (<code className="font-mono">aes.js</code> / <code className="font-mono">__test</code>) may intercept server-to-server HTTP requests. MADECC automatically detects both and marks the integration <span className="text-amber-400 font-medium">Restricted</span> instead of failing silently. Whenever live API sync is blocked by the host, export standalone HTML5, PHP, or portable JSON sync packages in the Visual Site Builder and upload them directly through your host&rsquo;s File Manager or FTP client.
            </p>
          </div>
        </div>
      )}

      {/* ==================== 4. DATABASE MAPPER ==================== */}
      {section === 'databases' && (
        <div className="space-y-6">
          <div className="border border-slate-800 bg-slate-900/70 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                  <Database className="w-4 h-4 text-amber-400" />
                  SQL Dialect &amp; Schema Translator
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Explicit conversion between Neon PostgreSQL and external MySQL / MariaDB schemas. Never alters your live database automatically.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const next = sqlDirection === 'pg_to_mysql' ? 'mysql_to_pg' : 'pg_to_mysql';
                    setSqlDirection(next);
                    setSqlInput(next === 'pg_to_mysql' ? SAMPLE_PG_DDL : SAMPLE_MYSQL_DDL);
                    setSqlOutput('');
                    setSqlMappings([]);
                    setSqlWarnings([]);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 border border-slate-700 rounded-lg hover:bg-slate-800"
                >
                  <ArrowLeftRight className="w-3.5 h-3.5 text-amber-400" />
                  {sqlDirection === 'pg_to_mysql' ? 'PostgreSQL → MySQL / MariaDB' : 'MySQL / MariaDB → PostgreSQL'}
                </button>
                <button
                  type="button"
                  disabled={translatingSql}
                  onClick={() => void handleTranslateSql()}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold bg-amber-500 text-slate-950 rounded-lg hover:bg-amber-400 disabled:opacity-50"
                >
                  {translatingSql && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  Translate DDL
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs text-slate-400 mb-1.5">
                  Source SQL ({sqlDirection === 'pg_to_mysql' ? 'Neon PostgreSQL' : 'MySQL / MariaDB'})
                </label>
                <textarea
                  rows={12}
                  value={sqlInput}
                  onChange={(e) => setSqlInput(e.target.value)}
                  spellCheck={false}
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg p-3 text-xs font-mono text-slate-100 focus:outline-none focus:border-amber-500"
                />
              </div>
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs text-slate-400">
                    Translated SQL ({sqlDirection === 'pg_to_mysql' ? 'MySQL / MariaDB' : 'PostgreSQL'})
                  </label>
                  {sqlOutput && (
                    <button
                      type="button"
                      onClick={() => copyText(sqlOutput, 'Translated SQL')}
                      className="text-xs text-amber-400 hover:underline inline-flex items-center gap-1"
                    >
                      <Copy className="w-3 h-3" /> Copy SQL
                    </button>
                  )}
                </div>
                <textarea
                  rows={12}
                  readOnly
                  value={sqlOutput}
                  placeholder="Click Translate DDL to generate explicit target schema SQL and inspect review warnings."
                  spellCheck={false}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg p-3 text-xs font-mono text-emerald-200 placeholder:text-slate-600"
                />
              </div>
            </div>

            {(sqlMappings.length > 0 || sqlWarnings.length > 0) && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-3 border-t border-slate-800 text-xs">
                <div>
                  <div className="font-semibold text-slate-200 mb-1.5">Transformations Applied ({sqlMappings.length})</div>
                  <ul className="space-y-1 text-slate-400 font-mono text-[11px]">
                    {sqlMappings.map((m, i) => (
                      <li key={i}>· {m}</li>
                    ))}
                  </ul>
                </div>
                <div>
                  <div className="font-semibold text-amber-300 mb-1.5">Manual Review Warnings ({sqlWarnings.length})</div>
                  {sqlWarnings.length === 0 ? (
                    <p className="text-emerald-400">No dialect edge-case warnings detected for this statement.</p>
                  ) : (
                    <ul className="space-y-1.5 text-amber-200/90">
                      {sqlWarnings.map((w, i) => (
                        <li key={i}>· {w}</li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Equivalence Matrix */}
          <div className="border border-slate-800 bg-slate-900/70 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-800">
              <h4 className="text-sm font-semibold text-white">Dialect Compatibility Matrix</h4>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-800 text-slate-400">
                  <tr>
                    <th className="px-5 py-2.5 font-medium">Neon PostgreSQL (Central)</th>
                    <th className="px-4 py-2.5 font-medium">MySQL / MariaDB (External)</th>
                    <th className="px-5 py-2.5 font-medium">Engineering Note</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80">
                  {DIALECT_MATRIX.map((row) => (
                    <tr key={row.pg}>
                      <td className="px-5 py-2.5 font-mono text-slate-200">{row.pg}</td>
                      <td className="px-4 py-2.5 font-mono text-amber-300">{row.mysql}</td>
                      <td className="px-5 py-2.5 text-slate-400">{row.note}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ==================== 5. DOMAINS & SSL ==================== */}
      {section === 'domains' && (
        <div className="space-y-4">
          <div className="border border-slate-800 bg-slate-900/70 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                  <Globe className="w-4 h-4 text-amber-400" />
                  Domains, DNS &amp; Live SSL Certificates
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Domain registration, DNS hosting, and website hosting are tracked separately. Live checks query real public DNS records and inspect port 443 X.509 certificates.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDomainModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-amber-500 text-slate-950 rounded-lg hover:bg-amber-400"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Domain
              </button>
            </div>

            {domains.length === 0 ? (
              <div className="px-5 py-12 text-center text-sm text-slate-400">
                No custom domains tracked yet. Add <span className="font-mono text-slate-200">madeccgroup.online</span> or any connected partner domain to verify live DNS and SSL expiry.
              </div>
            ) : (
              <div className="divide-y divide-slate-800/80">
                {domains.map((dom) => {
                  const sm = statusMeta(dom.ssl_status || 'unchecked');
                  const expanded = expandedDomainId === dom.id;
                  const dnsData = dom.last_dns_result_json;
                  const sslData = dom.ssl_details_json;
                  return (
                    <div key={dom.id} className="px-5 py-4">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <div className="text-sm font-semibold text-white font-mono">{dom.domain_name}</div>
                          <div className="text-xs text-slate-400 mt-0.5">
                            Registrar: {dom.registrar_provider} · DNS: {dom.dns_provider} · Host: {dom.hosting_target_type.replace(/_/g, ' ')}
                            {dom.target_endpoint ? ` (${dom.target_endpoint})` : ''}
                          </div>
                        </div>
                        <div className="flex items-center gap-3">
                          <div className="text-right text-xs">
                            <span className={`inline-flex items-center gap-1.5 font-medium capitalize ${sm.textClass}`}>
                              <span className={`w-1.5 h-1.5 rounded-full ${sm.dotClass}`} />
                              SSL {sm.label}
                            </span>
                            <div className="text-[11px] text-slate-500 font-mono">
                              {sslData?.daysRemaining !== undefined
                                ? `${sslData.daysRemaining}d left`
                                : formatDate(dom.last_dns_check_at)}
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={verifyingDomainId === dom.id}
                            onClick={() => void handleVerifyDomain(dom)}
                            className="px-3 py-1.5 text-xs font-medium text-amber-300 border border-amber-500/40 rounded-lg hover:bg-amber-500/10 disabled:opacity-40"
                          >
                            {verifyingDomainId === dom.id ? 'Checking…' : 'Verify DNS & SSL'}
                          </button>
                          {dnsData && (
                            <button
                              type="button"
                              onClick={() => setExpandedDomainId(expanded ? null : dom.id)}
                              className="p-1.5 text-slate-400 hover:text-slate-100 border border-slate-700 rounded-lg"
                              title="Toggle DNS & SSL details"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void handleDeleteDomain(dom)}
                            className="p-1.5 text-slate-400 hover:text-rose-400 border border-slate-700 rounded-lg"
                            title="Delete domain"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {expanded && dnsData && (
                        <div className="mt-4 pt-4 border-t border-slate-800 grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
                          <div className="space-y-1.5">
                            <div className="font-semibold text-slate-200">Resolved DNS Records</div>
                            {(['A', 'AAAA', 'CNAME', 'NS', 'TXT'] as const).map((rtype) => {
                              const vals: string[] = dnsData.records?.[rtype] || [];
                              if (vals.length === 0) return null;
                              return (
                                <div key={rtype} className="font-mono text-[11px] text-slate-300">
                                  <span className="text-amber-400 mr-2">{rtype}</span>
                                  <span className="break-all">{vals.join(', ')}</span>
                                </div>
                              );
                            })}
                            {Array.isArray(dnsData.expectations) && dnsData.expectations.length > 0 && (
                              <div className="pt-2 space-y-1">
                                <div className="font-semibold text-slate-200">Expected Record Checks</div>
                                {dnsData.expectations.map((ex: any, i: number) => (
                                  <div key={i} className={`font-mono text-[11px] ${ex.matched ? 'text-emerald-400' : 'text-rose-400'}`}>
                                    {ex.matched ? '✓' : '✗'} {ex.type} {ex.host} → expected {ex.expected}
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                          <div className="space-y-1.5">
                            <div className="font-semibold text-slate-200">Live X.509 SSL Certificate</div>
                            {sslData?.error ? (
                              <div className="text-rose-300">{formatErrorText(sslData.error, 'SSL verification error.')}</div>
                            ) : (
                              <div className="font-mono text-[11px] text-slate-300 space-y-1">
                                <div>Subject: {sslData?.subject || '—'}</div>
                                <div>Issuer: {sslData?.issuer || '—'}</div>
                                <div>Protocol: {sslData?.protocol || '—'}</div>
                                <div>Valid To: {sslData?.validTo || '—'}</div>
                                <div>Chain Authorized: {sslData?.authorized ? 'Yes' : `No (${sslData?.authorizationError || 'untrusted'})`}</div>
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================== 6. SYNC & CONFLICTS ==================== */}
      {section === 'sync' && (
        <div className="space-y-6">
          {/* Conflict Queue */}
          <div className="border border-slate-800 bg-slate-900/70 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-800">
              <h3 className="text-sm font-semibold text-white">Synchronization Conflict Queue</h3>
              <p className="text-xs text-slate-400 mt-0.5">
                When remote content changes independently since the last recorded hash, MADECC halts automatic overwrites and queues the difference here for authorized review.
              </p>
            </div>
            {conflicts.length === 0 ? (
              <div className="px-5 py-10 text-center text-xs text-slate-400">
                No synchronization conflicts recorded.
              </div>
            ) : (
              <div className="divide-y divide-slate-800/80">
                {conflicts.map((c) => {
                  const sm = statusMeta(c.status);
                  return (
                    <div key={c.id} className="p-5 space-y-3 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="font-semibold text-sm text-white">{c.title || c.local_key}</span>
                          <span className="text-slate-500 ml-2">
                            {c.integration_name || `#${c.integration_id}`} · {c.resource_type} · {formatDate(c.created_at)}
                          </span>
                        </div>
                        <span className={`inline-flex items-center gap-1.5 font-medium ${sm.textClass}`}>
                          <span className={`w-1.5 h-1.5 rounded-full ${sm.dotClass}`} />
                          {c.status}
                          {c.resolution_action ? ` (${c.resolution_action.replace('_', ' ')})` : ''}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                        <div>
                          <div className="text-[11px] text-slate-400 mb-1 font-mono">
                            MADECC Recorded · {c.local_hash.slice(0, 12)}
                          </div>
                          <pre className="bg-slate-950 border border-slate-800 rounded-lg p-3 text-[11px] font-mono text-slate-300 overflow-x-auto">
                            {JSON.stringify(c.local_snapshot, null, 2)}
                          </pre>
                        </div>
                        <div>
                          <div className="text-[11px] text-amber-400 mb-1 font-mono">
                            External Observed · {c.remote_hash.slice(0, 12)}
                          </div>
                          <pre className="bg-slate-950 border border-slate-800 rounded-lg p-3 text-[11px] font-mono text-amber-100 overflow-x-auto">
                            {JSON.stringify(c.remote_snapshot, null, 2)}
                          </pre>
                        </div>
                      </div>

                      {c.status === 'PENDING' && (
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <input
                            type="text"
                            placeholder="Optional resolution note…"
                            value={conflictNotes[c.id] || ''}
                            onChange={(e) => setConflictNotes((p) => ({ ...p, [c.id]: e.target.value }))}
                            className="flex-1 min-w-[200px] bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-100"
                          />
                          <button
                            type="button"
                            disabled={resolvingConflictId === c.id}
                            onClick={() => void handleResolveConflict(c, 'keep_madecc')}
                            className="px-3 py-1.5 font-medium bg-amber-500 text-slate-950 rounded-lg hover:bg-amber-400 disabled:opacity-40"
                          >
                            Keep MADECC
                          </button>
                          <button
                            type="button"
                            disabled={resolvingConflictId === c.id}
                            onClick={() => void handleResolveConflict(c, 'accept_external')}
                            className="px-3 py-1.5 font-medium text-slate-100 border border-slate-700 rounded-lg hover:bg-slate-800 disabled:opacity-40"
                          >
                            Accept External
                          </button>
                          <button
                            type="button"
                            disabled={resolvingConflictId === c.id}
                            onClick={() => void handleResolveConflict(c, 'skip')}
                            className="px-3 py-1.5 font-medium text-slate-400 border border-slate-800 rounded-lg hover:text-slate-200 disabled:opacity-40"
                          >
                            Skip
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Real Sync & Test Audit Trail */}
          <div className="border border-slate-800 bg-slate-900/70 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-800">
              <h3 className="text-sm font-semibold text-white">Execution &amp; Test Audit Log</h3>
            </div>
            {runs.length === 0 ? (
              <div className="px-5 py-10 text-center text-xs text-slate-400">
                No connection tests or sync runs logged yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-800 text-slate-400">
                    <tr>
                      <th className="px-5 py-2.5 font-medium">Timestamp</th>
                      <th className="px-4 py-2.5 font-medium">Platform</th>
                      <th className="px-4 py-2.5 font-medium">Action</th>
                      <th className="px-4 py-2.5 font-medium">Outcome</th>
                      <th className="px-4 py-2.5 font-medium">Summary</th>
                      <th className="px-5 py-2.5 font-medium text-right">Actor</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/80">
                    {runs.map((r) => {
                      const sm = statusMeta(r.status);
                      return (
                        <tr key={r.id}>
                          <td className="px-5 py-2.5 font-mono text-slate-400 whitespace-nowrap tabular-nums">
                            {formatDate(r.started_at)}
                          </td>
                          <td className="px-4 py-2.5 text-slate-200 whitespace-nowrap">
                            {r.integration_name || `#${r.integration_id || '—'}`}
                          </td>
                          <td className="px-4 py-2.5 font-mono text-[11px] text-slate-400 whitespace-nowrap">
                            {r.action}
                          </td>
                          <td className="px-4 py-2.5 whitespace-nowrap">
                            <span className={`inline-flex items-center gap-1.5 font-medium ${sm.textClass}`}>
                              <span className={`w-1.5 h-1.5 rounded-full ${sm.dotClass}`} />
                              {r.status}
                            </span>
                          </td>
                          <td className="px-4 py-2.5 text-slate-300 max-w-md">{r.summary}</td>
                          <td className="px-5 py-2.5 text-right text-slate-400 font-mono text-[11px]">
                            {r.triggered_by || 'system'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================== 7. VISUAL SITE BUILDER ==================== */}
      {section === 'builder' && (
        <VisualSiteBuilderStudio
          integrations={integrations.map((i) => ({
            id: i.id,
            name: i.name,
            adapterType: i.adapterType,
            status: i.status,
            baseUrl: i.baseUrl,
          }))}
          onNotify={notify}
          onOpenInternalCms={onOpenInternalCms}
          onOpenConflicts={() => setSection('sync')}
        />
      )}

      {/* ==================== ADD / EDIT INTEGRATION MODAL ==================== */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveIntegration}
            className="w-full max-w-2xl max-h-[90vh] overflow-y-auto border border-slate-700 bg-slate-900 rounded-2xl shadow-2xl"
          >
            <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-white">
                  {editingRow ? `Edit ${editingRow.name}` : 'Configure External Platform'}
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Status stays untested until a live connection test succeeds.
                </p>
              </div>
              <button type="button" onClick={() => setModalOpen(false)} className="text-slate-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4 text-xs">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-slate-400 mb-1">Display Name *</label>
                  <input
                    required
                    type="text"
                    value={formState.name}
                    onChange={(e) => setFormState((p: any) => ({ ...p, name: e.target.value }))}
                    placeholder="e.g. Partner WordPress Blog"
                    className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">Adapter Type</label>
                  <select
                    disabled={Boolean(editingRow)}
                    value={formState.adapterType}
                    onChange={(e) => {
                      const next = catalog.find((c) => c.type === e.target.value);
                      setFormState((p: any) => ({
                        ...p,
                        adapterType: e.target.value,
                        authMethod: next?.defaultAuthMethod || 'manual',
                        dataOwner: next?.defaultDataOwner || 'external_platform',
                      }));
                    }}
                    className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-slate-100 disabled:opacity-60"
                  >
                    {catalog.map((c) => (
                      <option key={c.type} value={c.type}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {formState.adapterType !== 'neon_postgres' && formState.adapterType !== 'cloudinary' && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-slate-400 mb-1">
                      {formState.adapterType === 'mysql_mariadb'
                        ? 'Public MySQL Hostname'
                        : formState.adapterType === 'php_bridge'
                          ? 'Bridge HTTPS URL (madecc-php-bridge.php)'
                          : 'Base HTTPS URL'}
                    </label>
                    <input
                      type="text"
                      value={formState.baseUrl}
                      onChange={(e) => setFormState((p: any) => ({ ...p, baseUrl: e.target.value }))}
                      placeholder={
                        formState.adapterType === 'mysql_mariadb'
                          ? 'sql.example.com'
                          : formState.adapterType === 'php_bridge'
                            ? 'https://site.example/madecc-php-bridge.php'
                            : 'https://site.example'
                      }
                      className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-slate-100 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">Authentication Method</label>
                    <select
                      value={formState.authMethod}
                      onChange={(e) => setFormState((p: any) => ({ ...p, authMethod: e.target.value }))}
                      className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-slate-100"
                    >
                      {(selectedDescriptor?.supportedAuthMethods || ['manual']).map((m) => (
                        <option key={m} value={m}>
                          {m.replace(/_/g, ' ')}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}

              {formState.adapterType === 'domain_dns' && (
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-slate-400 mb-1">Registrar / DNS Provider</label>
                    <select
                      value={formState.config?.provider || 'cloudflare'}
                      onChange={(e) =>
                        setFormState((p: any) => ({ ...p, config: { ...p.config, provider: e.target.value } }))
                      }
                      className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-slate-100"
                    >
                      <option value="cloudflare">Cloudflare</option>
                      <option value="godaddy">GoDaddy</option>
                      <option value="namecheap">Namecheap</option>
                      <option value="manual">Manual DNS</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">Primary Domain (optional)</label>
                    <input
                      type="text"
                      placeholder="madeccgroup.online"
                      value={formState.config?.domain || ''}
                      onChange={(e) =>
                        setFormState((p: any) => ({ ...p, config: { ...p.config, domain: e.target.value } }))
                      }
                      className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-slate-100 font-mono"
                    />
                  </div>
                </div>
              )}

              {formState.adapterType === 'mysql_mariadb' && (
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-slate-400 mb-1">TCP Port</label>
                    <input
                      type="number"
                      value={formState.config?.port ?? 3306}
                      onChange={(e) =>
                        setFormState((p: any) => ({ ...p, config: { ...p.config, port: Number(e.target.value) || 3306 } }))
                      }
                      className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-slate-100 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">Database Name</label>
                    <input
                      type="text"
                      value={formState.config?.database || ''}
                      onChange={(e) =>
                        setFormState((p: any) => ({ ...p, config: { ...p.config, database: e.target.value } }))
                      }
                      className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-slate-100 font-mono"
                    />
                  </div>
                </div>
              )}

              {formState.adapterType === 'generic_rest' && (
                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="block text-slate-400 mb-1">Health Path</label>
                    <input
                      type="text"
                      placeholder="/health"
                      value={formState.config?.healthPath || ''}
                      onChange={(e) =>
                        setFormState((p: any) => ({ ...p, config: { ...p.config, healthPath: e.target.value } }))
                      }
                      className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-2 text-slate-100 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">Browse Path</label>
                    <input
                      type="text"
                      placeholder="/pages"
                      value={formState.config?.browsePath || ''}
                      onChange={(e) =>
                        setFormState((p: any) => ({ ...p, config: { ...p.config, browsePath: e.target.value } }))
                      }
                      className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-2 text-slate-100 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">Publish Path</label>
                    <input
                      type="text"
                      placeholder="/pages"
                      value={formState.config?.publishPath || ''}
                      onChange={(e) =>
                        setFormState((p: any) => ({ ...p, config: { ...p.config, publishPath: e.target.value } }))
                      }
                      className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-2 text-slate-100 font-mono"
                    />
                  </div>
                </div>
              )}

              {/* Encrypted Credentials Inputs */}
              {formState.authMethod !== 'provider_env' && formState.authMethod !== 'manual' && (
                <div className="pt-3 border-t border-slate-800 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-200">
                      Credentials (Encrypted Server-Side)
                    </span>
                    {editingRow?.hasStoredCredentials && (
                      <label className="inline-flex items-center gap-1.5 text-[11px] text-rose-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(formState.clearCredentials)}
                          onChange={(e) => setFormState((p: any) => ({ ...p, clearCredentials: e.target.checked }))}
                        />
                        Clear saved secrets
                      </label>
                    )}
                  </div>
                  {editingRow?.hasStoredCredentials && !formState.clearCredentials && (
                    <div className="text-[11px] text-slate-400 font-mono">
                      Stored hints:{' '}
                      {Object.entries(editingRow.credentialHints || {})
                        .filter(([k]) => !k.startsWith('has_'))
                        .map(([k, v]) => `${k}=${String(v)}`)
                        .join(' · ') || 'Encrypted credentials present (leave blank to keep unchanged)'}
                    </div>
                  )}

                  {(formState.authMethod === 'app_password' || formState.authMethod === 'basic') && (
                    <div className="grid grid-cols-2 gap-3">
                      <input
                        type="text"
                        autoComplete="off"
                        placeholder="Username"
                        value={formState.credentials.username || ''}
                        onChange={(e) =>
                          setFormState((p: any) => ({ ...p, credentials: { ...p.credentials, username: e.target.value } }))
                        }
                        className="bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-slate-100"
                      />
                      <input
                        type="password"
                        autoComplete="new-password"
                        placeholder={formState.authMethod === 'app_password' ? 'Application Password' : 'Password'}
                        value={formState.credentials.appPassword || ''}
                        onChange={(e) =>
                          setFormState((p: any) => ({ ...p, credentials: { ...p.credentials, appPassword: e.target.value } }))
                        }
                        className="bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-slate-100"
                      />
                    </div>
                  )}

                  {formState.authMethod === 'oauth_bearer' && (
                    <input
                      type="password"
                      autoComplete="new-password"
                      placeholder="Bearer / API Token"
                      value={formState.credentials.token || ''}
                      onChange={(e) =>
                        setFormState((p: any) => ({ ...p, credentials: { ...p.credentials, token: e.target.value } }))
                      }
                      className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-slate-100 font-mono"
                    />
                  )}

                  {formState.authMethod === 'hmac_signature' && (
                    <input
                      type="password"
                      autoComplete="new-password"
                      placeholder="Shared HMAC-SHA256 Secret (mdcc_hmac_...)"
                      value={formState.credentials.sharedSecret || ''}
                      onChange={(e) =>
                        setFormState((p: any) => ({ ...p, credentials: { ...p.credentials, sharedSecret: e.target.value } }))
                      }
                      className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-slate-100 font-mono"
                    />
                  )}

                  {formState.authMethod === 'api_key' && (
                    <div className="grid grid-cols-2 gap-3">
                      <input
                        type="password"
                        autoComplete="new-password"
                        placeholder="API Key / Access Key"
                        value={formState.credentials.apiKey || ''}
                        onChange={(e) =>
                          setFormState((p: any) => ({ ...p, credentials: { ...p.credentials, apiKey: e.target.value } }))
                        }
                        className="bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-slate-100 font-mono"
                      />
                      <input
                        type={formState.adapterType === 'domain_dns' ? 'password' : 'text'}
                        autoComplete="off"
                        placeholder={
                          formState.adapterType === 'domain_dns'
                            ? 'API Secret (GoDaddy) / optional'
                            : 'Header Name (default X-API-Key)'
                        }
                        value={
                          formState.adapterType === 'domain_dns'
                            ? formState.credentials.apiSecret || ''
                            : formState.credentials.apiKeyHeader || ''
                        }
                        onChange={(e) =>
                          setFormState((p: any) => ({
                            ...p,
                            credentials: {
                              ...p.credentials,
                              [formState.adapterType === 'domain_dns' ? 'apiSecret' : 'apiKeyHeader']: e.target.value,
                            },
                          }))
                        }
                        className="bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-slate-100 font-mono"
                      />
                    </div>
                  )}

                  {formState.authMethod === 'connection_uri' && (
                    <input
                      type="password"
                      autoComplete="new-password"
                      placeholder="mysql://user:pass@host:3306/database"
                      value={formState.credentials.connectionUri || ''}
                      onChange={(e) =>
                        setFormState((p: any) => ({ ...p, credentials: { ...p.credentials, connectionUri: e.target.value } }))
                      }
                      className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-slate-100 font-mono"
                    />
                  )}
                </div>
              )}

              {/* Data Ownership & Sync Governance */}
              <div className="pt-3 border-t border-slate-800 grid grid-cols-2 md:grid-cols-4 gap-3">
                <div>
                  <label className="block text-slate-400 mb-1">Data Owner</label>
                  <select
                    value={formState.dataOwner}
                    onChange={(e) => setFormState((p: any) => ({ ...p, dataOwner: e.target.value }))}
                    className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2 py-1.5 text-slate-100"
                  >
                    <option value="external_platform">External Platform</option>
                    <option value="madecc_central">MADECC Central</option>
                    <option value="shared_reviewed">Shared (Reviewed)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">Sync Direction</label>
                  <select
                    value={formState.syncDirection}
                    onChange={(e) => setFormState((p: any) => ({ ...p, syncDirection: e.target.value }))}
                    className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2 py-1.5 text-slate-100"
                  >
                    <option value="manual_only">Manual Only</option>
                    <option value="madecc_to_external">MADECC → External</option>
                    <option value="external_to_madecc">External → MADECC</option>
                    <option value="controlled_two_way">Controlled Two-Way</option>
                  </select>
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">Frequency</label>
                  <select
                    value={formState.syncFrequency}
                    onChange={(e) => setFormState((p: any) => ({ ...p, syncFrequency: e.target.value }))}
                    className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2 py-1.5 text-slate-100"
                  >
                    <option value="manual">Manual</option>
                    <option value="hourly">Hourly</option>
                    <option value="every_6h">Every 6 Hours</option>
                    <option value="daily">Daily</option>
                    <option value="weekly">Weekly</option>
                  </select>
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">On Conflict</label>
                  <select
                    value={formState.conflictResolution}
                    onChange={(e) => setFormState((p: any) => ({ ...p, conflictResolution: e.target.value }))}
                    className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2 py-1.5 text-slate-100"
                  >
                    <option value="manual_review">Manual Review</option>
                    <option value="newest_with_review">Newest + Review</option>
                    <option value="source_wins">Source Wins</option>
                    <option value="target_wins">Target Wins</option>
                  </select>
                </div>
              </div>

              {/* Field Mappings */}
              <div className="pt-3 border-t border-slate-800 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-200">
                    Field Mappings ({formState.fieldMappings?.length || 0})
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setFormState((p: any) => ({
                        ...p,
                        fieldMappings: [...(p.fieldMappings || []), { sourceField: '', targetField: '', transform: 'none' }],
                      }))
                    }
                    className="text-amber-400 hover:underline inline-flex items-center gap-1"
                  >
                    <Plus className="w-3 h-3" /> Add Rule
                  </button>
                </div>
                {(formState.fieldMappings || []).map((rule: FieldMappingRule, idx: number) => (
                  <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                    <input
                      type="text"
                      placeholder="sourceField"
                      value={rule.sourceField}
                      onChange={(e) => {
                        const next = [...formState.fieldMappings];
                        next[idx] = { ...next[idx], sourceField: e.target.value };
                        setFormState((p: any) => ({ ...p, fieldMappings: next }));
                      }}
                      className="col-span-4 bg-slate-950 border border-slate-700 rounded px-2 py-1.5 font-mono text-slate-100"
                    />
                    <input
                      type="text"
                      placeholder="targetField"
                      value={rule.targetField}
                      onChange={(e) => {
                        const next = [...formState.fieldMappings];
                        next[idx] = { ...next[idx], targetField: e.target.value };
                        setFormState((p: any) => ({ ...p, fieldMappings: next }));
                      }}
                      className="col-span-4 bg-slate-950 border border-slate-700 rounded px-2 py-1.5 font-mono text-slate-100"
                    />
                    <select
                      value={rule.transform}
                      onChange={(e) => {
                        const next = [...formState.fieldMappings];
                        next[idx] = { ...next[idx], transform: e.target.value as FieldMappingRule['transform'] };
                        setFormState((p: any) => ({ ...p, fieldMappings: next }));
                      }}
                      className="col-span-3 bg-slate-950 border border-slate-700 rounded px-2 py-1.5 text-slate-100"
                    >
                      <option value="none">No transform</option>
                      <option value="lowercase">lowercase</option>
                      <option value="uppercase">UPPERCASE</option>
                      <option value="strip_html">strip HTML</option>
                      <option value="iso_date">ISO date</option>
                      <option value="json_stringify">JSON string</option>
                    </select>
                    <button
                      type="button"
                      onClick={() =>
                        setFormState((p: any) => ({
                          ...p,
                          fieldMappings: p.fieldMappings.filter((_: any, i: number) => i !== idx),
                        }))
                      }
                      className="col-span-1 text-slate-400 hover:text-rose-400 flex justify-center"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div className="px-6 py-4 border-t border-slate-800 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-4 py-2 text-xs font-medium text-slate-300 border border-slate-700 rounded-lg hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingForm}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-amber-500 text-slate-950 rounded-lg hover:bg-amber-400 disabled:opacity-50"
              >
                {savingForm && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {editingRow ? 'Save Changes' : 'Create Integration'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ==================== REMOTE CONTENT BROWSER DRAWER ==================== */}
      {browseTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex justify-end">
          <div className="w-full max-w-2xl bg-slate-900 border-l border-slate-800 h-full flex flex-col">
            <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-white">Browse · {browseTarget.name}</h3>
                <p className="text-xs text-slate-400 font-mono">{browseTarget.adapterType}</p>
              </div>
              <button type="button" onClick={() => setBrowseTarget(null)} className="text-slate-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="px-6 py-3 border-b border-slate-800 flex flex-wrap items-center gap-2 text-xs">
              <select
                value={browseType}
                onChange={(e) => void handleRunBrowse(browseTarget, e.target.value, browseSearch)}
                className="bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-100"
              >
                {(browseTarget.adapterType === 'neon_postgres'
                  ? ['tables']
                  : browseTarget.adapterType === 'domain_dns'
                    ? ['zones']
                    : browseTarget.adapterType === 'php_bridge'
                      ? ['pages', 'tables', 'files']
                      : ['pages', 'posts', 'media', 'categories', 'tags', 'types', 'menus']
                ).map((rt) => (
                  <option key={rt} value={rt}>
                    {rt}
                  </option>
                ))}
              </select>
              <div className="flex-1 flex items-center gap-1.5 bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1">
                <Search className="w-3.5 h-3.5 text-slate-500" />
                <input
                  type="text"
                  placeholder="Filter…"
                  value={browseSearch}
                  onChange={(e) => setBrowseSearch(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void handleRunBrowse(browseTarget, browseType, browseSearch);
                  }}
                  className="flex-1 bg-transparent text-slate-100 focus:outline-none py-0.5"
                />
              </div>
              <button
                type="button"
                onClick={() => void handleRunBrowse(browseTarget, browseType, browseSearch)}
                className="px-3 py-1.5 bg-amber-500 text-slate-950 font-semibold rounded-lg hover:bg-amber-400"
              >
                Fetch
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-6 text-xs">
              {browseLoading ? (
                <div className="flex items-center justify-center py-16 text-slate-400 gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" /> Querying live endpoint…
                </div>
              ) : browseResult ? (
                <div className="space-y-3">
                  <div className={browseResult.ok ? 'text-slate-400' : 'text-amber-300'}>
                    {browseResult.message}
                  </div>
                  <div className="divide-y divide-slate-800 border border-slate-800 rounded-xl overflow-hidden">
                    {browseResult.items.map((it, idx) => (
                      <div key={String(it.id || idx)} className="px-4 py-3 bg-slate-950/60 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-100 truncate">{it.title || it.slug || it.id}</div>
                          <div className="text-[11px] text-slate-500 font-mono truncate">
                            id: {it.id} · slug: {it.slug || '—'}
                            {it.size ? ` · ${it.size}` : ''}
                            {it.columns !== undefined ? ` · ${it.columns} cols` : ''}
                          </div>
                        </div>
                        <div className="text-right shrink-0 text-[11px] font-mono text-slate-400">
                          <div>{it.status || 'active'}</div>
                          {it.contentHash && <div className="text-slate-600">{String(it.contentHash).slice(0, 10)}</div>}
                        </div>
                      </div>
                    ))}
                    {browseResult.items.length === 0 && (
                      <div className="px-4 py-8 text-center text-slate-500">No items returned.</div>
                    )}
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      )}

      {/* ==================== ADD DOMAIN MODAL ==================== */}
      {domainModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveDomain}
            className="w-full max-w-lg border border-slate-700 bg-slate-900 rounded-2xl shadow-2xl overflow-hidden"
          >
            <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between">
              <h3 className="text-base font-semibold text-white">Track Domain &amp; Hosting Mapping</h3>
              <button type="button" onClick={() => setDomainModalOpen(false)} className="text-slate-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 space-y-3.5 text-xs">
              <div>
                <label className="block text-slate-400 mb-1">Domain Name *</label>
                <input
                  required
                  type="text"
                  placeholder="madeccgroup.online"
                  value={domainForm.domainName}
                  onChange={(e) => setDomainForm((p) => ({ ...p, domainName: e.target.value }))}
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-slate-100 font-mono"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-400 mb-1">Registrar</label>
                  <select
                    value={domainForm.registrarProvider}
                    onChange={(e) => setDomainForm((p) => ({ ...p, registrarProvider: e.target.value }))}
                    className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-2 text-slate-100"
                  >
                    <option value="cloudflare">Cloudflare</option>
                    <option value="namecheap">Namecheap</option>
                    <option value="godaddy">GoDaddy</option>
                    <option value="hostinger">Hostinger</option>
                    <option value="other">Other Registrar</option>
                  </select>
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">DNS Provider</label>
                  <select
                    value={domainForm.dnsProvider}
                    onChange={(e) => setDomainForm((p) => ({ ...p, dnsProvider: e.target.value }))}
                    className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-2 text-slate-100"
                  >
                    <option value="cloudflare">Cloudflare DNS</option>
                    <option value="netlify_dns">Netlify DNS</option>
                    <option value="registrar_dns">Registrar DNS</option>
                    <option value="manual">Manual / Custom NS</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-400 mb-1">Website Hosting Target</label>
                  <select
                    value={domainForm.hostingTargetType}
                    onChange={(e) => setDomainForm((p) => ({ ...p, hostingTargetType: e.target.value }))}
                    className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-2 text-slate-100"
                  >
                    <option value="madecc_node">MADECC Central (Node/Netlify)</option>
                    <option value="wordpress">External WordPress Host</option>
                    <option value="php_infinityfree">PHP / InfinityFree / cPanel</option>
                    <option value="static_cdn">Static CDN / S3 / R2</option>
                  </select>
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">Target Host / IP</label>
                  <input
                    type="text"
                    placeholder="e.g. apex-loadbalancer.netlify.com"
                    value={domainForm.targetEndpoint}
                    onChange={(e) => setDomainForm((p) => ({ ...p, targetEndpoint: e.target.value }))}
                    className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-2 text-slate-100 font-mono"
                  />
                </div>
              </div>

              <div className="pt-2 border-t border-slate-800 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-200">Expected DNS Records (optional)</span>
                  <button
                    type="button"
                    onClick={() =>
                      setDomainForm((p) => ({
                        ...p,
                        expectedRecords: [...p.expectedRecords, { type: 'A', host: '@', value: '' }],
                      }))
                    }
                    className="text-amber-400 hover:underline inline-flex items-center gap-1"
                  >
                    <Plus className="w-3 h-3" /> Add Record
                  </button>
                </div>
                {domainForm.expectedRecords.map((rec, i) => (
                  <div key={i} className="grid grid-cols-12 gap-2 items-center">
                    <select
                      value={rec.type}
                      onChange={(e) => {
                        const next = [...domainForm.expectedRecords];
                        next[i] = { ...next[i], type: e.target.value };
                        setDomainForm((p) => ({ ...p, expectedRecords: next }));
                      }}
                      className="col-span-3 bg-slate-950 border border-slate-700 rounded px-2 py-1.5 font-mono text-slate-100"
                    >
                      {['A', 'AAAA', 'CNAME', 'TXT', 'MX', 'NS'].map((t) => (
                        <option key={t} value={t}>{t}</option>
                      ))}
                    </select>
                    <input
                      type="text"
                      placeholder="@"
                      value={rec.host}
                      onChange={(e) => {
                        const next = [...domainForm.expectedRecords];
                        next[i] = { ...next[i], host: e.target.value };
                        setDomainForm((p) => ({ ...p, expectedRecords: next }));
                      }}
                      className="col-span-3 bg-slate-950 border border-slate-700 rounded px-2 py-1.5 font-mono text-slate-100"
                    />
                    <input
                      type="text"
                      placeholder="Expected value"
                      value={rec.value}
                      onChange={(e) => {
                        const next = [...domainForm.expectedRecords];
                        next[i] = { ...next[i], value: e.target.value };
                        setDomainForm((p) => ({ ...p, expectedRecords: next }));
                      }}
                      className="col-span-5 bg-slate-950 border border-slate-700 rounded px-2 py-1.5 font-mono text-slate-100"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setDomainForm((p) => ({
                          ...p,
                          expectedRecords: p.expectedRecords.filter((_, idx) => idx !== i),
                        }))
                      }
                      className="col-span-1 text-slate-400 hover:text-rose-400 flex justify-center"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
            <div className="px-6 py-4 border-t border-slate-800 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setDomainModalOpen(false)}
                className="px-4 py-2 text-xs font-medium text-slate-300 border border-slate-700 rounded-lg hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingDomain}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-amber-500 text-slate-950 rounded-lg hover:bg-amber-400 disabled:opacity-50"
              >
                {savingDomain && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Save Domain
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
