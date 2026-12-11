# Environment Variables Reference — MADECC GROUP

All environment templates live in [`.env.example`](./.env.example). Never commit `.env` or place private credentials inside `VITE_*` variables (anything prefixed with `VITE_` is bundled into public browser JavaScript).

---

## 1. Core Application & Database

| Variable | Scope | Description |
| :--- | :--- | :--- |
| `NODE_ENV` | Server | `development` locally, `production` when deployed |
| `PORT` | Server | HTTP port (`3000` default and required in local/preview environments) |
| `DATABASE_URL` | Server Secret | Primary PostgreSQL connection string (`?sslmode=require` recommended) |
| `DIRECT_DATABASE_URL` | Server Secret | Direct PostgreSQL URL used by `drizzle-kit` migrations |
| `APP_URL` | Server/URL | Local or server base URL (`http://localhost:3000` in dev) |
| `PUBLIC_APP_URL` | Public URL | Primary HTTPS origin used for OAuth callbacks, emails, and canonical links |
| `VITE_PUBLIC_SITE_URL` | Build-Time Public | Optional public site origin for SEO tags |
| `ALLOWED_ORIGIN` | Server | Extra explicit CORS origin when hosting frontend and backend separately |

---

## 2. Security, Sessions & Access Control

| Variable | Scope | Description |
| :--- | :--- | :--- |
| `SESSION_SECRET` | Server Secret | HMAC-SHA256 signing secret for admin, reviewer, and client cookies (`openssl rand -hex 32`) |
| `CSRF_SECRET` | Server Secret | Signing secret for server-issued CSRF protection tokens |
| `INTEGRATION_ENCRYPTION_KEY` | Server Secret | 32+ byte AES-256-GCM key for external integration credentials |
| `SOCIAL_TOKEN_ENCRYPTION_KEY` | Server Secret | 32+ byte encryption key for social channel OAuth tokens |
| `ADMIN_EMAIL` | Server | Primary authorized administrator email (`kreboya603@gmail.com`) |
| `ADMIN_ACCESS_KEY` | Server Secret | Optional server-verified emergency admin key (minimum 16 characters) |
| `META_REVIEWER_EMAIL` / `META_REVIEWER_PASSWORD` | Server Secret | Dedicated auditor/reviewer account credentials |

---

## 3. Firebase Authentication & AI Services

| Variable | Scope | Description |
| :--- | :--- | :--- |
| `FIREBASE_PROJECT_ID` | Server | Firebase project ID matching `firebase-applet-config.json` |
| `FIREBASE_CLIENT_EMAIL` / `FIREBASE_PRIVATE_KEY` | Server Secret | Optional Firebase Admin SDK service-account credentials |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | Server Secret | Alternative single-JSON Firebase Admin service-account key |
| `GEMINI_API_KEY` | Server Secret | Google Gemini API key consumed exclusively by server `/api/*` routes |

---

## 4. Media Storage (200 GB Hybrid Architecture)

| Variable | Scope | Description |
| :--- | :--- | :--- |
| `MEDIA_LIBRARY_QUOTA_GB` | Server | Enforced media library capacity (`200`) |
| `CLOUDINARY_URL` / `CLOUDINARY_CLOUD_NAME` / `CLOUDINARY_API_KEY` / `CLOUDINARY_API_SECRET` | Server Secret | Tier 1 Cloudinary CDN media storage |
| `SUPABASE_URL` / `SUPABASE_ANON_KEY` / `SUPABASE_SERVICE_ROLE_KEY` / `SUPABASE_BUCKET` | Server Secret | Tier 2 Supabase Storage / TUS resumable uploads |
| `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` | Public Client | Public Supabase project coordinates for direct client TUS upload when configured |
| `MADECC_STORAGE_SERVER_URL` | Server | Base HTTPS URL of MADECC's persistent 200 GB storage node (`storage-server/`) |
| `MADECC_STORAGE_API_KEY` | Server Secret | Upload authentication key for `storage-server` |
| `MADECC_STORAGE_SIGNING_SECRET` | Server Secret | Signed upload/download token secret for `storage-server` |
| `MADECC_STORAGE_PUBLIC_BASE_URL` | Server/Public | Public HTTPS media origin for serving stored assets |
| `MADECC_MEDIA_STORAGE_DIR` | Server | Local/VPS persistent upload directory (outside `/tmp` and `dist/`) |
| `MADECC_MEDIA_BACKUP_DIR` | Server | Separate volume directory for backup snapshots |
| `MADECC_FS_OVERHEAD_RESERVE_BYTES` | Server | Filesystem safety reserve (`16106127360` = 15 GiB default) |

---

## 5. Email (SMTP), Social OAuth & Payments

- **SMTP:** `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`
- **Social Channels:** `META_APP_ID`, `META_APP_SECRET`, `FACEBOOK_CLIENT_ID`, `INSTAGRAM_CLIENT_ID`, `YOUTUBE_CLIENT_ID`, `TIKTOK_CLIENT_ID`, `WHATSAPP_CLIENT_ID`, `LINKEDIN_CLIENT_ID`, `X_CLIENT_ID` (and matching `*_SECRET` variables)
- **Payments (Optional):** `FLUTTERWAVE_*`, `STRIPE_*`, `PAYPAL_*`, `MTN_MOMO_*`, `ORANGE_MONEY_*`
- **Netlify API Deployment Hooks:** `NETLIFY_AUTH_TOKEN`, `NETLIFY_SITE_ID`, `NETLIFY_BUILD_HOOK_URL`, `NETLIFY_LIVE_URL`
