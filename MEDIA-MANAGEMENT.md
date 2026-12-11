# Media Management & 200 GB Storage Architecture — MADECC GROUP

MADECC GROUP uses a single unified **Media Library** backed by PostgreSQL (`media_library`, `upload_sessions`, `media_storage_config`) and a 3-tier persistent storage pipeline rated for **200 GB** total library allocation (`MEDIA_LIBRARY_QUOTA_GB=200`).

---

## 1. Storage Tier Priority

1. **Tier 1 — Cloudinary CDN:** Handles optimized images, videos, and raw documents when `CLOUDINARY_*` credentials are active. Raster URLs (`/image/upload/`) automatically receive `f_auto,q_auto` transforms via `resolveMediaUrl()`, while non-image binaries (`.pdf`, `.zip`, `.docx`, `.gpg`, `.svg`, audio/video) skip raster transforms.
2. **Tier 2 — Supabase Storage (TUS Resumable):** Supports chunked uploads for large technical briefs, CAD packages, and media files up to bucket limits when configured.
3. **Tier 3 — MADECC-Owned Persistent Storage Node (`storage-server/madecc-storage-server.ts`):** Self-hosted persistent disk/NAS HTTP service owned by MADECC GROUP for large or long-term `/uploads/*` assets with zero third-party S3/R2/B2 lock-in. Supports direct local filesystem mode (`MADECC_MEDIA_STORAGE_DIR`) on VPS/cPanel Node servers or remote signed proxy mode (`MADECC_STORAGE_SERVER_URL`) from Netlify/Vercel serverless functions.

---

## 2. Supported File Types

Server-side MIME & extension validation (`src/server/routes/uploadRoutes.ts`) supports safe corporate and engineering assets including:

- **Images:** `.png`, `.jpg`, `.jpeg`, `.webp`, `.gif`, `.svg`, `.avif`
- **Documents & Engineering Briefs:** `.pdf`, `.docx`, `.doc`, `.xlsx`, `.csv`, `.txt`, `.md`
- **Archives & Encrypted Packages:** `.zip`, `.gpg`
- **Video & Audio:** `.mp4`, `.webm`, `.mov`, `.mp3`, `.wav`

Executable scripts (`.exe`, `.sh`, `.bat`, `.php`, `.js` uploads) and active HTML SVG payloads are rejected or sanitized.

---

## 3. Cross-Environment URL Resolution & Missing Asset Safety

- **`resolveMediaUrl()` (`src/lib/mediaUrlResolver.ts`):** Rewrites legacy `http://localhost:3000/uploads/...` or `127.0.0.1:3000` database links to root-relative `/uploads/...` in production so assets resolve across Netlify, Vercel, custom domains, and local dev.
- **No Fake 200 HTML for Missing Files:** Both `netlify.toml`, `netlify/functions/api.ts`, `vercel.json`, and Express (`src/server/app.ts`) prevent `/uploads/*` requests from falling back to `index.html`. Missing files return explicit `404` JSON (`MEDIA_NOT_FOUND_ON_NODE`).
- **Media Delivery Health Tab:** Available inside **Admin Dashboard -> Media Library** to audit live binary headers and detect viewer share URLs vs direct media files.

---

## 4. Running the Standalone 200 GB Storage Node

See [`storage-server/README.md`](./storage-server/README.md) for configuring `MADECC_STORAGE_API_KEY`, `MADECC_STORAGE_SIGNING_SECRET`, a 250+ GB persistent media volume (with 15 GiB OS safety reserve), and an independent backup disk (`MADECC_MEDIA_BACKUP_DIR`).
