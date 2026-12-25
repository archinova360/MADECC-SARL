# MADECC GROUP — Media Locator & VS Code Update Guide

This guide explains **where every image, video, logo, blueprint, and downloadable file lives**, **how each page loads its media**, and **how to replace or update media cleanly from Visual Studio Code**.

---

## 1. How Media Loading Works (Important!)

Most pages in MADECC GROUP use a **Database-First + Local Assets + Fallback** priority order:

1. **Live PostgreSQL Database (Synced Automatically from `public/` + Editable in Admin)**  
   Pages fetch active records from `/api/*` endpoints (`hero_banners`, `projects`, `blog_posts`, `services`, `sales_products`, `team_members`, `gallery_items`, `page_contents`, `site_settings`, `business_divisions`, `sustainability_*`).  
   > **Automatic Dual Sync:** Whenever you add matching media files inside `public/images/`, `public/videos/`, or `public/assets/`, MADECC's sync service (`src/server/rootMediaSyncService.ts` + `src/db/rootMediaConfig.ts`) automatically registers them in `media_library` and updates matching PostgreSQL rows on app startup (`npm run dev`), via CLI (`npm run sync:media`), or when you click **Sync Root Media to PostgreSQL** in Admin Dashboard.
2. **Local Project Folders (Static Files Served from Root)**  
   - **`public/`** → Served directly at `/` (e.g. `public/images/hero-1.jpg` loads at `/images/hero-1.jpg`, `public/videos/hero-1.mp4` loads at `/videos/hero-1.mp4`, `public/logo.webp` loads at `/logo.webp`).
   - **`uploads/`** → Served at `/uploads/*` by Express (`src/server/app.ts`) and scanned by the Media Library.
   - **`src/assets/images/`** → Bundled by Vite via ES `import` statements inside React components (e.g. engineering blueprint cards).
3. **Seed & Component Fallbacks (Used Before DB Loads or When No Local File Exists Yet)**  
   Initial placeholder URLs (e.g. `images.unsplash.com`, sample `.mp4` videos) live in `src/db/seed.ts`, `src/db/ensure*.ts`, `src/services/tenantContentService.ts`, and component fallback arrays.

All frontend media passes through `src/lib/mediaUrlResolver.ts`:
- `resolveMediaUrl(url)` — converts local paths (`/images/...`, `/videos/...`, `/uploads/...`, `/logo.webp`), Cloudinary, and Supabase URLs into production-safe URLs.
- `getOptimizedImageUrl(url, width, quality)` — optimizes Cloudinary/Unsplash URLs and leaves local `/images/...`, `/videos/...`, `/assets/...`, `/uploads/...` paths untouched.
- `resolveVideoUrl(url)` — resolves direct `.mp4` / `.webm` / `.mov` files and YouTube/Vimeo links.

---

## 2. Root Directories for Your Own Media Files in VS Code

Place your new images, videos, and PDFs in these folders so they resolve everywhere (local dev, Netlify, Vercel, cPanel/VPS) and sync automatically to PostgreSQL:

| Folder in VS Code | Public URL Path | Best Used For | Scanned & Synced? |
| :--- | :--- | :--- | :--- |
| `public/images/` | `/images/your-file.jpg` | Hero posters, project photos, blog covers, service cards, team portraits, store covers | Yes (`public/images`) |
| `public/videos/` | `/videos/your-clip.mp4` | Hero background videos, project progress videos, blog videos | Yes (`public/videos`) |
| `public/assets/` | `/assets/your-file.pdf` | Preview PDFs, downloadable manuals, engineering brochures, media assets | Yes (`public/assets`) |
| `public/screenshots/` | `/screenshots/shot.png` | PWA & app store screenshots | Yes (`public/screenshots`) |
| `public/` (root files only) | `/filename.ext` | Favicons, logos (`/logo.webp`, `/logo.png`, `/madecc_logo.jpg`, `/favicon.ico`) | Yes (`public`) |
| `uploads/` | `/uploads/filename.ext` | Files uploaded through Admin Dashboard / local server disk | Yes (`uploads`) |
| `src/assets/images/` | Imported in TSX (`import img from '../assets/images/...'`) | Static UI illustrations bundled into `dist/` by Vite (logos & blueprints) | No (bundled via Vite) |

> **Zero-Code Naming Conventions (`src/db/rootMediaConfig.ts`):** Drop files using these standard names (`.webp`, `.jpg`, `.png`, `.mp4`, `.webm`, `.pdf` are auto-detected) and PostgreSQL updates automatically:
> - Brand Logo & OG Cover: `public/logo.webp` or `public/images/site-logo.png`, `public/images/og-cover.jpg`
> - Hero Banners & Home Hero Video: `public/images/hero-1.jpg` .. `hero-3.jpg`, `public/videos/hero-1.mp4` .. `hero-3.mp4`
> - Projects: `public/images/projects/project-1.jpg` (or `<project-slug>.jpg`), `public/videos/projects/project-1.mp4`
> - Blog Posts: `public/images/blog/blog-1.jpg` (or `<post-slug>.jpg`), `public/videos/blog/blog-1.mp4`
> - Services: `public/images/services/general-contracting.jpg` or `service-1.jpg` .. `service-14.jpg`
> - KRR Bookstore Products: `public/images/store/krr-txt-2026-001.jpg` (or `product-1.jpg`), `public/assets/sample-civil-engineering-preview.pdf`
> - Team & Divisions & ESG: `public/images/team/team-1.jpg`, `public/images/divisions/div-01.jpg` .. `div-10.jpg`, `public/images/sustainability/hero.jpg`

---

## 3. Page-by-Page Media Map (Exact Files & Lines in VS Code)

### A. Brand Logos, Favicons & App Icons (Navbar, Footer, SEO, PWA)
| Where Used | Frontend File | How It Loads | Default / Fallback Files |
| :--- | :--- | :--- | :--- |
| Top Navigation Logo | `src/components/Navbar.tsx` (lines 202–245) | `settings.logoUrl` from `/api/cms/settings` → falls back to `/logo.webp` | `public/logo.webp`, `public/logo.png`, `public/madecc_logo.jpg` |
| Footer Logo | `src/components/Footer.tsx` (line 118) | `settings.logoUrl` → falls back to `/logo.webp` | `public/logo.webp` |
| Site Settings DB Default | `src/db/ensureSiteSettings.ts` (lines 77, 296), `src/lib/SiteSettingsContext.tsx` (line 48) | Stored in `site_settings` table | `/uploads/madecc-logo.png` / `/logo.webp` |
| HTML Head, OpenGraph & Favicons | `index.html` (lines 115, 122), `src/components/SEOHandler.tsx` (lines 259–334) | Meta tags & JSON-LD schema | `public/logo.webp`, `public/favicon.ico`, `public/pwa-192x192.png`, `public/pwa-512x512.png`, `public/apple-touch-icon.png` |
| Static Assets Folder Copies | `src/assets/images/` | `app_logo_*.jpg`, `app_favicon_*.jpg`, `madecc_logo_*.jpg`, `madecc_premium_logo_*.jpg` | Bundled assets |

---

### B. Home Page & Hero Video / Banner Carousel
| Layer | Exact File Location | What It Controls |
| :--- | :--- | :--- |
| **Video/Slide Player UI** | `src/components/HeroVideoPlayer.tsx` (lines 37–130) | Renders active DB hero banners (`videoUrl` + `imageUrl` poster), CMS `home` hero config, and falls back to `DEFAULT_HERO_VIDEOS` (lines 37–78, currently sample `.mp4` + Unsplash posters). |
| **Home Page Data Loader** | `src/components/Home.tsx` (lines 63–126, 173–210, 910–920) | Fetches `GET /api/banners`, `GET /api/services`, `GET /api/projects`, and `useCmsPage('home')`. Pre-DB defaults come from `tenantBanners` (line 63) and `TenantContentService.getProfile()` (`src/services/tenantContentService.ts`). |
| **Database Seed (Hero Banners)** | `src/db/seed.ts` (lines 1324–1341) | Seeds `hero_banners` table (`imageUrl`, `videoUrl`, `displayOrder`, `active`). |
| **Admin Editor** | Admin Dashboard → **Hero Banners** (`/api/banners`) or **CMS Page Builder → Home** (`/api/cms/pages/home`). | Updates live `hero_banners` or `page_contents` tables. |

---

### C. Projects Portfolio, Milestones & Photo/Video Gallery
| Layer | Exact File Location | What It Controls |
| :--- | :--- | :--- |
| **Projects Page & Gallery UI** | `src/components/Projects.tsx` (lines 70–115, 200–280, 495–630) | Fetches `GET /api/projects`, `GET /api/categories`, `GET /api/gallery`. Supports project `image`, `galleryImages` array, `videoUrl`, and gallery item `imageUrl` / `videoUrl`. |
| **Home Featured Projects** | `src/components/Home.tsx` (lines 179, 914–916) | Displays first 3 published rows from `/api/projects` (`project.image`). |
| **Database Seed (Projects & Gallery)** | `src/db/seed.ts` (lines 1241–1287 for `projects`, lines 1406–1412 for `gallery_items`) | Initial `image` and `imageUrl` values inserted on seed. |
| **Client Portal Project Photos** | `src/components/ClientPortal.tsx` (line 1040) & `src/db/ensureErpTables.ts` (lines 321–325, 407–409) | Site daily logs / milestone progress photos (`erp_site_logs` / `erp_projects`). |
| **Admin Editor** | Admin Dashboard → **Projects** (`/api/projects`) & **Gallery** (`/api/gallery`). | Create/edit project cover images, gallery photos, and `videoUrl`. |

---

### D. Blog / Insights & Publications
| Layer | Exact File Location | What It Controls |
| :--- | :--- | :--- |
| **Blog Page UI & Hardcoded Fallback Posts** | `src/components/Blog.tsx` (lines 25–145, 168, 314, 399) | Fetches `GET /api/blogs`. If `/api/blogs` is empty/offline, falls back to the built-in blog array at lines 25–145 (`image` URLs on lines 35, 62, 87, 109, 130). Supports `post.image` and `post.videoUrl`. |
| **Database Seed (Blog Posts)** | `src/db/seed.ts` (lines 1354–1375) | Initial `blog_posts` rows (`image`, `videoUrl`). |
| **Admin Editor** | Admin Dashboard → **Blog / News** (`/api/blogs`). | Upload or select cover image and optional video URL per article. |

---

### E. Services, Website Development Services & Multi-Tenant Showcase
| Layer | Exact File Location | What It Controls |
| :--- | :--- | :--- |
| **Engineering Services Page** | `src/components/Services.tsx` (lines 86–480) | Fetches `GET /api/services` and `useCmsPage('services')`. Built-in service definitions live in `SERVICES_DATA` (line 86+). |
| **Website Development Services** | `src/components/WebsiteDevelopmentServices.tsx` (line 76) & `src/db/ensureWebServices.ts` (lines 51–255, 395–415) | Digital service packages (`coverImage` seeded automatically by `ensureWebServices.ts` into `services` table). |
| **Tenant-Specific Services & Projects** | `src/services/tenantContentService.ts` (lines 121–860) | Banner, avatar, service, project, and OG images for each tenant/branch profile. |
| **Database Seed (Core Services)** | `src/db/seed.ts` (lines 1209–1238) & `src/components/AdminServices.tsx` (line 222) | Initial service rows and Admin Services default `coverImage`. |

---

### F. Store / KRR Bookstore (Digital Books, Templates & PDFs)
| Layer | Exact File Location | What It Controls |
| :--- | :--- | :--- |
| **Storefront UI** | `src/components/KrrSalesStore.tsx` (lines 187–265, 708, 864, 1107) | Fetches `GET /api/sales/products` and displays `product.coverImage`, `previewPdfUrl`, and `galleryImages`. |
| **Admin Store Manager** | `src/components/AdminSalesHub.tsx` | Manage `coverImage`, `previewPdfUrl`, and protected `digitalFileUrl` (chunked publication uploads via `/api/admin/sales/*`). |
| **Database Seed (Store Products)** | `src/db/ensureSalesTables.ts` (lines 219–365) & `src/db/seed.ts` (lines 2303–2475) | Seeds `sales_products` with `cover_image`, `preview_pdf_url`, and `digital_file_url`. |

---

### G. About Us, Leadership Team & Company Documents
| Layer | Exact File Location | What It Controls |
| :--- | :--- | :--- |
| **About Page UI** | `src/components/About.tsx` (lines 37–75, 449) | Fetches `GET /api/team`, `GET /api/documents`, and `useCmsPage('about')`. Uses `DEFAULT_FALLBACK` (line 53) if a team portrait fails to load. |
| **Database Seed (Team Portraits)** | `src/db/seed.ts` (lines 1418–1447) | Initial `team_members` (`image` portrait URLs). |
| **Admin Editor** | Admin Dashboard → **Team** (`/api/team`) & **Documents** (`/api/documents`). | Update member portraits and downloadable company PDFs. |

---

### H. Sustainability & ESG Page
| Layer | Exact File Location | What It Controls |
| :--- | :--- | :--- |
| **Sustainability UI & Fallbacks** | `src/components/Sustainability.tsx` (lines 140–225) | Fetches `/api/sustainability/*` and `useCmsPage('sustainability')`. Built-in fallback initiative/project images at lines 147, 156, 165, 178, 189. |
| **DB Schema** | `src/db/ensureSustainabilityTables.ts` | Stores `hero_image` (`sustainability_content`), `image` (`sustainability_initiatives`), and `image` (`social_impact_projects`). |
| **Admin Editor** | `src/components/AdminSustainability.tsx` (Admin Dashboard → **Sustainability & ESG**). | Manage ESG hero image, initiatives, and community project photos. |

---

### I. Corporate Divisions, Real Estate & Investor Hubs
| Layer | Exact File Location | What It Controls |
| :--- | :--- | :--- |
| **Public Corporate & Divisions UI** | `src/components/CorporatePublicOverview.tsx` (lines 517, 715, 837) | Renders `div.imageUrl` and real estate renders/photographs from `/api/public/corporate-profile` & `/api/public/divisions`. |
| **Seeded Division Images** | `src/db/corporateDivisionsSeedData.ts` (lines 45–410) & `src/db/ensureCorporatePlatformTables.ts` | Seeds `business_divisions` (`image_url`) and `division_services` (`image_url`). |
| **Admin Editors** | `src/components/BusinessDivisionsHub.tsx` & `src/components/RealEstateProjectsHub.tsx` | Upload/manage division media, architectural drawings, renders, and verified completion photos. |

---

### J. Interactive Blueprints, Calculators & All CMS-Managed Pages
| Feature / Page | Exact File Location | What It Controls |
| :--- | :--- | :--- |
| **Interactive Blueprints Widget** | `src/components/InteractiveBlueprintPreview.tsx` (lines 14–16, 153) | Directly imports local Vite images from `src/assets/images/blueprint_*.jpg`. Replace those 3 `.jpg` files in `src/assets/images/` (or update the imports) to change blueprint graphics. |
| **Structural Calculator Sample** | `src/components/StructuralCalculator.tsx` (line 111) | Sample plan image URL. |
| **Portfolio Addons Showcase** | `src/components/PortfolioAddons.tsx` (lines 86, 112) | Two showcase images. |
| **CMS Page Builder & Custom Sections** | `src/components/CmsPageBuilder.tsx`, `src/components/cms/CmsCustomSections.tsx`, `src/lib/useCmsPage.ts` | Every page using `useCmsPage('<slug>')` (`home`, `about`, `services`, `projects`, `blog`, `sustainability`, `website-development`, `budget-calculator`, `construction-cost-guide`, `tenders`, `request-a-quote`, `schedule-consultation`, `contact`, `faq`) can also receive custom hero media (`heroConfig.imageUrl`, `heroConfig.videoUrl`, `heroConfig.posterUrl`) and custom image/video sections (`sec.mediaUrl`) saved in PostgreSQL `page_contents`. |
| **Social Media Studio** | `src/components/SocialMediaStudio.tsx` (lines 452, 469, 2450–2452) | Preset post template images. |
| **SaaS Marketing View** | `src/components/PublicSaaSMarketing.tsx` (lines 838, 901, 1538) | Marketing showcase images. |

---

## 4. Recommended Workflow to Update Media in VS Code Before Pushing to GitHub

> **Critical `.gitignore` Rule:** The `uploads/` directory is listed in `.gitignore` and **is NOT pushed to GitHub**. Always place any media you want committed to GitHub and deployed automatically inside **`public/images/`**, **`public/assets/`**, **`public/screenshots/`**, or **`src/assets/images/`** (NOT `uploads/`).

Follow these steps whenever you replace placeholder images/videos with your own real MADECC GROUP files in VS Code:

1. **Add your files to Git-tracked folders under `public/` (or `src/assets/images/`)**  
   - Photos & banners: `public/images/` (e.g., `public/images/hero-1.jpg`, `public/images/projects/project-1.jpg`)  
   - Videos: `public/videos/` (e.g., `public/videos/hero-1.mp4`)  
   - Downloadable PDFs & media assets: `public/assets/` (e.g., `public/assets/sample-civil-engineering-preview.pdf`)  
   - Site logo / icons: `public/logo.webp`, `public/images/site-logo.png`, `public/favicon.ico`  
   - Blueprints: replace the 3 `.jpg` files in `src/assets/images/` (`blueprint_structural_frame_1796687160370.jpg`, `blueprint_geotechnical_soil_1796687162021.jpg`, `blueprint_mep_electrical_1796687161733.jpg`)
2. **Reference `public/` files with root-relative `/` URLs**  
   - Example: `/images/hero-1.jpg`, `/videos/hero-1.mp4`, or `/assets/sample-civil-engineering-preview.pdf`.  
   - Do **not** include `public/` in the URL path (`public/images/a.jpg` → `/images/a.jpg`).
3. **Sync your `public/` files into PostgreSQL (Local & Live Site)**  
   - **Automatic:** App startup (`initializeAppSchemas()`), `npm run db:seed`, and **Sync Root Media** all use `src/db/rootMediaConfig.ts` + `src/server/rootMediaSyncService.ts`—only files that exist on disk inside `public/` are synced into PostgreSQL.  
   - **Preview changes locally from VS Code Terminal:**  
     ```powershell
     npm run sync:media -- --dry-run   # Preview exactly which DB rows will update
     npm run sync:media                # Apply updates directly to your connected PostgreSQL DB
     ```
   - **Live Site UI:** After deploying to GitHub / Netlify, open **Admin Dashboard → Media Library → Project Folders** and click **Sync Root Media to PostgreSQL** (or wait for the cold-start startup sync) to update existing live rows and register assets in `media_library`.
   - You can also customize slot filename mappings anytime in `src/db/rootMediaConfig.ts`.
4. **Verify & Push to GitHub (VS Code Terminal)**  
   ```powershell
   git status          # Confirm your new files under public/ appear and .env is excluded
   npm run lint        # Type-check TypeScript
   npm run build       # Verify Vite + Express production bundle
   git add .
   git commit -m "Update website media assets and sync DB paths"
   git push origin main
   ```
