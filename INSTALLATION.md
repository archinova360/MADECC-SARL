# Installation Guide — MADECC GROUP Platform

This guide covers everything required to install and run the MADECC GROUP application locally on Windows, macOS, or Linux using **Visual Studio Code**.

---

## 1. Prerequisites

Ensure the following tools are installed before cloning the project:

- **Node.js `>= 22.0.0`** (matches `.nvmrc` = `22` and `package.json` `engines.node`)
- **npm `>= 10`** (bundled with Node.js 22)
- **Git** (`git --version` in terminal)
- **Visual Studio Code** (recommended extensions: *ESLint*, *Tailwind CSS IntelliSense*, *Prettier*)
- **PostgreSQL Database** (Neon serverless PostgreSQL recommended, or local PostgreSQL 15+)

Verify versions in a terminal:

```powershell
node -v
npm -v
git --version
```

---

## 2. Clone & Install Dependencies

1. Open Visual Studio Code.
2. Open the integrated terminal (`Ctrl + \`` or **Terminal -> New Terminal**).
3. Clone the repository and move into the folder:

```powershell
git clone https://github.com/archinova360/MADECC-SARL.git
cd MADECC-SARL
```

4. Install all npm packages cleanly:

```powershell
npm install
```

> **Note:** On Windows PowerShell, if `npm` scripts are blocked by execution policy, run:
> `Set-ExecutionPolicy -Scope CurrentUser -ExecutionPolicy RemoteSigned`

---

## 3. Configure Environment Variables

Create your local `.env` file from the template:

**PowerShell (Windows):**
```powershell
Copy-Item .env.example .env
```

**macOS / Linux / Git Bash:**
```bash
cp .env.example .env
```

Edit `.env` in VS Code and supply at minimum:

1. `DATABASE_URL` (PostgreSQL connection string with `?sslmode=require` for Neon/Supabase).
2. `APP_URL=http://localhost:3000`
3. `PORT=3000`
4. `ADMIN_EMAIL=kreboya603@gmail.com` (or your configured primary administrator email).
5. `SESSION_SECRET` and `CSRF_SECRET` (generate random 32-byte hex values).

See [`ENVIRONMENT.md`](./ENVIRONMENT.md) for every optional integration (Firebase Admin, Gemini AI, SMTP, Cloudinary, Supabase, and the 200 GB MADECC Storage Server).

---

## 4. Push Database Schema & Seed Baseline Data

Run Drizzle ORM push and baseline seeding:

```powershell
npm run db:push
npm run db:seed
```

- `npm run db:push` creates missing tables/columns safely in PostgreSQL.
- `npm run db:seed` populates default services, CMS page structures, and baseline corporate metadata without wiping existing production records.

---

## 5. Start & Verify Locally

Start the integrated Express + Vite development server:

```powershell
npm run dev
```

Verify the running instance:

1. Open **http://localhost:3000** in your browser.
2. Check backend API & database connectivity at **http://localhost:3000/api/health**.
3. Check auth configuration diagnostics at **http://localhost:3000/api/auth/diagnostics**.
4. Verify TypeScript compilation cleanly:
   ```powershell
   npm run lint
   npm run build
   ```
