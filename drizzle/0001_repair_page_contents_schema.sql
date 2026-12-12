-- Backward-compatible additive migration to ensure page_contents & page_content_revisions
-- match src/db/schema.ts in all environments (local, VPS, Vercel, Netlify/Neon).
-- Strictly non-destructive: creates missing tables and adds missing columns only.

CREATE TABLE IF NOT EXISTS "page_contents" (
  "id" serial PRIMARY KEY NOT NULL,
  "slug" text NOT NULL UNIQUE,
  "title" text NOT NULL,
  "page_group" text DEFAULT 'public',
  "status" text DEFAULT 'PUBLISHED' NOT NULL,
  "review_status" text DEFAULT 'NOT_REVIEWED',
  "hero_config" json,
  "sections" json,
  "seo" json,
  "draft_data" json,
  "published_data" json,
  "version" integer DEFAULT 1 NOT NULL,
  "last_saved_by" text DEFAULT 'MADECC Executive Admin',
  "approval_notes" text,
  "approved_by" text,
  "approved_at" timestamp,
  "scheduled_publish_at" timestamp,
  "expires_at" timestamp,
  "archived_at" timestamp,
  "last_publish_error" text,
  "published_at" timestamp DEFAULT now(),
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL
);

ALTER TABLE "page_contents" ADD COLUMN IF NOT EXISTS "page_group" text DEFAULT 'public';
ALTER TABLE "page_contents" ADD COLUMN IF NOT EXISTS "review_status" text DEFAULT 'NOT_REVIEWED';
ALTER TABLE "page_contents" ADD COLUMN IF NOT EXISTS "hero_config" json;
ALTER TABLE "page_contents" ADD COLUMN IF NOT EXISTS "sections" json;
ALTER TABLE "page_contents" ADD COLUMN IF NOT EXISTS "seo" json;
ALTER TABLE "page_contents" ADD COLUMN IF NOT EXISTS "draft_data" json;
ALTER TABLE "page_contents" ADD COLUMN IF NOT EXISTS "published_data" json;
ALTER TABLE "page_contents" ADD COLUMN IF NOT EXISTS "version" integer DEFAULT 1 NOT NULL;
ALTER TABLE "page_contents" ADD COLUMN IF NOT EXISTS "last_saved_by" text DEFAULT 'MADECC Executive Admin';
ALTER TABLE "page_contents" ADD COLUMN IF NOT EXISTS "approval_notes" text;
ALTER TABLE "page_contents" ADD COLUMN IF NOT EXISTS "approved_by" text;
ALTER TABLE "page_contents" ADD COLUMN IF NOT EXISTS "approved_at" timestamp;
ALTER TABLE "page_contents" ADD COLUMN IF NOT EXISTS "scheduled_publish_at" timestamp;
ALTER TABLE "page_contents" ADD COLUMN IF NOT EXISTS "expires_at" timestamp;
ALTER TABLE "page_contents" ADD COLUMN IF NOT EXISTS "archived_at" timestamp;
ALTER TABLE "page_contents" ADD COLUMN IF NOT EXISTS "last_publish_error" text;
ALTER TABLE "page_contents" ADD COLUMN IF NOT EXISTS "published_at" timestamp DEFAULT now();
ALTER TABLE "page_contents" ADD COLUMN IF NOT EXISTS "created_at" timestamp DEFAULT now() NOT NULL;
ALTER TABLE "page_contents" ADD COLUMN IF NOT EXISTS "updated_at" timestamp DEFAULT now() NOT NULL;

UPDATE "page_contents" SET "page_group" = 'public' WHERE "page_group" IS NULL;
UPDATE "page_contents" SET "review_status" = 'NOT_REVIEWED' WHERE "review_status" IS NULL;

CREATE TABLE IF NOT EXISTS "page_content_revisions" (
  "id" serial PRIMARY KEY NOT NULL,
  "page_slug" text NOT NULL,
  "version" integer NOT NULL,
  "title" text NOT NULL,
  "snapshot_data" json NOT NULL,
  "change_summary" text,
  "author" text DEFAULT 'MADECC Admin',
  "status" text DEFAULT 'PUBLISHED',
  "action_type" text DEFAULT 'PUBLISH',
  "published_at" timestamp,
  "is_published" boolean DEFAULT false,
  "created_at" timestamp DEFAULT now() NOT NULL
);

ALTER TABLE "page_content_revisions" ADD COLUMN IF NOT EXISTS "status" text DEFAULT 'PUBLISHED';
ALTER TABLE "page_content_revisions" ADD COLUMN IF NOT EXISTS "action_type" text DEFAULT 'PUBLISH';
ALTER TABLE "page_content_revisions" ADD COLUMN IF NOT EXISTS "published_at" timestamp;
ALTER TABLE "page_content_revisions" ADD COLUMN IF NOT EXISTS "is_published" boolean DEFAULT false;

CREATE INDEX IF NOT EXISTS "idx_page_contents_status" ON "page_contents" ("status");
CREATE INDEX IF NOT EXISTS "idx_page_contents_group" ON "page_contents" ("page_group");
CREATE INDEX IF NOT EXISTS "idx_page_content_revisions_slug" ON "page_content_revisions" ("page_slug");

-- Documented safe rollback (run ONLY if intentionally reverting additive columns; never auto-executed):
-- ALTER TABLE "page_contents" DROP COLUMN IF EXISTS "last_publish_error";
-- ALTER TABLE "page_contents" DROP COLUMN IF EXISTS "approved_at";
-- ALTER TABLE "page_contents" DROP COLUMN IF EXISTS "approved_by";
-- ALTER TABLE "page_contents" DROP COLUMN IF EXISTS "approval_notes";
-- ALTER TABLE "page_contents" DROP COLUMN IF EXISTS "archived_at";
-- ALTER TABLE "page_contents" DROP COLUMN IF EXISTS "expires_at";
-- ALTER TABLE "page_contents" DROP COLUMN IF EXISTS "scheduled_publish_at";
-- ALTER TABLE "page_contents" DROP COLUMN IF EXISTS "review_status";
-- ALTER TABLE "page_contents" DROP COLUMN IF EXISTS "page_group";
