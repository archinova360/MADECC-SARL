export type AdapterType =
  | 'wordpress_rest'
  | 'wordpress_plugin'
  | 'php_bridge'
  | 'mysql_mariadb'
  | 'neon_postgres'
  | 'supabase'
  | 'cloudinary'
  | 'cloud_storage'
  | 'domain_dns'
  | 'generic_rest';

export type AuthMethod =
  | 'app_password'
  | 'oauth_bearer'
  | 'hmac_signature'
  | 'api_key'
  | 'basic'
  | 'connection_uri'
  | 'provider_env'
  | 'manual';

export type DataOwner = 'madecc_central' | 'external_platform' | 'shared_reviewed';
export type SyncDirection =
  | 'manual_only'
  | 'madecc_to_external'
  | 'external_to_madecc'
  | 'controlled_two_way';
export type SyncFrequency = 'manual' | 'hourly' | 'every_6h' | 'daily' | 'weekly';
export type ConflictResolution =
  | 'manual_review'
  | 'source_wins'
  | 'target_wins'
  | 'newest_with_review';
export type IntegrationStatus =
  | 'awaiting_credentials'
  | 'untested'
  | 'connected'
  | 'error'
  | 'restricted';

export interface FieldMappingRule {
  sourceField: string;
  targetField: string;
  transform?: 'none' | 'lowercase' | 'uppercase' | 'strip_html' | 'iso_date' | 'json_stringify';
}

export interface AdapterDescriptor {
  type: AdapterType;
  label: string;
  category: 'cms' | 'hosting_bridge' | 'database' | 'storage' | 'domain_dns' | 'api';
  summary: string;
  requiresNodeOnTarget: boolean;
  supportedAuthMethods: AuthMethod[];
  defaultAuthMethod: AuthMethod;
  defaultDataOwner: DataOwner;
  defaultSyncDirection: SyncDirection;
  supportedDataTypes: string[];
  hostingNotes: string;
  supportsLiveTest: boolean;
  supportsBrowse: boolean;
  supportsContentPush: boolean;
  downloadableArtifact?: 'php_bridge' | 'wp_plugin';
}

export const ADAPTER_CATALOG: AdapterDescriptor[] = [
  {
    type: 'wordpress_rest',
    label: 'WordPress REST API',
    category: 'cms',
    summary: 'Connect any live WordPress website over HTTPS using official REST API v2 and Application Passwords or OAuth Bearer tokens.',
    requiresNodeOnTarget: false,
    supportedAuthMethods: ['app_password', 'oauth_bearer', 'basic'],
    defaultAuthMethod: 'app_password',
    defaultDataOwner: 'external_platform',
    defaultSyncDirection: 'manual_only',
    supportedDataTypes: ['pages', 'posts', 'media', 'categories', 'tags', 'menus', 'custom_post_types', 'metadata'],
    hostingNotes: 'Works on shared hosting, managed WordPress, VPS, or dedicated servers. No Node.js or SSH required on WordPress.',
    supportsLiveTest: true,
    supportsBrowse: true,
    supportsContentPush: true,
  },
  {
    type: 'wordpress_plugin',
    label: 'WordPress Connector Plugin',
    category: 'cms',
    summary: 'Optional lightweight PHP plugin extending WordPress with HMAC-SHA256 signed menu, schema, metadata, and webhook endpoints.',
    requiresNodeOnTarget: false,
    supportedAuthMethods: ['hmac_signature', 'app_password'],
    defaultAuthMethod: 'hmac_signature',
    defaultDataOwner: 'external_platform',
    defaultSyncDirection: 'manual_only',
    supportedDataTypes: ['pages', 'posts', 'media', 'categories', 'tags', 'menus', 'custom_post_types', 'metadata'],
    hostingNotes: 'Upload madecc-wp-connector.php to wp-content/plugins/ and pair using a shared HMAC secret over HTTPS.',
    supportsLiveTest: true,
    supportsBrowse: true,
    supportsContentPush: true,
    downloadableArtifact: 'wp_plugin',
  },
  {
    type: 'php_bridge',
    label: 'PHP / InfinityFree Bridge',
    category: 'hosting_bridge',
    summary: 'Zero-dependency PHP 7.4–8.4 bridge for shared PHP hosting (InfinityFree, cPanel, Plesk) with MySQL/MariaDB support and HMAC signing.',
    requiresNodeOnTarget: false,
    supportedAuthMethods: ['hmac_signature', 'manual'],
    defaultAuthMethod: 'hmac_signature',
    defaultDataOwner: 'external_platform',
    defaultSyncDirection: 'manual_only',
    supportedDataTypes: ['pages', 'posts', 'tables', 'files', 'metadata'],
    hostingNotes: 'Requires no Composer, Node.js, or SSH. Automatically detects shared-hosting bot challenges and provides manual import/export fallback.',
    supportsLiveTest: true,
    supportsBrowse: true,
    supportsContentPush: true,
    downloadableArtifact: 'php_bridge',
  },
  {
    type: 'mysql_mariadb',
    label: 'External MySQL / MariaDB',
    category: 'database',
    summary: 'Isolated external SQL adapter with protocol handshake probe and explicit PostgreSQL-to-MySQL dialect/type transformation.',
    requiresNodeOnTarget: false,
    supportedAuthMethods: ['connection_uri', 'basic', 'manual'],
    defaultAuthMethod: 'basic',
    defaultDataOwner: 'external_platform',
    defaultSyncDirection: 'manual_only',
    supportedDataTypes: ['tables', 'schema_mappings', 'records'],
    hostingNotes: 'Only reachable if the remote host permits external TCP port 3306 access. For localhost-only MySQL (e.g. InfinityFree), use the PHP Bridge.',
    supportsLiveTest: true,
    supportsBrowse: false,
    supportsContentPush: false,
  },
  {
    type: 'neon_postgres',
    label: 'Neon PostgreSQL (Central)',
    category: 'database',
    summary: 'MADECC GROUP authoritative primary database powered by Neon PostgreSQL and Drizzle ORM.',
    requiresNodeOnTarget: false,
    supportedAuthMethods: ['provider_env'],
    defaultAuthMethod: 'provider_env',
    defaultDataOwner: 'madecc_central',
    defaultSyncDirection: 'manual_only',
    supportedDataTypes: ['tables', 'pages', 'posts', 'products', 'orders', 'audit_logs'],
    hostingNotes: 'Uses server-side DATABASE_URL. Remains the authoritative primary database; external systems never overwrite records automatically.',
    supportsLiveTest: true,
    supportsBrowse: true,
    supportsContentPush: false,
  },
  {
    type: 'supabase',
    label: 'Supabase Storage & Postgres',
    category: 'storage',
    summary: 'Integrated Supabase project adapter reusing existing bucket security rules and TUS resumable upload capabilities.',
    requiresNodeOnTarget: false,
    supportedAuthMethods: ['provider_env', 'api_key'],
    defaultAuthMethod: 'provider_env',
    defaultDataOwner: 'madecc_central',
    defaultSyncDirection: 'manual_only',
    supportedDataTypes: ['media', 'buckets', 'tables'],
    hostingNotes: 'Uses existing server-side SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY or custom secondary project credentials.',
    supportsLiveTest: true,
    supportsBrowse: false,
    supportsContentPush: false,
  },
  {
    type: 'cloudinary',
    label: 'Cloudinary Media CDN',
    category: 'storage',
    summary: 'Integrated Cloudinary adapter monitoring active plan quotas, credit usage, and direct media upload caps.',
    requiresNodeOnTarget: false,
    supportedAuthMethods: ['provider_env', 'api_key'],
    defaultAuthMethod: 'provider_env',
    defaultDataOwner: 'madecc_central',
    defaultSyncDirection: 'manual_only',
    supportedDataTypes: ['media', 'images', 'videos', 'raw_documents'],
    hostingNotes: 'Reuses the active server-side Cloudinary configuration without disturbing existing media pipelines.',
    supportsLiveTest: true,
    supportsBrowse: false,
    supportsContentPush: false,
  },
  {
    type: 'cloud_storage',
    label: 'External Cloud Storage (S3 / R2 / B2)',
    category: 'storage',
    summary: 'Connect S3-compatible object storage endpoints such as Cloudflare R2, AWS S3, Backblaze B2, or DigitalOcean Spaces.',
    requiresNodeOnTarget: false,
    supportedAuthMethods: ['api_key', 'oauth_bearer'],
    defaultAuthMethod: 'api_key',
    defaultDataOwner: 'external_platform',
    defaultSyncDirection: 'manual_only',
    supportedDataTypes: ['media', 'files', 'backups', 'export_packages'],
    hostingNotes: 'Communicates over HTTPS from the backend server. Credentials are stored encrypted and never sent to browsers.',
    supportsLiveTest: true,
    supportsBrowse: false,
    supportsContentPush: false,
  },
  {
    type: 'domain_dns',
    label: 'Domain Registrar & DNS Provider',
    category: 'domain_dns',
    summary: 'Separate domain management for Cloudflare, Namecheap, GoDaddy, or manual DNS with live record & SSL certificate checks.',
    requiresNodeOnTarget: false,
    supportedAuthMethods: ['oauth_bearer', 'api_key', 'manual'],
    defaultAuthMethod: 'oauth_bearer',
    defaultDataOwner: 'external_platform',
    defaultSyncDirection: 'manual_only',
    supportedDataTypes: ['dns_records', 'zones', 'ssl_certificates'],
    hostingNotes: 'Domain registration and website hosting are managed independently. Live DNS and TLS checks work even without registrar API keys.',
    supportsLiveTest: true,
    supportsBrowse: true,
    supportsContentPush: false,
  },
  {
    type: 'generic_rest',
    label: 'Generic REST API Connector',
    category: 'api',
    summary: 'Connect any external HTTPS JSON API with custom authentication headers, HMAC signing, and explicit field mapping.',
    requiresNodeOnTarget: false,
    supportedAuthMethods: ['oauth_bearer', 'api_key', 'basic', 'hmac_signature'],
    defaultAuthMethod: 'oauth_bearer',
    defaultDataOwner: 'external_platform',
    defaultSyncDirection: 'manual_only',
    supportedDataTypes: ['pages', 'posts', 'records', 'metadata'],
    hostingNotes: 'Platform-agnostic adapter suitable for Laravel, Django, Strapi, Ghost, Shopify, or custom business APIs.',
    supportsLiveTest: true,
    supportsBrowse: true,
    supportsContentPush: true,
  },
];

export const VALID_ADAPTER_TYPES = new Set<string>(ADAPTER_CATALOG.map((a) => a.type));
export const VALID_AUTH_METHODS = new Set<string>([
  'app_password',
  'oauth_bearer',
  'hmac_signature',
  'api_key',
  'basic',
  'connection_uri',
  'provider_env',
  'manual',
]);
export const VALID_DATA_OWNERS = new Set<string>([
  'madecc_central',
  'external_platform',
  'shared_reviewed',
]);
export const VALID_SYNC_DIRECTIONS = new Set<string>([
  'manual_only',
  'madecc_to_external',
  'external_to_madecc',
  'controlled_two_way',
]);
export const VALID_SYNC_FREQUENCIES = new Set<string>([
  'manual',
  'hourly',
  'every_6h',
  'daily',
  'weekly',
]);
export const VALID_CONFLICT_POLICIES = new Set<string>([
  'manual_review',
  'source_wins',
  'target_wins',
  'newest_with_review',
]);

export interface StoredIntegrationRow {
  id: number;
  name: string;
  adapterType: AdapterType;
  description: string;
  baseUrl: string;
  authMethod: AuthMethod;
  credentialsEncrypted: string;
  credentialHints: Record<string, string | boolean>;
  config: Record<string, any>;
  dataOwner: DataOwner;
  syncDirection: SyncDirection;
  syncFrequency: SyncFrequency;
  supportedDataTypes: string[];
  fieldMappings: FieldMappingRule[];
  conflictResolution: ConflictResolution;
  status: IntegrationStatus;
  lastTestAt: string | null;
  lastTestResult: Record<string, any> | null;
  lastSyncAt: string | null;
  lastError: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ConnectionTestOutcome {
  ok: boolean;
  status: IntegrationStatus;
  httpStatus?: number;
  latencyMs: number;
  message: string;
  detectedVersion?: string;
  capabilities?: string[];
  limitations?: string[];
  details?: Record<string, any>;
}

export type VisualBuilderVisibility = 'DRAFT' | 'PUBLIC' | 'PRIVATE';

export interface VisualBuilderBlockStyle {
  paddingY?: 'compact' | 'normal' | 'spacious';
  maxWidth?: 'narrow' | 'standard' | 'wide';
  fontScale?: 'sm' | 'base' | 'lg';
  backgroundColor?: string;
  textColor?: string;
  mobileHidden?: boolean;
  tabletColumns?: 1 | 2 | 3;
  desktopColumns?: 1 | 2 | 3 | 4;
}

export interface VisualBuilderNavItem {
  label: string;
  href: string;
  openInNewTab?: boolean;
}

export interface VisualBuilderHeaderConfig {
  sticky?: boolean;
  ctaLabel?: string;
  ctaUrl?: string;
  showLanguageToggle?: boolean;
}

export interface VisualBuilderFooterConfig {
  tagline?: string;
  copyrightText?: string;
  contactEmail?: string;
  contactPhone?: string;
  address?: string;
}

export interface VisualBuilderBlock {
  id: string;
  type:
    | 'hero'
    | 'editorial'
    | 'features'
    | 'metrics'
    | 'split_media'
    | 'cta'
    | 'pricing'
    | 'faq'
    | 'contact';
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
  style?: VisualBuilderBlockStyle;
  items?: Array<{
    title: string;
    value?: string;
    description: string;
    highlight?: boolean;
  }>;
}

export interface VisualBuilderThemeTokens {
  brandName: string;
  accentColor: string;
  surfaceMode: 'light' | 'dark';
  fontHeading: string;
  fontBody: string;
  radius: 'sharp' | 'balanced' | 'soft';
}

export interface VisualBuilderSeo {
  metaTitle: string;
  metaDescription: string;
  canonicalUrl?: string;
  language?: string;
}
