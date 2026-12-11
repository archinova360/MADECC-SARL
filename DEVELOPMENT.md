# Development Guide — MADECC GROUP Platform

This guide explains the architecture, directory layout, development conventions, and verification workflow when working on the MADECC GROUP codebase in Visual Studio Code.

---

## 1. Repository Architecture

```text
├── api/
│   └── index.ts                    # Vercel serverless entrypoint wrapping Express app
├── netlify/
│   └── functions/
│       └── api.ts                  # Netlify serverless entrypoint wrapping Express app
├── public/                         # Static assets (manifest, icons, _redirects, robots, etc.)
├── scripts/                        # Maintenance, verification, and diagnostic scripts
├── storage-server/
│   ├── README.md                   # MADECC 200 GB persistent storage node instructions
│   └── madecc-storage-server.ts    # Standalone authenticated upload & media server
├── src/
│   ├── components/                 # React UI pages, Admin modules, ERP, Client Portal, CMS
│   ├── context/                    # Site settings, tenant, and CMS pages registry providers
│   ├── db/
│   │   ├── index.ts                # PostgreSQL connection pool & Drizzle client
│   │   ├── schema.ts               # Authoritative Drizzle ORM PostgreSQL schema
│   │   ├── seed.ts                 # Idempotent baseline records seeder
│   │   └── runSeed.ts              # CLI seed runner
│   ├── lib/
│   │   ├── csrfClient.ts           # Automatic CSRF token fetcher & header helper
│   │   ├── mediaUrlResolver.ts     # Cross-host media URL normalization & transform guard
│   │   ├── directUpload.ts         # Client multi-tier / chunked upload orchestration
│   │   └── ...
│   ├── middleware/
│   │   ├── auth.ts                 # Admin/Staff Firebase + Session + Access Key guards
│   │   └── ...
│   ├── server/
│   │   ├── app.ts                  # Central Express app, CORS, CSRF, Helmet-style headers, routers
│   │   ├── corsOrigins.ts          # Dynamic + wildcard allowed origins (Netlify/Vercel/custom)
│   │   ├── cmsDefaultPages.ts      # Default CMS public page templates
│   │   ├── storageService.ts       # Tiered upload persistence (Cloudinary / Supabase / MADECC Node / Local)
│   │   ├── securityLogger.ts       # Security telemetry, IP intelligence, and audit events
│   │   └── routes/                 # Domain-grouped Express route modules
│   ├── App.tsx                     # Root React SPA router & layout shell
│   └── main.tsx                    # React DOM entry point + Service Worker registration
├── server.ts                       # Node HTTP server attaching Express + Vite (dev) or dist/ (prod)
├── netlify.toml                    # Netlify build, redirects, CSP & cache headers
├── vercel.json                     # Vercel rewrites & security headers
├── drizzle.config.ts               # Drizzle Kit PostgreSQL configuration
└── package.json                    # Dependencies and npm scripts
```

---

## 2. How Dev vs Production Runs

- **Development (`npm run dev`):** `tsx server.ts` starts Express on `PORT` (default `3000`) and mounts Vite in middleware mode so frontend TSX/CSS edits hot-reload while `/api/*` and `/uploads/*` hit the live backend on the same origin.
- **Production (`npm run build && npm start`):** Vite compiles static assets into `dist/`, `esbuild` bundles `server.ts` into `dist/server.cjs`, and `node dist/server.cjs` serves both the API and `dist/` SPA bundle.
- **Serverless (`netlify/functions/api.ts`, `api/index.ts`):** Both wrap `getApp()` from `src/server/app.ts` using `serverless-http`.

---

## 3. Coding Conventions & Key Helpers

1. **Always Include Credentials & CSRF Headers on Mutations:**
   All client `POST`, `PUT`, `PATCH`, and `DELETE` calls to `/api/*` should pass `credentials: 'include'` and headers from `getCsrfHeaders()` (`src/lib/csrfClient.ts`).
2. **Use `resolveMediaUrl()` for Stored Media:**
   Pass all database image/video/document URLs through `resolveMediaUrl()` (`src/lib/mediaUrlResolver.ts`) so legacy localhost URLs resolve cleanly to the active domain and non-image files never receive raster image transforms.
3. **Avoid Hardcoded Production Domains in Application Logic:**
   Derive origins from `window.location.origin` on the client and `PUBLIC_APP_URL` / `VITE_PUBLIC_SITE_URL` / `SITE_URL` / `URL` on the server so Netlify previews, Vercel previews, localhost, and custom domains work seamlessly.
4. **Preserve Existing Admin & Database State:**
   Never run destructive schema drops or wipe production tables. New tables or columns must be additive in `src/db/schema.ts`.

---

## 4. Verification Workflow Before Every Commit

Before pushing changes from VS Code:

```powershell
# 1. Type-check all client and server TypeScript
npm run lint

# 2. Verify full production bundle (Vite + esbuild server)
npm run build

# 3. Check git working tree so .env or temp files are never committed
git status
```
