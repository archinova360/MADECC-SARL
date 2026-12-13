# Deployment & VS Code GitHub Workflow Guide — MADECC GROUP

This guide provides step-by-step instructions for pushing and updating code from **Visual Studio Code** to **GitHub**, followed by deploying the MADECC GROUP platform to **Netlify**, **Vercel**, **cPanel / VPS (Node.js)**, **Custom Domains**, and **Shared PHP / InfinityFree Hosting**.

---

## Part 1: Pushing & Updating GitHub from Visual Studio Code (PowerShell)

Follow these exact steps inside VS Code whenever you want to publish code to GitHub for the first time or push future updates.

### Step A — Verify `.env` and Local Secrets Are Excluded

Never push `.env`, API secrets, private certificates, or local upload dumps to GitHub.

1. Open VS Code in the project root folder.
2. Open the Integrated Terminal (`Ctrl + \``) and ensure the shell dropdown shows **PowerShell**.
3. Confirm `.gitignore` contains `.env` and `node_modules`:
   ```powershell
   Get-Content .gitignore
   ```
4. Check which files Git is tracking:
   ```powershell
   git status
   ```
   If `.env` ever appears in `git status`, stop and remove it from Git staging before committing (`git rm --cached .env`).

### Step B — Run Pre-Push Quality Checks

Always confirm the codebase compiles cleanly before pushing:

```powershell
npm run lint
npm test
npm run build
```

Both commands should complete with exit code `0`.

### Step C — First-Time Repository Push (If Not Already Linked)

If this workspace does not yet have a Git remote configured:

```powershell
git init
git branch -M main
git remote add origin https://github.com/archinova360/MADECC-SARL.git
```

Stage, commit, and push:

```powershell
git add .
git commit -m "Deploy ready: security hardening, multi-host support, and documentation"
git push -u origin main
```

### Step D — Pushing Future Updates from VS Code

Every time you edit files in VS Code later:

```powershell
# 1. Inspect modified files
git status

# 2. Verify build before pushing
npm run lint
npm run build

# 3. Stage all tracked and new files
git add .

# 4. Commit with a clear description
git commit -m "Describe what you updated"

# 5. Pull latest remote changes cleanly (if working across machines)
git pull --rebase origin main

# 6. Push to GitHub (triggers Netlify / Vercel auto-deploy if connected)
git push origin main
```

> **Authentication Prompt on Windows:** When pushing to HTTPS GitHub URLs for the first time, Git Credential Manager will open a browser sign-in prompt or ask for a GitHub Personal Access Token (PAT) with `repo` scope.

---

## Part 2: Netlify Deployment (Primary Full-Stack Serverless)

Netlify hosts both the compiled React SPA (`dist/`) and the Express backend (`netlify/functions/api.ts`) on the same domain via `netlify.toml`.

1. Log in to **Netlify** -> **Add new site** -> **Import an existing project** -> choose your GitHub repository.
2. Confirm build settings (auto-loaded from `netlify.toml`):
   - **Build command:** `npx vite build` (or `npm run build`)
   - **Publish directory:** `dist`
   - **Functions directory:** `netlify/functions`
3. Under **Site Configuration -> Environment Variables**, add required server variables (`DATABASE_URL`, `SESSION_SECRET`, `CSRF_SECRET`, `ADMIN_EMAIL`, `FIREBASE_PROJECT_ID`, Firebase Admin credentials, `GEMINI_API_KEY`, SMTP, Cloudinary/Supabase/MADECC Storage Server). See [`ENVIRONMENT.md`](./ENVIRONMENT.md).
4. Add your Netlify domain and custom domain (`madeccgroup.online`, `www.madeccgroup.online`, `*.netlify.app`) to **Firebase Console -> Authentication -> Settings -> Authorized domains**.
5. Deploy and verify:
   - `GET https://your-site.netlify.app/api/health`
   - `GET https://your-site.netlify.app/api/auth/diagnostics`

---

## Part 3: Vercel Deployment (Full-Stack Serverless)

Vercel support is pre-configured via `vercel.json` and `api/index.ts`.

1. Log in to **Vercel** -> **Add New -> Project** -> import your GitHub repo.
2. Vercel detects `vercel.json`:
   - **Build Command:** `npm run build`
   - **Output Directory:** `dist`
   - Rewrites `/api/(.*)` and `/uploads/(.*)` to `/api` (`api/index.ts`) and all other paths to `/index.html`.
3. Add all server environment variables in **Project Settings -> Environment Variables** (including `PUBLIC_APP_URL` set to your live domain).
4. Add your `*.vercel.app` and custom domain to **Firebase Authorized Domains**.
5. Click **Deploy** and test `/api/health`.

---

## Part 4: cPanel / VPS Node.js Deployment

For traditional Linux VPS or cPanel accounts that support Node.js 22 applications:

1. Upload the repository or clone via SSH (`git clone ...`).
2. Run:
   ```bash
   npm ci
   npm run build
   npm run db:push
   ```
3. Configure `.env` on the server with `NODE_ENV=production`, `PORT=3000` (or the port assigned by cPanel/Passenger), `PUBLIC_APP_URL=https://yourdomain.com`, and `DATABASE_URL`.
4. Start the application with `npm start` (`node dist/server.cjs`) behind Nginx, Apache reverse proxy, or PM2 (`pm2 start dist/server.cjs --name madecc-web`).
5. For persistent local media uploads on a VPS, set `MADECC_MEDIA_STORAGE_DIR` to a persistent disk outside `dist/` and `/tmp/`.

---

## Part 5: Custom Domain & SSL Setup

1. Point your domain DNS records (`A` / `CNAME` / `ALIAS`) to Netlify, Vercel, or your VPS IP according to your DNS provider instructions.
2. Enable automatic TLS/HTTPS (Let's Encrypt) in your hosting panel.
3. Update `PUBLIC_APP_URL` (and `VITE_PUBLIC_SITE_URL` if set) to your HTTPS custom domain.
4. Register the exact custom domain in **Firebase Console -> Authentication -> Authorized domains** and any OAuth callback URIs.

---

## Part 6: InfinityFree & Standard Shared PHP Hosting

**Important Architectural Reality:** Shared PHP hosts such as **InfinityFree** do **not** run persistent Node.js processes or PostgreSQL servers locally, and InfinityFree's anti-bot JavaScript challenge blocks direct unauthenticated server-to-server polling.

To host reliably on InfinityFree or PHP-only cPanel plans:

1. **Host the Node.js Backend Externally:** Deploy the Express API + PostgreSQL connection on **Netlify**, **Vercel**, or a **Node.js VPS** (e.g., `https://api.madeccgroup.online` or your `.netlify.app` / `.vercel.app` backend).
2. **Build Static Frontend Bundle:** Compile `dist/` with `VITE_API_BASE_URL` or use the generated static sync / PHP bridge (`src/server/integrations/bridgeGenerators.ts` -> `madecc-php-bridge.php`) for static page synchronization.
3. **Upload `dist/` Contents to `htdocs/`:** Upload the compiled `dist/` files plus an Apache `.htaccess` rule rewriting non-file frontend routes to `/index.html`.
4. **Add Origin to CORS:** Ensure the InfinityFree/PHP domain is listed in `ALLOWED_ORIGIN` / `PUBLIC_APP_URL` on the backend host so credentialed API requests succeed cleanly.

---

## Part 7: WordPress Theme & Core Business Plugin Deployment

Installable WordPress packages are generated cleanly in `/wordpress/packages/` and can also be downloaded directly from **MADECC Admin -> Platform Integrations -> Virtual Builder Studio**:

1. **Install Theme (`madecc-group-theme.zip`):**
   - In WordPress Admin -> **Appearance -> Themes -> Add New -> Upload Theme**, upload `madecc-group-theme.zip` and click **Activate**.
   - Configure colors, typography, and bilingual (EN/FR) labels under **Appearance -> Customize**, and assign navigation menus under **Appearance -> Menus**.
2. **Install Core Plugin (`madecc-core-business-plugin.zip`):**
   - In WordPress Admin -> **Plugins -> Add New -> Upload Plugin**, upload `madecc-core-business-plugin.zip` (requires PHP 7.4+) and click **Activate**.
   - Open **MADECC Platform -> Connection Settings** in WordPress Admin, enter your MADECC central API base URL (`https://madeccgroup.online`) and shared HMAC-SHA256 secret generated in **MADECC Admin -> Platform Integrations**.
   - Use `[madecc_projects]`, `[madecc_budget_calculator]`, `[madecc_client_portal]`, `[madecc_quote_request]`, `[madecc_contract_verify]`, or `[madecc_builder_page]` shortcodes (or Gutenberg blocks) on WordPress pages.

