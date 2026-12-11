# Database Guide — MADECC GROUP (PostgreSQL & Drizzle ORM)

MADECC GROUP uses **PostgreSQL** (hosted on Neon in production, compatible with any PostgreSQL 15+ instance) managed through **Drizzle ORM** (`src/db/schema.ts` and `drizzle.config.ts`).

---

## 1. Connection Architecture

- **`src/db/index.ts`:** Initializes the `pg` connection pool using `DATABASE_URL` and exports the typed Drizzle instance (`db`) and safe health helpers.
- **`drizzle.config.ts`:** Reads `DIRECT_DATABASE_URL` or `DATABASE_URL` for `drizzle-kit` schema synchronization.
- **Serverless Resilience:** Both Netlify (`netlify/functions/api.ts`) and Vercel (`api/index.ts`) reuse a cached Express app instance across warm invocations so database connection pooling remains stable.

---

## 2. Schema Domains (`src/db/schema.ts`)

The schema organizes enterprise data into cohesive domains:

- **Core Users & Public Website:** `users`, `categories`, `projects`, `project_progress`, `blog_posts`, `reviews`, `appointments`, `contact_messages`, `newsletter_subscribers`, `data_deletion_requests`, `services`, `gallery_items`, `hero_banners`, `company_documents`, `team_members`.
- **Authentication & Staff Governance:** `auth_sessions`, `authorized_login_emails`, `staff_access_keys`, `employee_profiles`, `staff_audit_logs`, `staff_roles`, `staff_notifications`, `staff_login_history`, `reviewer_credentials`.
- **CMS Publishing & Governance:** `site_settings`, `page_contents`, `page_content_revisions`, `site_routes_config`, `legal_documents`, `legal_document_revisions`, `content_reviews`, `publication_history`, `maintenance_schedules`, `visitor_announcements`.
- **200 GB Media Library:** `media_library`, `upload_sessions`, `media_storage_config`, `media_upload_events`, `media_storage_alerts`, `media_access_logs`, `media_backup_runs`.
- **Engineering, BOQ & ERP Operations:** `boqs`, `boq_units`, `boq_sections`, `boq_items`, `boq_revisions`, `boq_audit_logs`, `structural_projects`, `labour_calculations`, `drawing_takeoffs`, `construction_projects`, `construction_drawings`, `quantities_takeoff`, `construction_programmes`, `procurement_orders`, `reinforcement_schedules`, `cashflow_forecasts`, `boq_change_orders`, `inventory_items`, `payment_certificates`, `subcontract_packages`, `site_daily_logs`, `project_budget_estimates`, `quote_requests`.
- **Commercial, Marketplace & API Platform:** `sales_products`, `sales_orders`, `sales_order_items`, `sales_payments`, `sales_download_logs`, `api_products`, `api_plans`, `api_customers`, `api_access_requests`, `api_payment_transactions`, `api_entitlements`, `api_keys`, `api_requests_log`, `tenants`, `subscriptions`.
- **Corporate & Security Telemetry:** `business_profiles`, `business_legal_entities`, `registration_documents`, `business_divisions`, `division_services`, `investors`, `corporate_enquiries`, `security_events`, `security_visitor_logs`, `security_ip_intelligence`, `security_blocked_ips`, `security_alerts`, `security_incidents`, `security_audit_trail`.

*(Runtime auto-bootstrappers in routes such as `erpPlatformRoutes.ts` also ensure additive ERP tables like `erp_clients`, `erp_projects`, `erp_invoices`, and `erp_milestones` exist cleanly.)*

---

## 3. Schema Changes & Migrations

1. Edit `src/db/schema.ts` with additive column/table changes.
2. Verify TypeScript compatibility:
   ```powershell
   npm run lint
   ```
3. Push schema updates to your configured database:
   ```powershell
   npm run db:push
   ```
4. Never delete, drop, or truncate existing production tables unless executing an explicitly planned backup-verified migration.

---

## 4. Seeding Baseline Content Safely

```powershell
npm run db:seed
```

`src/db/seed.ts` uses safe existence checks / conflict handling so running it populates missing defaults without destroying real client records, published pages, or uploaded media.

---

## 5. Backup Recommendations

- Enable point-in-time recovery / branch snapshots in your Neon PostgreSQL dashboard before major schema updates.
- For manual SQL dumps:
  ```bash
  pg_dump "$DATABASE_URL" --no-owner --no-acl -F c -f madecc_backup_$(date +%Y%m%d).dump
  ```
