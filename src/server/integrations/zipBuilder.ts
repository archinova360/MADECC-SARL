import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

export interface ZipEntryInput {
  name: string;
  data: Buffer | string;
  mtime?: Date;
}

export interface ZipInspectedEntry {
  name: string;
  method: number;
  compressedSize: number;
  uncompressedSize: number;
  crc32: number;
}

export interface ZipInspectionResult {
  valid: boolean;
  entryCount: number;
  entries: ZipInspectedEntry[];
  error?: string;
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function crc32(buffer: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i++) {
    crc = CRC32_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function toDosTimeDate(date: Date): { dosTime: number; dosDate: number } {
  const year = Math.max(1980, Math.min(2107, date.getFullYear()));
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const hours = date.getHours();
  const minutes = date.getMinutes();
  const seconds = Math.floor(date.getSeconds() / 2);

  const dosTime = ((hours & 0x1f) << 11) | ((minutes & 0x3f) << 5) | (seconds & 0x1f);
  const dosDate = (((year - 1980) & 0x7f) << 9) | ((month & 0x0f) << 5) | (day & 0x1f);
  return { dosTime, dosDate };
}

function normalizeZipPath(rawName: string): string {
  return rawName.replace(/\\/g, '/').replace(/^\/+/, '').replace(/\/+/g, '/');
}

export function buildZipBuffer(entries: ZipEntryInput[]): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  const sortedEntries = [...entries].sort((a, b) =>
    normalizeZipPath(a.name).localeCompare(normalizeZipPath(b.name))
  );

  for (const entry of sortedEntries) {
    const cleanName = normalizeZipPath(entry.name);
    if (!cleanName) continue;

    const nameBuf = Buffer.from(cleanName, 'utf8');
    const rawBuf = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data, 'utf8');
    const checksum = crc32(rawBuf);
    const deflated = rawBuf.length > 0 ? zlib.deflateRawSync(rawBuf, { level: 6 }) : rawBuf;
    const useDeflate = rawBuf.length > 0 && deflated.length < rawBuf.length;
    const method = useDeflate ? 8 : 0;
    const payload = useDeflate ? deflated : rawBuf;

    const { dosTime, dosDate } = toDosTimeDate(entry.mtime || new Date());
    const gpFlag = 0x0800; // UTF-8 filename encoding

    // Local File Header (30 bytes + filename)
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4); // Version needed to extract (2.0)
    localHeader.writeUInt16LE(gpFlag, 6);
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt16LE(dosTime, 10);
    localHeader.writeUInt16LE(dosDate, 12);
    localHeader.writeUInt32LE(checksum, 14);
    localHeader.writeUInt32LE(payload.length, 18);
    localHeader.writeUInt32LE(rawBuf.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28); // Extra field length

    localParts.push(localHeader, nameBuf, payload);

    // Central Directory Header (46 bytes + filename)
    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4); // Version made by
    centralHeader.writeUInt16LE(20, 6); // Version needed
    centralHeader.writeUInt16LE(gpFlag, 8);
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt16LE(dosTime, 12);
    centralHeader.writeUInt16LE(dosDate, 14);
    centralHeader.writeUInt32LE(checksum, 16);
    centralHeader.writeUInt32LE(payload.length, 20);
    centralHeader.writeUInt32LE(rawBuf.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30); // Extra field length
    centralHeader.writeUInt16LE(0, 32); // Comment length
    centralHeader.writeUInt16LE(0, 34); // Disk number start
    centralHeader.writeUInt16LE(0, 36); // Internal file attributes
    centralHeader.writeUInt32LE((0o100644 << 16) >>> 0, 38); // External file attributes
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);

    offset += localHeader.length + nameBuf.length + payload.length;
  }

  const centralDirBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4); // Disk number
  eocd.writeUInt16LE(0, 6); // Central dir start disk
  eocd.writeUInt16LE(sortedEntries.length, 8);
  eocd.writeUInt16LE(sortedEntries.length, 10);
  eocd.writeUInt32LE(centralDirBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20); // Comment length

  return Buffer.concat([...localParts, centralDirBuf, eocd]);
}

const SKIP_BASENAMES = new Set(['.DS_Store', 'Thumbs.db', '.git', 'node_modules']);

export function collectDirectoryEntries(dirPath: string, rootPrefix: string): ZipEntryInput[] {
  const entries: ZipEntryInput[] = [];
  const walk = (currentDir: string, relBase: string) => {
    const items = fs.readdirSync(currentDir, { withFileTypes: true });
    for (const item of items) {
      if (SKIP_BASENAMES.has(item.name)) continue;
      const absPath = path.join(currentDir, item.name);
      const relPath = relBase ? `${relBase}/${item.name}` : item.name;
      if (item.isDirectory()) {
        walk(absPath, relPath);
      } else if (item.isFile()) {
        const stat = fs.statSync(absPath);
        entries.push({
          name: `${normalizeZipPath(rootPrefix)}/${relPath}`,
          data: fs.readFileSync(absPath),
          mtime: stat.mtime,
        });
      }
    }
  };
  walk(dirPath, '');
  return entries;
}

export function packageDirectoryToZip(
  dirPath: string,
  rootFolderName: string,
  outZipPath?: string
): { buffer: Buffer; fileCount: number; totalBytes: number } {
  if (!fs.existsSync(dirPath)) {
    throw new Error(`Directory not found for packaging: ${dirPath}`);
  }
  const entries = collectDirectoryEntries(dirPath, rootFolderName);
  const buffer = buildZipBuffer(entries);
  if (outZipPath) {
    fs.mkdirSync(path.dirname(outZipPath), { recursive: true });
    fs.writeFileSync(outZipPath, buffer);
  }
  return {
    buffer,
    fileCount: entries.length,
    totalBytes: buffer.length,
  };
}

export function inspectZipBuffer(buf: Buffer): ZipInspectionResult {
  if (!Buffer.isBuffer(buf) || buf.length < 22) {
    return { valid: false, entryCount: 0, entries: [], error: 'Buffer too small for ZIP' };
  }

  let eocdOffset = -1;
  const minOffset = Math.max(0, buf.length - 65557);
  for (let pos = buf.length - 22; pos >= minOffset; pos--) {
    if (buf.readUInt32LE(pos) === 0x06054b50) {
      eocdOffset = pos;
      break;
    }
  }
  if (eocdOffset === -1) {
    return { valid: false, entryCount: 0, entries: [], error: 'EOCD signature not found' };
  }

  const totalEntries = buf.readUInt16LE(eocdOffset + 10);
  const centralDirOffset = buf.readUInt32LE(eocdOffset + 16);
  const entries: ZipInspectedEntry[] = [];

  let ptr = centralDirOffset;
  for (let i = 0; i < totalEntries; i++) {
    if (ptr + 46 > eocdOffset || buf.readUInt32LE(ptr) !== 0x02014b50) {
      return { valid: false, entryCount: entries.length, entries, error: 'Corrupt central directory' };
    }
    const method = buf.readUInt16LE(ptr + 10);
    const expectedCrc = buf.readUInt32LE(ptr + 16);
    const compressedSize = buf.readUInt32LE(ptr + 20);
    const uncompressedSize = buf.readUInt32LE(ptr + 24);
    const nameLen = buf.readUInt16LE(ptr + 28);
    const extraLen = buf.readUInt16LE(ptr + 30);
    const commentLen = buf.readUInt16LE(ptr + 32);
    const localHeaderOffset = buf.readUInt32LE(ptr + 42);
    const name = buf.subarray(ptr + 46, ptr + 46 + nameLen).toString('utf8');

    if (localHeaderOffset + 30 > centralDirOffset || buf.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
      return { valid: false, entryCount: entries.length, entries, error: `Bad local header for ${name}` };
    }
    const localNameLen = buf.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = buf.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const compressedSlice = buf.subarray(dataStart, dataStart + compressedSize);

    let rawData: Buffer;
    if (method === 8) {
      rawData = zlib.inflateRawSync(compressedSlice);
    } else if (method === 0) {
      rawData = compressedSlice;
    } else {
      return { valid: false, entryCount: entries.length, entries, error: `Unsupported compression method ${method}` };
    }

    if (rawData.length !== uncompressedSize || crc32(rawData) !== expectedCrc) {
      return { valid: false, entryCount: entries.length, entries, error: `CRC/size mismatch for ${name}` };
    }

    entries.push({ name, method, compressedSize, uncompressedSize, crc32: expectedCrc });
    ptr += 46 + nameLen + extraLen + commentLen;
  }

  return { valid: true, entryCount: entries.length, entries };
}
