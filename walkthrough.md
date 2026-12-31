# MADECC GROUP — Optimization, Key Rotation & Live Production Verification

## Overview
This update enhances the existing MADECC GROUP platform with zero-downtime AES-256-GCM encryption key rotation, expanded Google AdSense CSP rules, local MADECC service media fallbacks (replacing external Unsplash/demo video URLs on primary public screens), and a live HTTP audit of `https://madeccgroup.online/`.

# Security Summary

1. **Key-fingerprinted encryption & zero-downtime key rotation (`src/server/integrations/cryptoHelper.ts`, `src/server/routes/cmsRoutes.ts`, `src/components/AdminSmtpAndSeoSettings.tsx`)**:
   - Upgraded credential encryption to `v2:<keyId>:<iv>:<authTag>:<cipher>` using a safe 8-char SHA-256 key fingerprint while retaining full decryption compatibility with legacy `v1:` ciphertexts.
   - Added `INTEGRATION_ENCRYPTION_KEY_PREVIOUS` (comma-separated) multi-key ring support so existing encrypted SMTP and external integration secrets remain decryptable during key rotation.
   - Added administrator-only endpoints `GET /api/admin/security/encryption-status` and `POST /api/admin/security/rotate-encryption-key` plus a confirmation-gated **Credential Encryption & Key Rotation** panel in Site Settings. Plaintext keys and ciphertexts are never exposed to the browser.
2. **AdSense CSP hardening (`netlify.toml`, `vercel.json`, `src/server/app.ts`)**:
   - Added `https://*.adtrafficquality.google` and `https://pagead2.googlesyndication.com` to `script-src`, `connect-src`, and `frame-src` alongside `googleads.g.doubleclick.net` and `tpc.googlesyndication.com`.
3. **Previously completed hardening retained**:
   - Staff CMS endpoint strips SMTP fields; outbound SMTP hosts reject loopback/metadata addresses; email sending reports honest failures when unconfigured; visitor FAQ emails escape HTML input; legal/email copy reflects `NIU: P030217852934P` (registration pending).

## PoC Verification

- **Encryption & Key Rotation Automated Test**: Verified via `npx tsx` that (1) `v2:` encryption embeds the active key fingerprint, (2) legacy `v1:` and previous-key `v2:` records decrypt cleanly when `INTEGRATION_ENCRYPTION_KEY_PREVIOUS` is set, (3) `reEncryptIntegrationCredentials()` re-encrypts both under the new active key, (4) re-encrypted records continue decrypting after removing the old key, and (5) unrotated old-key records fail honestly once the old key is removed.
- **Build & Type-Check**: `compile_applet` (Vite production build) and `lint_applet` (`tsc --noEmit`) passed with zero errors.
- **Live Domain Audit (`https://madeccgroup.online/`, Netlify Edge, 2026-12-30)**:
  - `HTTP 200` on `/`, `/ads.txt` (`google.com, pub-7227721489757915, DIRECT, f08c47fec0942fa0`), `/robots.txt`, `/sitemap.xml`, `/manifest.json`, `/llms.txt`, `/api/health`, `/api/cms/settings`, `/api/services` (4 items, all using Unsplash URLs), `/api/blogs` (0 items), `/api/banners` (0 items), `/api/team` (0 items), `/api/reviews` (0 items), `/api/documents` (0 items), `/api/gallery` (0 items).
  - **Live Issues Confirmed (stale Netlify deployment)**:
    1. `GET /api/projects` returns `HTTP 500` (`Failed query: select ... from "projects"`) because the deployed version has not applied the `withMediaSchemaSelfHeal` / additive `ALTER TABLE projects` code from this workspace.
    2. Live `index.html` still serves the older `<title>MADECC GROUP</title>`, empty `<noscript></noscript>`, 16-URL `sitemap.xml` (workspace has 26 URLs), and `robots.txt` without `Mediapartners-Google`.
    3. Live CSP header is missing `googleads.g.doubleclick.net`, `tpc.googlesyndication.com`, and `*.adtrafficquality.google` in `script-src`/`connect-src`/`frame-src`.
    4. Live `/api/cms/settings` does not yet include `adsenseConfig`, `analyticsConfig`, or `smtpConfigured`.
    5. Live `/api/health` reports `"environment": "development"`.
- **Blocked Externally (credentials absent in sandbox)**: Live Neon PostgreSQL write/redeploy persistence, live SMTP `verify()` and test email delivery, live Supabase/Cloudinary upload & retrieval tests, pushing to GitHub/Netlify production deployment, and live Lighthouse/AdSense dashboard review.
