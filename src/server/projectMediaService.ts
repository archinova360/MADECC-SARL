import fs from 'fs';
import path from 'path';
import { eq, desc } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { mediaLibrary, cmsActivityLogs } from '../db/schema.ts';
import { ensureMediaStorageTables } from '../db/ensureMediaStorageTables.ts';
import { ensureCmsTables } from '../db/ensureCmsTables.ts';
import { hasActiveDatabase } from './publishingContract.ts';

export interface ProjectMediaAssetEntry {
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
    tags: string[] | null;
    status: string;
  } | null;
}

const PROJECT_MEDIA_EXTENSIONS = new Set([
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.gif',
  '.avif',
  '.svg',
  '.ico',
  '.bmp',
  '.mp4',
  '.webm',
  '.mov',
  '.m4v',
  '.mp3',
  '.wav',
  '.ogg',
  '.m4a',
  '.pdf',
  '.docx',
  '.doc',
  '.xlsx',
  '.zip',
]);

const MIME_BY_EXT: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.avif': 'image/avif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.bmp': 'image/bmp',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.m4v': 'video/mp4',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.pdf': 'application/pdf',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.doc': 'application/msword',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.zip': 'application/zip',
};

function classifyExtFileType(ext: string, filename: string): 'image' | 'video' | 'audio' | 'document' | 'logo' {
  const lowerName = filename.toLowerCase();
  if (['.mp4', '.webm', '.mov', '.m4v'].includes(ext)) return 'video';
  if (['.mp3', '.wav', '.ogg', '.m4a'].includes(ext)) return 'audio';
  if (['.pdf', '.docx', '.doc', '.xlsx', '.zip'].includes(ext)) return 'document';
  if (lowerName.includes('logo') || lowerName.includes('favicon') || lowerName.includes('icon')) return 'logo';
  return 'image';
}

function humanTitleFromFilename(filename: string): string {
  const base = path.basename(filename, path.extname(filename));
  const cleaned = base
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return filename;
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

function getScanRoots(): Array<{ rootDir: string; urlPrefix: string; folderLabel: string; recursive: boolean }> {
  const cwd = process.cwd();
  const publicDir = path.resolve(cwd, 'public');
  const uploadsDir = path.resolve(cwd, 'uploads');

  return [
    { rootDir: path.join(publicDir, 'images'), urlPrefix: '/images', folderLabel: 'public/images', recursive: true },
    { rootDir: path.join(publicDir, 'videos'), urlPrefix: '/videos', folderLabel: 'public/videos', recursive: true },
    { rootDir: path.join(publicDir, 'assets'), urlPrefix: '/assets', folderLabel: 'public/assets', recursive: true },
    { rootDir: path.join(publicDir, 'screenshots'), urlPrefix: '/screenshots', folderLabel: 'public/screenshots', recursive: true },
    { rootDir: publicDir, urlPrefix: '', folderLabel: 'public', recursive: false },
    { rootDir: uploadsDir, urlPrefix: '/uploads', folderLabel: 'uploads', recursive: true },
  ];
}

function walkScanRoot(
  rootDir: string,
  urlPrefix: string,
  recursive: boolean,
  seenUrls: Set<string>,
  out: Array<{
    relativePath: string;
    fileUrl: string;
    folder: string;
    filename: string;
    fileType: 'image' | 'video' | 'audio' | 'document' | 'logo';
    mimeType: string;
    fileSize: number;
    modifiedAt: string;
  }>
) {
  if (!fs.existsSync(rootDir)) return;
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(rootDir, { withFileTypes: true });
  } catch {
    return;
  }

  const scanDir = (currentDir: string, relSegments: string[]) => {
    let dirEntries: fs.Dirent[];
    try {
      dirEntries = fs.readdirSync(currentDir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const ent of dirEntries) {
      if (ent.name.startsWith('.')) continue;
      if (['node_modules', 'dist', '.git'].includes(ent.name)) continue;

      const fullPath = path.resolve(currentDir, ent.name);
      if (!fullPath.startsWith(rootDir + path.sep) && fullPath !== rootDir) continue;

      if (ent.isDirectory()) {
        // Non-recursive root (public/) skips subfolders because images/, videos/, assets/, screenshots/ have dedicated recursive passes
        if (!recursive) continue;
        scanDir(fullPath, [...relSegments, ent.name]);
        continue;
      }

      if (!ent.isFile()) continue;

      const ext = path.extname(ent.name).toLowerCase();
      if (!PROJECT_MEDIA_EXTENSIONS.has(ext)) continue;

      let stat: fs.Stats;
      try {
        stat = fs.statSync(fullPath);
      } catch {
        continue;
      }
      if (!stat.isFile() || stat.size <= 0) continue;

      const relSub = [...relSegments, ent.name].join('/');
      const fileUrl = `${urlPrefix}/${relSub}`.replace(/\/+/g, '/');
      if (seenUrls.has(fileUrl)) continue;
      seenUrls.add(fileUrl);

      const relFromProject = path.relative(process.cwd(), fullPath).replace(/\\/g, '/');
      const folderPart = path.dirname(relFromProject).replace(/\\/g, '/');

      out.push({
        relativePath: relFromProject,
        fileUrl,
        folder: folderPart === '.' ? 'public' : folderPart,
        filename: ent.name,
        fileType: classifyExtFileType(ext, ent.name),
        mimeType: MIME_BY_EXT[ext] || 'application/octet-stream',
        fileSize: stat.size,
        modifiedAt: stat.mtime.toISOString(),
      });
    }
  };

  scanDir(rootDir, []);
}

export async function scanProjectMediaAssets(options?: {
  folder?: string;
  fileType?: string;
  search?: string;
}): Promise<{
  assets: ProjectMediaAssetEntry[];
  folders: Array<{ folder: string; count: number }>;
  total: number;
  registeredCount: number;
}> {
  const seenUrls = new Set<string>();
  const rawScanned: Array<{
    relativePath: string;
    fileUrl: string;
    folder: string;
    filename: string;
    fileType: 'image' | 'video' | 'audio' | 'document' | 'logo';
    mimeType: string;
    fileSize: number;
    modifiedAt: string;
  }> = [];

  for (const root of getScanRoots()) {
    walkScanRoot(root.rootDir, root.urlPrefix, root.recursive, seenUrls, rawScanned);
  }

  let dbRows: any[] = [];
  if (hasActiveDatabase()) {
    try {
      await ensureMediaStorageTables().catch(() => {});
      dbRows = await db.select().from(mediaLibrary).orderBy(desc(mediaLibrary.createdAt));
    } catch {
      dbRows = [];
    }
  }

  const dbByUrl = new Map<string, any>();
  for (const row of dbRows) {
    if (row.fileUrl) {
      dbByUrl.set(String(row.fileUrl).trim(), row);
    }
  }

  const allEntries: ProjectMediaAssetEntry[] = rawScanned.map((item) => {
    const match = dbByUrl.get(item.fileUrl);
    return {
      ...item,
      existsOnDisk: true,
      isRegistered: Boolean(match),
      mediaLibraryItem: match
        ? {
            id: match.id,
            title: match.title,
            altText: match.altText || null,
            caption: match.caption || null,
            description: match.description || null,
            category: match.category || 'General',
            folder: match.folder || null,
            tags: Array.isArray(match.tags) ? match.tags : [],
            status: match.status || 'ACTIVE',
          }
        : null,
    };
  });

  // Sort: images/assets first, then alphabetical by fileUrl
  allEntries.sort((a, b) => {
    const folderCmp = a.folder.localeCompare(b.folder);
    if (folderCmp !== 0) return folderCmp;
    return a.filename.localeCompare(b.filename);
  });

  const folderCounts = new Map<string, number>();
  for (const entry of allEntries) {
    folderCounts.set(entry.folder, (folderCounts.get(entry.folder) || 0) + 1);
  }
  const folders = Array.from(folderCounts.entries()).map(([folder, count]) => ({ folder, count }));

  let filtered = allEntries;
  if (options?.folder && options.folder !== 'ALL') {
    const f = options.folder.toLowerCase();
    filtered = filtered.filter((a) => a.folder.toLowerCase() === f || a.folder.toLowerCase().startsWith(f + '/'));
  }
  if (options?.fileType && options.fileType !== 'all' && options.fileType !== 'ALL') {
    const ft = options.fileType.toLowerCase();
    if (ft === 'image') {
      filtered = filtered.filter((a) => a.fileType === 'image' || a.fileType === 'logo');
    } else {
      filtered = filtered.filter((a) => a.fileType === ft);
    }
  }
  if (options?.search && options.search.trim()) {
    const q = options.search.toLowerCase().trim();
    filtered = filtered.filter(
      (a) =>
        a.filename.toLowerCase().includes(q) ||
        a.fileUrl.toLowerCase().includes(q) ||
        a.folder.toLowerCase().includes(q) ||
        (a.mediaLibraryItem?.title || '').toLowerCase().includes(q)
    );
  }

  return {
    assets: filtered,
    folders,
    total: allEntries.length,
    registeredCount: allEntries.filter((a) => a.isRegistered).length,
  };
}

export function resolveSafeProjectDiskPath(inputPathOrUrl: string): {
  valid: boolean;
  fullPath?: string;
  fileUrl?: string;
  folder?: string;
  filename?: string;
  fileType?: 'image' | 'video' | 'audio' | 'document' | 'logo';
  mimeType?: string;
  fileSize?: number;
  error?: string;
} {
  const raw = String(inputPathOrUrl || '').trim();
  if (!raw || raw.includes('..') || raw.includes('\\') || raw.includes('\0') || raw.includes('?') || raw.includes('#')) {
    return { valid: false, error: 'Invalid project file path.' };
  }

  const cwd = process.cwd();
  const publicRoot = path.resolve(cwd, 'public');
  const uploadsRoot = path.resolve(cwd, 'uploads');

  // Normalize either `/images/logo.png`, `public/images/logo.png`, `/uploads/foo.jpg`, or `uploads/foo.jpg`
  const cleanedRel = raw.replace(/^\/+/, '');
  let targetFullPath: string;
  let webUrl: string;
  let isUploads = false;

  if (cleanedRel.startsWith('uploads/')) {
    targetFullPath = path.resolve(cwd, cleanedRel);
    if (!targetFullPath.startsWith(uploadsRoot + path.sep)) {
      return { valid: false, error: 'Path outside uploads directory is not permitted.' };
    }
    webUrl = `/${cleanedRel}`;
    isUploads = true;
  } else {
    const relInsidePublic = cleanedRel.startsWith('public/') ? cleanedRel.slice('public/'.length) : cleanedRel;
    if (!relInsidePublic || relInsidePublic.startsWith('.')) {
      return { valid: false, error: 'Hidden or root directory paths are not permitted.' };
    }
    targetFullPath = path.resolve(publicRoot, relInsidePublic);
    if (!targetFullPath.startsWith(publicRoot + path.sep)) {
      return { valid: false, error: 'Path traversal outside public/ directory is not permitted.' };
    }
    webUrl = `/${relInsidePublic}`.replace(/\/+/g, '/');
  }

  const filename = path.basename(targetFullPath);
  if (!filename || filename.startsWith('.')) {
    return { valid: false, error: 'Dotfiles are not permitted.' };
  }

  const ext = path.extname(filename).toLowerCase();
  if (!PROJECT_MEDIA_EXTENSIONS.has(ext)) {
    return { valid: false, error: `File extension "${ext || 'none'}" is not an allowlisted media/document type.` };
  }

  if (!fs.existsSync(targetFullPath)) {
    return { valid: false, error: `Project asset "${webUrl}" does not exist on disk.` };
  }

  const stat = fs.statSync(targetFullPath);
  if (!stat.isFile() || stat.size <= 0) {
    return { valid: false, error: 'Target path is not a valid non-empty file.' };
  }

  const relFromCwd = path.relative(cwd, targetFullPath).replace(/\\/g, '/');
  const folder = path.dirname(relFromCwd).replace(/\\/g, '/');

  return {
    valid: true,
    fullPath: targetFullPath,
    fileUrl: webUrl,
    folder: isUploads ? 'uploads' : folder,
    filename,
    fileType: classifyExtFileType(ext, filename),
    mimeType: MIME_BY_EXT[ext] || 'application/octet-stream',
    fileSize: stat.size,
  };
}

export async function importProjectAssetToMediaLibrary(
  input: {
    fileUrl?: string;
    relativePath?: string;
    title?: string;
    altText?: string;
    caption?: string;
    description?: string;
    category?: string;
    folder?: string;
    tags?: string[] | string;
    isPublic?: boolean;
  },
  actor?: { id?: number | null; email?: string | null; name?: string | null }
) {
  if (!hasActiveDatabase()) {
    throw new Error('DATABASE_URL is not configured in this environment.');
  }

  const lookupInput = input.relativePath || input.fileUrl || '';
  const resolved = resolveSafeProjectDiskPath(lookupInput);
  if (!resolved.valid || !resolved.fileUrl || !resolved.filename) {
    throw new Error(resolved.error || 'Invalid project asset path.');
  }

  await Promise.all([
    ensureCmsTables().catch(() => {}),
    ensureMediaStorageTables().catch(() => {}),
  ]);

  const title = (input.title && input.title.trim()) || humanTitleFromFilename(resolved.filename);
  const altText = (input.altText && input.altText.trim()) || title;
  const folder = (input.folder && input.folder.trim()) || resolved.folder || 'public';
  const category = (input.category && input.category.trim()) || 'Project Assets';
  const parsedTags = Array.isArray(input.tags)
    ? input.tags.map((t) => String(t).trim()).filter(Boolean)
    : typeof input.tags === 'string'
      ? input.tags.split(',').map((t) => t.trim()).filter(Boolean)
      : [];

  const isPublic = input.isPublic !== false;
  const isUploads = resolved.fileUrl.startsWith('/uploads/');
  const storageProvider = isUploads ? 'local' : 'project_public';
  const storageTier = isUploads ? 'madecc_library' : 'project_public';
  const publicId = isUploads ? `local:${resolved.filename}` : `project_public:${resolved.fileUrl}`;

  const existing = await db
    .select()
    .from(mediaLibrary)
    .where(eq(mediaLibrary.fileUrl, resolved.fileUrl))
    .limit(1);

  if (existing.length > 0) {
    const cur = existing[0];
    const updated = await db
      .update(mediaLibrary)
      .set({
        title,
        altText,
        caption: input.caption !== undefined ? input.caption : cur.caption,
        description: input.description !== undefined ? input.description : cur.description,
        category,
        folder,
        tags: parsedTags.length > 0 ? parsedTags : cur.tags,
        fileSize: resolved.fileSize || cur.fileSize,
        verifiedBytes: resolved.fileSize || cur.verifiedBytes,
        mimeType: resolved.mimeType || cur.mimeType,
        fileType: resolved.fileType || cur.fileType,
        storageProvider,
        storageTier,
        publicId,
        isPublic,
        accessLevel: isPublic ? 'public' : 'private',
        status: 'ACTIVE',
        uploadStatus: 'COMPLETED',
        uploadCompletedAt: cur.uploadCompletedAt || new Date(),
        sizeVerifiedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(mediaLibrary.id, cur.id))
      .returning();

    return { media: updated[0], created: false };
  }

  const inserted = await db
    .insert(mediaLibrary)
    .values({
      title,
      filename: resolved.filename,
      fileUrl: resolved.fileUrl,
      fileType: resolved.fileType || 'image',
      mimeType: resolved.mimeType || 'application/octet-stream',
      fileSize: resolved.fileSize || 0,
      verifiedBytes: resolved.fileSize || 0,
      altText,
      caption: input.caption || null,
      description: input.description || null,
      creditSource: 'MADECC Project Assets',
      folder,
      isPublic,
      accessLevel: isPublic ? 'public' : 'private',
      category,
      tags: parsedTags,
      usedIn: [],
      status: 'ACTIVE',
      storageProvider,
      storageTier,
      publicId,
      uploadStatus: 'COMPLETED',
      uploadCompletedAt: new Date(),
      sizeVerifiedAt: new Date(),
      ownerUserId: actor?.id || null,
      uploadedBy: actor?.name || actor?.email || 'MADECC Admin',
    })
    .returning();

  await db
    .insert(cmsActivityLogs)
    .values({
      module: 'MEDIA_LIBRARY',
      action: 'IMPORT_PROJECT_ASSET',
      recordId: String(inserted[0].id),
      recordTitle: inserted[0].title,
      performedBy: actor?.email || 'Admin',
      details: `Imported project asset "${resolved.fileUrl}" (${resolved.fileSize} bytes) into Media Library`,
    })
    .catch(() => {});

  return { media: inserted[0], created: true };
}
