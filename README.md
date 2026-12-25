# MADECC GROUP — Official Corporate Website & Enterprise Management Platform

**Building Cameroon's Future**  
Headquarters: **Yaoundé, Centre Region, Republic of Cameroon**  
Official Portal: **https://madeccgroup.online** (multi-host portable across Netlify, Vercel, cPanel/VPS Node.js, and custom domains)

MADECC GROUP is a full-stack corporate web platform, engineering operations ERP, CMS publishing system, client tracking portal, and hybrid 200 GB media management suite built with **React 19 + TypeScript + Vite (Frontend)**, **Express.js + Node.js (Backend)**, **Neon PostgreSQL + Drizzle ORM (Database)**, and **Firebase Auth + HMAC Session Cookies**.

---

## Core Platform Capabilities

- **Public Corporate Website & Engineering Portals:** Services & divisions, construction & infrastructure portfolio, insights & technical blog, BOQ budget estimator (FCFA / XAF), 2026 Cameroon Cost Guide, formal quotation & consultation booking desks, procurement tenders, vendor onboarding, legal governance policies, SEO feeds (`/sitemap.xml`, `/robots.txt`, `/ads.txt`, `/llms.txt`, `/ai-catalog.json`), and PWA support.
- **Enterprise Admin & Operations Command Center:** Role-gated administration supporting CMS page builder, news/blog/service/project publishing, ERP client/project/invoice management, BOQ & quantity surveying, site daily logs, payment certificates, inventory, HR/staff key governance, CRM & broadcast dispatches, digital bookstore marketplace, and security audit telemetry.
- **Client Construction & Digital Portal:** Dedicated client login (`scrypt` hashed credentials + signed `HttpOnly` session cookies), project milestone tracking, photo galleries, invoice downloads, and quotation requests.
- **200 GB Hybrid Media Library:** Tiered upload & delivery architecture combining Cloudinary, Supabase Storage (TUS), and MADECC-owned persistent storage (`storage-server/madecc-storage-server.ts`) under a server-enforced 200 GB library quota.
- **Multi-Platform Hosting Support:** Configured out of the box for Netlify (`netlify.toml`, `netlify/functions/api.ts`), Vercel (`vercel.json`, `api/index.ts`), cPanel/VPS Node.js (`server.ts` / `dist/server.cjs`), and static shared hosts paired with an external Node.js API bridge.

---

## Technology Stack

| Layer | Technology |
| :--- | :--- |
| Frontend | React 19, TypeScript, Vite 6, Tailwind CSS 4, Lucide Icons, TipTap Editor |
| Backend | Node.js >= 22, Express 4, Multer, Nodemailer, Cookie-Parser, Serverless-HTTP |
| Database | PostgreSQL (Neon / Supabase / Standard PG) via Drizzle ORM (`drizzle-kit`) |
| Authentication | Firebase Authentication (Google & Email/Password), Server `auth_sessions`, Signed Client Portal Cookies, `ADMIN_ACCESS_KEY` |
| AI Features | Google Gemini via `@google/genai` (server-side proxy routes under `/api/*`) |
| Media & Docs | Cloudinary, Supabase Storage (`@supabase/supabase-js`), `storage-server/`, Sharp, jsPDF, DOCX, XLSX |

---

## Quick Start (Local Development in Visual Studio Code)

```bash
# 1. Install dependencies
npm install

# 2. Copy environment template and configure secrets
cp .env.example .env

# 3. Synchronize PostgreSQL tables with Drizzle schema
npm run db:push

# 4. Seed baseline records (non-destructive)
npm run db:seed

# 5. Start full-stack Express + Vite server on port 3000
npm run dev
```

Visit `http://localhost:3000` in your browser.

---

## Documentation Index

| Document | Purpose |
| :--- | :--- |
| [`INSTALLATION.md`](./INSTALLATION.md) | Complete local setup prerequisites, PostgreSQL initialization, and first-run checklist |
| [`DEVELOPMENT.md`](./DEVELOPMENT.md) | Repository layout, VS Code workflow, npm scripts, coding conventions, and testing |
| [`DATABASE.md`](./DATABASE.md) | PostgreSQL + Drizzle ORM schema domains, migrations, safe seeding, and backup discipline |
| [`ENVIRONMENT.md`](./ENVIRONMENT.md) | Full reference for server secrets, client `VITE_*` variables, SMTP, Storage, and Firebase settings |
| [`MEDIA-MANAGEMENT.md`](./MEDIA-MANAGEMENT.md) | 200 GB MADECC storage architecture, supported file types, URL resolution, and health checks |
| [`MEDIA-LOCATOR-GUIDE.md`](./MEDIA-LOCATOR-GUIDE.md) | Page-by-page VS Code guide showing where all images, videos, logos, and files are loaded across the app |
| [`DEPLOYMENT.md`](./DEPLOYMENT.md) | Step-by-step **VS Code PowerShell GitHub push/update guide**, plus Netlify, Vercel, cPanel, and InfinityFree hosting |
| [`SECURITY.md`](./SECURITY.md) | Authentication boundaries, CSRF, XSS/HTML sanitization, SSRF guards, password hashing, and production hardening |
| [`TROUBLESHOOTING.md`](./TROUBLESHOOTING.md) | Diagnostics and fixes for port 3000, DB connections, OAuth domains, uploads, and deployment errors |
| [`docs/DEPLOYMENT_MATRIX.md`](./docs/DEPLOYMENT_MATRIX.md) | Platform compatibility matrix and media parity rules |

---

## Key NPM Scripts

| Command | Action |
| :--- | :--- |
| `npm run dev` | Runs `tsx server.ts` (Express backend + Vite middleware on port `3000`) |
| `npm run build` | Builds frontend (`dist/`) and bundles production Express server (`dist/server.cjs`) |
| `npm start` | Starts the compiled production server (`node dist/server.cjs`) |
| `npm run lint` | Runs `tsc --noEmit` across client and server TypeScript |
| `npm run db:push` | Pushes Drizzle schema definitions (`src/db/schema.ts`) to `DATABASE_URL` |
| `npm run db:seed` | Seeds baseline CMS/corporate records via `src/db/runSeed.ts` |
