# Troubleshooting Guide — MADECC GROUP Platform

Use this reference to diagnose and resolve common local, database, authentication, media, and deployment issues.

---

## 1. Local Development & Port 3000 Issues

- **Error: `EADDRINUSE: address already in use :::3000`**  
  Another Node or preview process is holding port 3000. Stop the conflicting process:
  - PowerShell: `Get-NetTCPConnection -LocalPort 3000 | Select-Object OwningProcess` then `Stop-Process -Id <PID> -Force`
  - macOS/Linux: `lsof -i :3000` then `kill -9 <PID>`

- **TypeScript or Build Failures (`npm run lint` / `npm run build`)**  
  Reinstall dependencies (`npm ci` or `npm install`), verify Node `>= 22` (`node -v`), and confirm no stale edits exist in `tsconfig.json`.

---

## 2. Database Connection Failures

- **`/api/health` shows `databaseConnected: false`**  
  1. Confirm `.env` exists in the project root and contains a valid `DATABASE_URL`.
  2. For Neon or Supabase PostgreSQL, verify `?sslmode=require` is included in `DATABASE_URL`.
  3. Confirm database tables exist by running `npm run db:push`.

---

## 3. Authentication & Login Errors

- **Google Popup Blocked / `auth/unauthorized-domain`**  
  Add your active domain (`localhost`, `*.netlify.app`, `*.vercel.app`, `madeccgroup.online`) under **Firebase Console -> Authentication -> Settings -> Authorized domains**. Use the built-in **Try Redirect Sign-In** option inside iframes or mobile browsers.

- **CSRF Token Rejected (`403 Invalid CSRF token`)**  
  Ensure cookies are enabled, your frontend is hitting the backend over an origin permitted by `src/server/corsOrigins.ts`, and `credentials: 'include'` + `X-CSRF-Token` headers are sent.

- **Client Portal Login Fails on Old Account**  
  Verify the client email exists in `erp_clients` and reset password via **Admin -> ERP Management Center** or `/api/client/forgot-password`.

---

## 4. Media Upload & Production Display Issues

- **Uploaded Media Loads Locally But Returns `404` on Netlify/Vercel**  
  Serverless functions have ephemeral disks (`/tmp` does not persist across deployments). Ensure Cloudinary (`CLOUDINARY_*`), Supabase Storage (`SUPABASE_*`), or the 200 GB MADECC Storage Server (`MADECC_STORAGE_SERVER_URL`) is configured in your host environment variables rather than relying on container-local disk storage.

- **Upload Fails With File Type Rejected**  
  Confirm the file extension matches supported types in [`MEDIA-MANAGEMENT.md`](./MEDIA-MANAGEMENT.md) (images, PDF, DOCX, XLSX, ZIP, GPG, MP4, MP3) and does not exceed active Cloudinary/Supabase per-file size caps unless routed through chunked/TUS or `storage-server/`.

---

## 5. GitHub Push Errors in VS Code PowerShell

- **`error: failed to push some refs`**  
  Run `git pull --rebase origin main` first, resolve any conflicts in VS Code, and then run `git push origin main`.
- **Permission Denied / Authentication Error**  
  Re-authenticate Git Credential Manager with a GitHub account or Personal Access Token that has write access to `archinova360/MADECC-SARL`.
