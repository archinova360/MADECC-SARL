# MADECC GROUP — Universal Multi-Platform Deployment & Media Delivery Matrix

This matrix documents verified configurations, parity behavior between development and production, and required external console settings across all supported hosting environments.

---

## 1. Platform Support & Readiness Matrix

| Platform | Entry Point & Config | Media Delivery (`/uploads/*` & Cloud) | Auth & Session Persistence | Status |
| :--- | :--- | :--- | :--- | :--- |
| **Netlify (Primary Production)** | `netlify.toml`, `public/_redirects`, `netlify/functions/api.ts` | Cloudinary (`res.cloudinary.com`), Supabase (`*.supabase.co`), `/uploads/*` routed to Netlify Function (`api.ts`) + optional `MADECC_STORAGE_SERVER_URL` proxy; JSON 404 on missing assets | Neon PostgreSQL `auth_sessions` cookie (`HttpOnly`, `SameSite=Lax`, `Secure`) + Firebase Admin verification + Redirect fallback | **Configured & Verified Locally** (requires live domain allowlist in Firebase Console) |
| **Vercel** | `vercel.json`, `api/index.ts`, `src/server/app.ts` | Same-origin `/api/(.*)` and `/uploads/(.*)` rewrites to `/api` serverless handler; SPA fallback excludes `/api/` and `/uploads/` | Neon PostgreSQL `auth_sessions` + Firebase Auth + Redirect fallback | **Configured** |
| **cPanel / VPS (Node.js)** | `npm run build` → `npm start` (`dist/server.cjs` via `server.ts`, port `3000`) | Direct persistent disk serving from `MADECC_MEDIA_STORAGE_DIR` or `./uploads` + Cloudinary/Supabase | Full Express + Neon PostgreSQL session store + CSRF & CSP headers | **Configured** |
| **cPanel / Shared PHP / InfinityFree** | `madecc-php-bridge.php` (generated via `src/server/integrations/bridgeGenerators.ts`) | Static asset URLs via Cloudinary / Supabase or `MADECC_STORAGE_SERVER_URL`; file/page sync via HMAC-SHA256 signed PHP bridge | Replay-protected HMAC-SHA256 (`X-MADECC-Timestamp`, `X-MADECC-Nonce`, `X-MADECC-Signature`) | **Prepared Template** (note: InfinityFree JS anti-bot `__test` blocks unattended API polling; use static/export sync bundle fallback) |
| **WordPress Sites** | `madecc-wp-connector.php` (`madecc-connector/v1/*` plugin from `bridgeGenerators.ts`) | Preserves WordPress media library while syncing curated pages/posts cleanly via Gutenberg block exporter | WordPress Application Passwords or HMAC-SHA256 shared secret (`MADECC_CONNECTOR_SECRET`) | **Prepared Template** |
| **MADECC Storage Server (200 GB Node)** | `storage-server/madecc-storage-server.ts` | Authoritative persistent `/uploads/*` storage node referenced via `MADECC_STORAGE_SERVER_URL` / `MADECC_STORAGE_PUBLIC_BASE_URL` | Token-authenticated upload API + public CORS/CSP-aligned HTTPS media delivery | **Prepared Node Service** |

---

## 2. Production Media Delivery Rules

1. **Zero Localhost URLs in Production:** `resolveMediaUrl()` (`/src/lib/mediaUrlResolver.ts`) normalizes legacy `http://localhost:3000/uploads/...` or `http://127.0.0.1:3000/uploads/...` paths to root-relative `/uploads/...` when running on a non-localhost origin.
2. **HTML Share Link Detection:** URLs pointing to viewer pages rather than raw media binaries (for example `https://kommodo.ai/i/...`) are detected as non-direct media sources. Server `/api/resolve-image` extracts OpenGraph/Twitter image tags where permitted under strict SSRF guards (`validateRemoteHttpsUrlForSsrf` + `safeExternalHttpsFetch`), and the Admin Media Delivery Health console flags unresolved share URLs without mutating database records automatically.
3. **Cloudinary Non-Image Transform Guard:** Auto-optimization transforms (`f_auto,q_auto`) are applied only to raster Cloudinary `/image/upload/` URLs (never `.svg`, `.pdf`, `.zip`, `.docx`, `.gpg`, video, or audio).
4. **No Fake 200 HTML for Missing Media:** Both `netlify.toml`, `netlify/functions/api.ts`, `vercel.json`, and `src/server/app.ts` prevent `/uploads/*` from falling through to SPA `index.html`. Missing files return explicit `404` JSON (`MEDIA_NOT_FOUND_ON_NODE`).
5. **Service Worker Cache Safety:** Workbox runtime caching excludes `/api/*` and `/uploads/*` from offline navigation fallback so broken/dynamic media never caches as HTML.

---

## 3. Netlify & Firebase Console Checklist (External Manual Steps)

Before or immediately after deploying to Netlify:

1. **Firebase Console → Authentication → Settings → Authorized domains:**
   Add every active frontend origin so Google Sign-In (`signInWithPopup` and `signInWithRedirect`) and Email/Password admin login work cleanly for `kreboya603@gmail.com` and assigned staff:
   - `madeccgroup.online`
   - `www.madeccgroup.online`
   - Your active `*.netlify.app` site domain and preview subdomains
   - `localhost` (for local development)
2. **Netlify Site Environment Variables:**
   Verify the following environment variables exist in Netlify Site Configuration (no private keys in client `VITE_*` variables):
   - `DATABASE_URL` (Neon PostgreSQL connection string)
   - `FIREBASE_PROJECT_ID` (and `FIREBASE_CLIENT_EMAIL` / `FIREBASE_PRIVATE_KEY` or `FIREBASE_SERVICE_ACCOUNT_JSON` if using service-account Admin SDK verification)
   - `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`
   - `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (if Supabase TUS storage is active)
   - Optional: `MADECC_STORAGE_SERVER_URL` pointing to your deployed MADECC 200 GB Storage Server if legacy `/uploads/*` assets are stored externally outside Cloudinary/Supabase.
3. **Post-Deploy Verification Endpoints:**
   - `GET https://<your-domain>/api/health` → HTTP `200` JSON
   - `GET https://<your-domain>/api/auth/diagnostics` → verify `projectId`, `dbSessionStoreOk: true`, and `adminSdkInitialized`
   - `GET https://<your-domain>/uploads/nonexistent-probe.png` → HTTP `404` JSON (`MEDIA_NOT_FOUND_ON_NODE`, not HTML)
   - Open Admin Dashboard → Media Library → **Media Delivery Health** tab → click **Verify Live URLs** to confirm every published banner, project, product, blog, and document asset returns valid binary media headers.
