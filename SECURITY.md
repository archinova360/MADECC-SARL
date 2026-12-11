# Security Architecture & Hardening Guide — MADECC GROUP

This document summarizes the security controls protecting the MADECC GROUP platform across authentication, sessions, CSRF protection, input sanitization, and deployment boundaries.

---

## 1. Authentication & Role Separation

- **Admin & Staff (`src/middleware/auth.ts`):**
  - Verifies Firebase ID tokens (`firebase-admin` / project audience checks) and issues HTTP-only server-backed `auth_sessions` cookies (`SameSite=None; Secure; Partitioned` on HTTPS, `SameSite=Lax` on local HTTP).
  - Enforces strict role checks (`requireAdmin`, `requireStaffOrAdmin`) against `ADMIN_EMAIL` (`kreboya603@gmail.com`) and database-registered `authorized_login_emails`.
  - Supports server-side `ADMIN_ACCESS_KEY` verification using constant-time digest comparison and never exposes admin secrets in client JS bundles.
- **Client Portal (`src/server/routes/erpPlatformRoutes.ts`):**
  - Stores per-client salted `scrypt` password hashes (`scrypt$<salt>$<hex>`) with timing-safe verification and automatic upgrade for legacy hashes on login.
  - Issues HMAC-SHA256 signed `HttpOnly` cookies (`clt2.<id>.<exp>.<sig>`) and enforces `requireClientSelfOrStaff` and `requireClientProjectAccessOrStaff` ownership guards across client profiles, projects, milestones, and invoices.

---

## 2. Request Integrity & Input Protections

- **CSRF Protection (`src/server/app.ts`, `src/lib/csrfClient.ts`):**
  State-changing requests (`POST`, `PUT`, `PATCH`, `DELETE`) require valid double-submit / signed `X-CSRF-Token` validation. Only strictly necessary unauthenticated login/public endpoints are exempt.
- **HTML & Rich Text Sanitization (`src/server/cmsSanitizer.ts`, route helpers):**
  - All dynamic values interpolated into HTML notification emails (`authRoutes.ts`, `quotesRoutes.ts`, `erpRoutes.ts`, `erpPlatformRoutes.ts`) are HTML-escaped via `escapeHtml()`.
  - Email-shared custom bodies and CMS rich-text payloads pass through `sanitizeRichHtml()` to strip `<script>`, inline event handlers (`on*`), and `javascript:` URLs.
- **SSRF & Remote Fetch Protection (`src/server/storageService.ts`):**
  Remote URL imports and OpenGraph probes validate `https://` targets and block private, loopback, and cloud metadata IP ranges.
- **Security Telemetry:**
  `security_events`, `security_blocked_ips`, and `security_audit_trail` record suspicious activity and administrative mutations without leaking internal credentials or PII in API errors.

---

## 3. Production Hardening Checklist

1. Set strong random 32+ byte hex values for `SESSION_SECRET`, `CSRF_SECRET`, `INTEGRATION_ENCRYPTION_KEY`, and `SOCIAL_TOKEN_ENCRYPTION_KEY`.
2. Ensure `NODE_ENV=production` is set in production so security cookies enforce `Secure` over HTTPS.
3. Restrict Firebase Authorized Domains exclusively to your verified domains (`madeccgroup.online`, `www.madeccgroup.online`, active `.netlify.app` / `.vercel.app` origins).
4. Review `npm audit --omit=dev` regularly and schedule routine dependency maintenance updates in non-breaking windows.
