# MADECC Group — Self-Hosted 200 GB Media Storage Server

Standalone, zero-third-party persistent media storage node owned, controlled, and administered exclusively by **MADECC Group**.

- **No AWS S3, No Cloudflare R2, No Backblaze B2, No third-party object storage.**
- Runs on **MADECC's own Linux VPS, dedicated server, or office NAS** with **Node.js 22 LTS**.
- Connects securely over **HTTPS** to both the **Netlify production backend** and **development servers** using server-side credentials only (`Bearer` API key + `HMAC-SHA256` replay-protected signatures).

## 1. Minimum Disk & Volume Provisioning Specification

To deliver **200 GiB (214,748,364,800 bytes) of actual usable library capacity** after filesystem overhead, reserved blocks, and separate backups:

| Volume | Recommended Size | Mount Path | Purpose |
| --- | --- | --- | --- |
| OS & Logs | 30 GB | `/` | Linux OS, Node.js 22, Nginx/Caddy TLS proxy |
| **Media Library Volume** | **250 GB – 300 GB** (SSD/NVMe/RAID-1) | `/mnt/madecc-media` | **200 GiB usable library** + ~15 GiB filesystem overhead reserve + growth buffer |
| **Separate Backup Volume** | **250 GB – 500 GB** (separate disk/NAS) | `/mnt/madecc-backups` | Daily immutable SHA-256 verified snapshots (excluded from 200 GB quota) |

> Do **not** store `MADECC_DATA_DIR` inside `/tmp`, deployment folders, or build directories (`dist/`, `.netlify/`).

## 2. Generate Server Credentials

```bash
openssl rand -hex 32   # -> MADECC_STORAGE_API_KEY
openssl rand -hex 32   # -> MADECC_STORAGE_SIGNING_SECRET
```

## 3. Launch Service (Behind Nginx/Caddy HTTPS)

```bash
MADECC_STORAGE_HOST=127.0.0.1 \
MADECC_STORAGE_PORT=8443 \
MADECC_DATA_DIR=/mnt/madecc-media/objects \
MADECC_BACKUP_DIR=/mnt/madecc-backups/snapshots \
MADECC_LIBRARY_QUOTA_BYTES=214748364800 \
MADECC_FS_OVERHEAD_RESERVE_BYTES=16106127360 \
MADECC_STORAGE_NODE_NAME=madecc-yaounde-storage-01 \
MADECC_STORAGE_PUBLIC_BASE_URL=https://storage.your-domain.example \
MADECC_STORAGE_API_KEY=<generated-api-key> \
MADECC_STORAGE_SIGNING_SECRET=<generated-signing-secret> \
npx tsx storage-server/madecc-storage-server.ts
```

Place **Caddy** or **Nginx** with TLS 1.3 in front of `127.0.0.1:8443` (set `client_max_body_size 10G;` and streaming `proxy_request_buffering off;` for large videos/archives).

## 4. Connect Netlify Production & Dev Server

Add these **server-side** environment variables in Netlify Dashboard (and dev `.env` to share the exact same persistent library):

- `MADECC_STORAGE_SERVER_URL=https://storage.your-domain.example`
- `MADECC_STORAGE_API_KEY=<same-api-key>`
- `MADECC_STORAGE_SIGNING_SECRET=<same-signing-secret>`
- `MEDIA_LIBRARY_QUOTA_GB=200`

> Never put storage keys in `VITE_*` variables or frontend code.

## 5. Automated Daily Backup Cron (On Storage Server)

```cron
0 2 * * * curl -fsS -X POST -H "Authorization: Bearer $MADECC_STORAGE_API_KEY" http://127.0.0.1:8443/v1/backups/run >> /var/log/madecc-media-backup.log 2>&1
```

Backups and SHA-256 recovery verification can also be triggered directly from **Admin Dashboard → Media Library → Storage Overview → Backups & Recovery**.
