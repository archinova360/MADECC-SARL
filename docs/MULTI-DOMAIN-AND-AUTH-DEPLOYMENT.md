# MADECC GROUP — Multi-Domain, Neon-Centralized Authentication & Universal Deployment Guide

This document explains how to configure, claim, secure, and deploy the enhanced **MADECC GROUP** enterprise platform across **Vercel**, **Netlify**, **WordPress**, **PWA**, **cPanel (Node.js)**, **VPS**, **Docker**, and **traditional PHP hosting**.

---

## 1. Core Architecture Principles

1. **Single Authoritative Authentication Source (Neon PostgreSQL)**:
   - All Super Admin and staff accounts, Argon2id password hashes (`@noble/hashes/argon2.js`, zero native addons), roles (23 seeded + dynamic custom roles), permissions, password reset tokens, email verification codes, invitations, sessions, and audit logs live in **Neon PostgreSQL**.
   - Never rely on browser `localStorage` or WordPress databases as a second independent user authority.
2. **Domain-Independent Multi-Domain Operation**:
   - Requests dynamically resolve domain context from `X-Forwarded-Host` / `Host` via `GET /api/public/domain-context` backed by `domain_settings`, `domain_verification_records`, and `tenant_domains`.
   - Additional domains can be registered, branded, configured for SEO/GA4/AdSense/email sender, and verified with **real DNS TXT lookup** (`_madecc-verify.<domain>`) inside `/enterprise-control`.
3. **Cross-Domain SSO**:
   - Uses short-lived (60-second) single-use authorization codes via `POST /api/enterprise-auth/cross-domain/issue` and `POST /api/enterprise-auth/cross-domain/exchange` restricted to registered active domains and env-allowlisted origins. No cross-domain cookie sharing is assumed.

---

## 2. Required Production Environment Variables

Configure these server-side environment variables (never prefix private secrets with `VITE_`):

| Variable | Purpose |
| :--- | :--- |
| `DATABASE_URL` | Pooled Neon PostgreSQL connection string (`?sslmode=require`) |
| `DIRECT_DATABASE_URL` | Direct Neon PostgreSQL connection string for SQL migrations |
| `INTEGRATION_ENCRYPTION_KEY` | 32+ byte random key for AES-256-GCM encryption of SMTP & integration secrets |
| `INTEGRATION_ENCRYPTION_KEY_PREVIOUS` | Optional comma-separated prior key(s) during zero-downtime key rotation |
| `SUPER_ADMIN_BOOTSTRAP_TOKEN` | One-time secret (min 16 chars) required for initial Super Admin claiming at `/claim-admin` |
| `ALLOWED_EXTRA_ORIGINS` | Optional comma-separated list of additional trusted origins/domains |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | SMTP mail settings (DB-persisted encrypted settings in Admin Dashboard override env fallbacks) |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_BUCKET` | Persistent Supabase Storage configuration |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Cloudinary CDN configuration |

---

## 3. Database Migration

Apply the additive, idempotent migration before opening `/claim-admin`:

```bash
psql "$DIRECT_DATABASE_URL" -f drizzle/0002_enterprise_identity_multidomain.sql
```

The server also runs `ensureEnterpriseAuthTables()` automatically and idempotently on first access, seeding:
- 21 granular permission codes
- 23 standard enterprise roles mapped to `/portal/:slug` workspaces
- Singleton `platform_ownership` row (`claimed = FALSE`)
- Initial `super_admin_claim_allowlist` rows (`archinova360@gmail.com` and `madeccco@gmail.com`)

To roll back manually if ever needed, inspect the `-- DOWN` section at the bottom of `drizzle/0002_enterprise_identity_multidomain.sql`.

---

## 4. Initial Super Admin Claiming Procedure

1. Ensure `DATABASE_URL`, SMTP, and `SUPER_ADMIN_BOOTSTRAP_TOKEN` (16+ chars) are configured on the live host.
2. Open `https://<your-domain>/claim-admin`.
3. Enter an allowlisted administrator email and `SUPER_ADMIN_BOOTSTRAP_TOKEN` to send a single-use 6-digit verification code via SMTP.
4. Enter the 6-digit code, full name, and a strong password (10+ characters with upper, lower, number, and special character).
5. Upon success:
   - The password is hashed with **Argon2id** and stored in `user_credentials`.
   - The `super_admin` role is assigned in `user_roles`.
   - `platform_ownership.claim_disabled` is permanently set to `TRUE`, locking public claiming.
6. Sign in anytime at `/login`, or manage allowlist, staff accounts, roles, domains, and sessions at `/enterprise-control`.

---

## 5. Hosting & Deployment Matrix

### A. Vercel
- Build command: `npm run build`
- Output directory: `dist`
- API serverless entry: configured in `vercel.json`
- Add all production env vars in **Project Settings → Environment Variables**.
- Add custom domains in **Project Settings → Domains** (Vercel provisions TLS automatically).

### B. Netlify
- Build command: `npm run build`
- Publish directory: `dist`
- Serverless functions: `netlify/functions/api.ts` (redirects configured in `netlify.toml`)
- Add all production env vars in **Site Configuration → Environment Variables**.
- **Important**: Do not mark public URLs (`APP_URL`, `PUBLIC_APP_URL`) as secret values or Netlify Secrets Scanning may flag them inside `dist/index.html` / `dist/sitemap.xml`.
- Add custom domains in **Domain Management** (Netlify provisions TLS automatically).

### C. WordPress Integration (No Second User Database)
- Upload and activate `wordpress/madecc-core-business-plugin` (and optionally `wordpress/madecc-group-theme`).
- In **WP Admin → MADECC Core Settings**, set **MADECC Core API Base** to your active platform domain (e.g., `https://madeccgroup.online` or any subsidiary domain).
- Use shortcodes on WordPress pages:
  - `[madecc_staff_portal_link portal="login" label="Staff Sign In"]`
  - `[madecc_staff_portal_link portal="hr" label="HR Portal"]`
  - `[madecc_portal_login_url]`
- Visitors navigating to `/madecc-portal` or `/staff-login` redirect directly to the centralized Neon login page.

### D. Progressive Web App (PWA)
- `vite.config.ts` Workbox configures `NetworkOnly` for `/api/.*`, ensuring API responses, sessions, and private portal data are **never cached** offline.
- Static icons, manifest, and public shell remain installable across desktop and mobile.

### E. cPanel Node.js Hosting
1. Run `npm ci && npm run build` locally or in CI.
2. Upload the built project (`dist/`, `src/server/`, `package.json`, `package-lock.json`, `server.ts`).
3. In **cPanel → Setup Node.js App**, select Node.js 20+, set Application Startup File to `server.ts` (or compiled JS entry via `npx tsx server.ts`), configure all env vars, and restart.
4. Enable **AutoSSL / Let's Encrypt** for every assigned domain.

### F. VPS (Ubuntu / Nginx / PM2)
```bash
npm ci && npm run build
pm2 start "npx tsx server.ts" --name madecc-enterprise
pm2 save && pm2 startup
```
Proxy Nginx `443` traffic with Certbot TLS to `http://127.0.0.1:3000`, forwarding `Host`, `X-Forwarded-Host`, `X-Forwarded-For`, and `X-Forwarded-Proto`.

### G. Docker
```dockerfile
FROM node:20-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build
ENV NODE_ENV=production
EXPOSE 3000
CMD ["npx", "tsx", "server.ts"]
```

### H. Traditional Shared PHP Hosting (Front-End Proxy + WordPress)
Traditional PHP-only hosts cannot run the Express/Argon2id Node.js server natively. Deploy the Node.js backend + Neon database on Vercel, Netlify, a VPS, or Docker, and install the **MADECC Core Business WordPress Plugin** on the PHP host pointing `madecc_core_api_base` to your live Node.js platform URL.
