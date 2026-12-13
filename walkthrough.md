# Security Summary

This walkthrough documents the security audit, access-control fixes, corporate accuracy cleanup, and live verification completed across the **MADECC GROUP** web platform (`server.ts`, Express routes, PostgreSQL client/ERP APIs, and React frontend).

### Key Vulnerabilities Resolved

1. **Client Portal Authentication Bypass & Cross-Client Access (IDOR):**
   - Removed the unauthenticated `?clientId=` query parameter fallback on `/api/client/me` and removed permissive `OR i.client_id IS NULL` invoice matching that could expose unassigned client invoices.
   - Replaced unsigned legacy `clt_<id>` cookies with HMAC-SHA256 signed `HttpOnly` session cookies (`clt2.<id>.<exp>.<sig>`, `Secure` + `SameSite=None; Partitioned` on HTTPS, `SameSite=Lax` on local HTTP) and enforced `requireClientSelfOrStaff` and `requireClientProjectAccessOrStaff` middleware across `/api/client/*` endpoints (`me`, `profile/:id`, `projects`, `milestones`, `invoices`).
   - Added `requireClientOrStaff` and invoice ownership + positive payment amount validation (`paidAmt > 0`) on `POST /api/erp/invoices/:id/record-payment`.

2. **Client Password Storage:**
   - Replaced plaintext client password storage and comparison with salted `scrypt` hashing (`scrypt$<salt>$<hex>`) using constant-time verification (`crypto.timingSafeEqual`), while seamlessly upgrading legacy credentials upon login and omitting `password_hash` from SQL query projections.

3. **Unauthenticated ERP & Engineering Operations Routes:**
   - Protected `/api/erp/*` administration endpoints (`clients`, `projects`, `invoices`, `share-email`, etc.), `/api/change-orders*`, `/api/inventory*`, `/api/payment-certificates*`, `/api/subcontracts*`, `/api/site-daily-logs*`, and `/api/construction-intelligence/*` with `requireStaffOrAdmin`.
   - Updated frontend administration components (`ErpManagementCenter.tsx`, `EnterpriseErpHub.tsx`, `AIConstructionIntelligence.tsx`) and `ClientPortal.tsx` to send `credentials: 'include'` and valid `X-CSRF-Token` headers.

4. **Narrowed CSRF Exemptions:**
   - Removed overly broad prefix bypasses (`req.path.startsWith('/client')` and `req.path.startsWith('/erp')`) in `src/server/app.ts` so CSRF verification applies uniformly across authenticated client and ERP mutations, exempting only explicit unauthenticated login/recovery and public calculator endpoints (`/client/login`, `/client/logout`, `/client/forgot-password`, `/erp/estimates/calculate`).

5. **HTML Injection Prevention in Outbound Emails:**
   - Added HTML escaping (`escapeHtml`) across user-supplied fields in notification emails (`authRoutes.ts`, `quotesRoutes.ts`, `erpRoutes.ts`, `erpPlatformRoutes.ts`).
   - Sanitized custom HTML bodies in `/api/erp/share-email` via `sanitizeRichHtml()` and validated `actionUrl` / `reportUrl` links to accept safe `http(s)://` targets only.

6. **Eliminated Simulated File Analysis & Multi-Host Origin Fixes:**
   - Replaced simulated file-upload behavior in `AIConstructionIntelligence.tsx` with genuine file selection and `uploadMediaAssetDirect` persistence.
   - Added `resolveSafePublicOrigin()` in `src/server/corsOrigins.ts` to sanitize malformed environment URLs (preventing invalid `sitemap.xml` `<loc>` output) and added Vercel origin support alongside Netlify and custom domains.

### Remaining Dependency Advisory Summary

Running `npm audit --omit=dev --json` identified **34** third-party production dependency advisories (**15** moderate, **17** high, **2** critical, including transitive notices affecting `proxy-addr` and `websocket-driver`). Dependencies were left intact to avoid breaking existing builds and runtime integrations; scheduling targeted package upgrades in a staged release window is recommended.

---

## PoC Verification

All checks below were executed live against the compiled and restarted application server at `http://127.0.0.1:3000`:

1. **Public Health, SEO Feeds & Static Asset Checks:**
   - `GET /api/health` -> `HTTP 200` (`{"status":"ok",...,"service":"MADECC GROUP Portal API"}`)
   - `GET /api/auth/diagnostics` -> `HTTP 200` (`projectIdMismatch: false`)
   - `GET /sitemap.xml` -> `HTTP 200` (`Content-Type: application/xml; charset=utf-8`, valid `<loc>https://madeccgroup.online/</loc>`)
   - `GET /robots.txt` -> `HTTP 200` (`Content-Type: text/plain; charset=utf-8`, `Disallow: /admin`, `/api/`, `/login`)
   - `GET /ads.txt`, `/llms.txt`, `/ai-catalog.json`, `/api/services`, `/api/projects`, `/api/blogs`, `/api/public/faqs`, `/api/cms/pages`, `/logo.webp` -> `HTTP 200`
   - `GET /uploads/nonexistent-probe.png` -> `HTTP 404` JSON (`MEDIA_NOT_FOUND_ON_NODE`, preventing HTML fallback masking)

2. **Unauthorized Access & IDOR Prevention:**
   ```bash
   curl -i http://127.0.0.1:3000/api/erp/clients
   # HTTP/1.1 401 Unauthorized -> {"error":"Unauthorized: Missing token"}

   curl -i "http://127.0.0.1:3000/api/client/me?clientId=1"
   # HTTP/1.1 401 Unauthorized -> {"success":false,"message":"Not authenticated"}

   curl -i http://127.0.0.1:3000/api/client/1/invoices
   # HTTP/1.1 401 Unauthorized -> {"success":false,"message":"Unauthorized: Client authentication required."}

   curl -i http://127.0.0.1:3000/api/client/1/projects
   # HTTP/1.1 401 Unauthorized -> {"success":false,"message":"Unauthorized: Client authentication required."}

   curl -i http://127.0.0.1:3000/api/change-orders
   # HTTP/1.1 401 Unauthorized -> {"error":"Unauthorized: Missing token"}

   curl -i http://127.0.0.1:3000/api/inventory
   # HTTP/1.1 401 Unauthorized -> {"error":"Unauthorized: Missing token"}

   curl -i http://127.0.0.1:3000/api/admin/security/summary
   # HTTP/1.1 401 Unauthorized -> {"error":"Unauthorized: Missing token"}
   ```

3. **Legacy Unsigned Cookie Rejection:**
   ```bash
   curl -i -H "Cookie: madecc_client_token=clt_1" http://127.0.0.1:3000/api/client/me
   # HTTP/1.1 401 Unauthorized -> {"success":false,"message":"Not authenticated"}
   ```

4. **CSRF & Authenticated Mutation Enforcement:**
   ```bash
   curl -i -X POST -H "Content-Type: application/json" -d "{}" http://127.0.0.1:3000/api/client/profile/1
   # HTTP/1.1 403 Forbidden -> {"error":"Forbidden: Missing CSRF token header (X-CSRF-Token)..."}

   curl -i -X POST -H "Content-Type: application/json" -d "{}" http://127.0.0.1:3000/api/erp/invoices/1/record-payment
   # HTTP/1.1 403 Forbidden -> {"error":"Forbidden: Missing CSRF token header (X-CSRF-Token)..."}

   curl -i -X POST -H "Content-Type: application/json" -d "{}" http://127.0.0.1:3000/api/erp/clients
   # HTTP/1.1 403 Forbidden -> {"error":"Forbidden: Missing CSRF token header (X-CSRF-Token)..."}

   curl -i -X POST -H "Content-Type: application/json" -d "{}" http://127.0.0.1:3000/api/erp/share-email
   # HTTP/1.1 403 Forbidden -> {"error":"Forbidden: Missing CSRF token header (X-CSRF-Token)..."}
   ```
   When repeating `POST /api/erp/clients` with a valid CSRF cookie and `X-CSRF-Token` header retrieved from `/api/csrf-token`, CSRF validation passes and the server authentication guard rejects the request with `HTTP 401` (`{"error":"Unauthorized: Missing token"}`).

5. **Backend Hardening, WordPress Theme/Plugin Packaging & Virtual Builder Verification (`npm test`):**
   - Hardened `procurementRoutes.ts`, `crmRoutes.ts`, `corporateRoutes.ts`, `proDocStudioRoutes.ts`, `erpRoutes.ts`, `calculatorRoutes.ts`, `documentRoutes.ts`, and `salesRoutes.ts`: eliminated hanging `POST /api/public/subcontractors/register`, escaped dynamic outbound email fields with `escapeHtml`, replaced `Math.random()` token/reference generation with Node `crypto`, enforced `requireStaffOrAdmin` across internal ERP/HR/BOQ/structural/takeoff/contract/receipt endpoints, rejected duplicate unauthenticated contract overwrites (`HTTP 409`), restricted digital download redirects to validated HTTPS or local media paths, and replaced static assistant fallback estimates with dynamic `projectContext` formula calculations.
   - Packaged standalone installable WordPress artifacts (`wordpress/madecc-group-theme/` and `wordpress/madecc-core-business-plugin/`) into `/wordpress/packages/madecc-group-theme.zip` (30 files) and `/wordpress/packages/madecc-core-business-plugin.zip` (8 files) via pure-TypeScript PKZIP serialization (`src/server/integrations/zipBuilder.ts`) and exposed `requireAdmin`-protected download routes under `/api/admin/integrations/artifacts/wp-theme-zip` and `/api/admin/integrations/artifacts/wp-plugin-zip`.
   - Ran `npm run lint` (`tsc --noEmit`), `npm run build`, and `npm test` (`tsx scripts/runTests.ts`) against `http://127.0.0.1:3000`:
     - **18/18 automated unit and live HTTP security tests passed, 0 failed** (including PKZIP CRC-32 validation of both `.zip` archives, XSS escaping in builder exports and rich HTML sanitizer, PostgreSQL/MySQL schema translator, prompt CSRF/validation handling on `/api/public/subcontractors/register`, and `401/403` enforcement on protected staff, BOQ, contract, receipt, and WordPress artifact routes).
   - **WordPress / PHP Live Runtime Note (`NOT TESTED`):** PHP CLI and a live WordPress instance are not installed in this container, so PHP template execution and WordPress Admin activation require live deployment verification in a PHP 7.4+ / WordPress environment.

