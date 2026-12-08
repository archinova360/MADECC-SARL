CREATE TABLE "api_access_requests" (
	"id" serial PRIMARY KEY NOT NULL,
	"requestId" text NOT NULL,
	"customer_id" integer,
	"customer_email" text NOT NULL,
	"customer_name" text NOT NULL,
	"company_name" text NOT NULL,
	"plan_code" text NOT NULL,
	"product_slug" text,
	"amount" integer DEFAULT 0 NOT NULL,
	"currency" text DEFAULT 'XAF' NOT NULL,
	"payment_method" text NOT NULL,
	"transaction_reference" text,
	"payer_phone" text,
	"payer_name" text,
	"payment_receipt_url" text,
	"status" text DEFAULT 'PENDING' NOT NULL,
	"admin_notes" text,
	"reviewed_by" text,
	"reviewed_at" timestamp,
	"requested_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "api_access_requests_requestId_unique" UNIQUE("requestId")
);
--> statement-breakpoint
CREATE TABLE "api_customers" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"developer_name" text NOT NULL,
	"company_name" text NOT NULL,
	"contact_email" text NOT NULL,
	"contact_phone" text,
	"website_url" text,
	"use_case_description" text,
	"billing_address" text,
	"country" text DEFAULT 'Cameroon',
	"status" text DEFAULT 'ACTIVE' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "api_customers_contact_email_unique" UNIQUE("contact_email")
);
--> statement-breakpoint
CREATE TABLE "api_entitlements" (
	"id" serial PRIMARY KEY NOT NULL,
	"customer_id" integer,
	"customer_email" text NOT NULL,
	"plan_code" text NOT NULL,
	"permissions" json NOT NULL,
	"rate_limit_per_minute" integer DEFAULT 120 NOT NULL,
	"monthly_quota" integer DEFAULT 50000 NOT NULL,
	"quota_used_this_month" integer DEFAULT 0 NOT NULL,
	"is_unlimited" boolean DEFAULT false NOT NULL,
	"status" text DEFAULT 'ACTIVE' NOT NULL,
	"start_date" timestamp DEFAULT now() NOT NULL,
	"expires_at" timestamp,
	"approved_by" text DEFAULT 'MADECC API Administrator',
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "api_keys" (
	"id" serial PRIMARY KEY NOT NULL,
	"customer_id" integer,
	"customer_email" text NOT NULL,
	"name" text NOT NULL,
	"key_id" text NOT NULL,
	"secret_hash" text NOT NULL,
	"secret_prefix" text NOT NULL,
	"environment" text DEFAULT 'production' NOT NULL,
	"permissions" json NOT NULL,
	"rate_limit_per_minute" integer DEFAULT 120 NOT NULL,
	"monthly_quota" integer DEFAULT 50000 NOT NULL,
	"status" text DEFAULT 'ACTIVE' NOT NULL,
	"last_used_at" timestamp,
	"last_used_ip" text,
	"expires_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "api_keys_key_id_unique" UNIQUE("key_id")
);
--> statement-breakpoint
CREATE TABLE "api_payment_transactions" (
	"id" serial PRIMARY KEY NOT NULL,
	"transaction_id" text NOT NULL,
	"access_request_id" integer,
	"customer_email" text NOT NULL,
	"amount" integer NOT NULL,
	"currency" text DEFAULT 'XAF' NOT NULL,
	"payment_method" text NOT NULL,
	"transaction_ref" text NOT NULL,
	"payer_phone" text,
	"payer_name" text,
	"receipt_url" text,
	"status" text DEFAULT 'PENDING' NOT NULL,
	"verified_by" text,
	"verified_at" timestamp,
	"gateway_payload" json,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "api_payment_transactions_transaction_id_unique" UNIQUE("transaction_id")
);
--> statement-breakpoint
CREATE TABLE "api_plans" (
	"id" serial PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"price" integer DEFAULT 0 NOT NULL,
	"currency" text DEFAULT 'XAF' NOT NULL,
	"billing_cycle" text DEFAULT 'MONTHLY' NOT NULL,
	"rate_limit_per_minute" integer DEFAULT 120 NOT NULL,
	"monthly_quota" integer DEFAULT 50000 NOT NULL,
	"max_api_keys" integer DEFAULT 5 NOT NULL,
	"permissions" json,
	"features" json,
	"is_popular" boolean DEFAULT false NOT NULL,
	"requires_approval" boolean DEFAULT true NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"display_order" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "api_plans_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "api_platform_audit_logs" (
	"id" serial PRIMARY KEY NOT NULL,
	"admin_email" text NOT NULL,
	"action" text NOT NULL,
	"target_type" text NOT NULL,
	"target_id" text,
	"details" text NOT NULL,
	"metadata" json,
	"ip_address" text,
	"timestamp" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "api_products" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"description" text NOT NULL,
	"category" text DEFAULT 'Engineering & BOQ' NOT NULL,
	"version" text DEFAULT 'v1' NOT NULL,
	"endpoints" json,
	"documentation" text,
	"price_monthly" integer DEFAULT 0 NOT NULL,
	"currency" text DEFAULT 'XAF' NOT NULL,
	"billing_model" text DEFAULT 'MONTHLY' NOT NULL,
	"rate_limit_default" integer DEFAULT 60 NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"requires_approval" boolean DEFAULT true NOT NULL,
	"available_plans" json,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "api_products_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "api_requests_log" (
	"id" serial PRIMARY KEY NOT NULL,
	"key_id" text,
	"customer_email" text,
	"endpoint" text NOT NULL,
	"method" text NOT NULL,
	"status_code" integer NOT NULL,
	"latency_ms" integer DEFAULT 0 NOT NULL,
	"ip_hash" text,
	"user_agent" text,
	"request_size" integer DEFAULT 0 NOT NULL,
	"response_size" integer DEFAULT 0 NOT NULL,
	"error_message" text,
	"timestamp" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "auth_sessions" (
	"id" serial PRIMARY KEY NOT NULL,
	"session_token" text NOT NULL,
	"user_id" text NOT NULL,
	"email" text NOT NULL,
	"role" text DEFAULT 'admin' NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"expires_at" timestamp NOT NULL,
	"revoked_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "auth_sessions_session_token_unique" UNIQUE("session_token")
);
--> statement-breakpoint
CREATE TABLE "authorized_login_emails" (
	"id" serial PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"full_name" text NOT NULL,
	"department" text DEFAULT '' NOT NULL,
	"job_title" text DEFAULT '' NOT NULL,
	"role" text DEFAULT 'staff' NOT NULL,
	"admin_role" text DEFAULT 'CONTENT_ADMIN' NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"expires_at" timestamp,
	"assigned_by" text DEFAULT 'kreboya603@gmail.com' NOT NULL,
	"last_login_at" timestamp,
	"revoked_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "authorized_login_emails_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "business_divisions" (
	"id" serial PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"category" text NOT NULL,
	"summary" text NOT NULL,
	"full_description" text,
	"image_url" text,
	"investment_info" text,
	"compliance_disclaimer" text,
	"documents_json" json,
	"operational_status" text DEFAULT 'PROPOSED' NOT NULL,
	"publish_status" text DEFAULT 'PUBLISHED' NOT NULL,
	"country" text DEFAULT 'Republic of Cameroon' NOT NULL,
	"operating_countries" json,
	"currency" text DEFAULT 'XAF' NOT NULL,
	"regulatory_body" text,
	"licence_required" boolean DEFAULT false NOT NULL,
	"licence_status" text DEFAULT 'NOT_APPLIED' NOT NULL,
	"licence_number" text,
	"visibility_public" boolean DEFAULT true NOT NULL,
	"is_featured" boolean DEFAULT true NOT NULL,
	"display_order" integer DEFAULT 0 NOT NULL,
	"metadata" json,
	"version" integer DEFAULT 1 NOT NULL,
	"scheduled_publish_at" timestamp,
	"archived_at" timestamp,
	"created_by" text,
	"updated_by" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "business_divisions_code_unique" UNIQUE("code"),
	CONSTRAINT "business_divisions_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "business_legal_entities" (
	"id" serial PRIMARY KEY NOT NULL,
	"profile_id" integer NOT NULL,
	"entity_name" text NOT NULL,
	"legal_form" text DEFAULT 'INDIVIDUAL_ESTABLISHMENT_PLANNED' NOT NULL,
	"planned_form" text DEFAULT 'SARL',
	"jurisdiction" text DEFAULT 'Cameroon' NOT NULL,
	"registration_number" text,
	"taxpayer_number" text,
	"status" text DEFAULT 'PLANNED' NOT NULL,
	"effective_from" timestamp,
	"effective_to" timestamp,
	"superseded_by_id" integer,
	"transition_notes" text,
	"is_current" boolean DEFAULT true NOT NULL,
	"created_by" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "business_profiles" (
	"id" serial PRIMARY KEY NOT NULL,
	"company_name" text DEFAULT 'MADECC Group' NOT NULL,
	"trade_name" text DEFAULT 'MADECC GROUP' NOT NULL,
	"legal_structure" text DEFAULT 'INDIVIDUAL_ESTABLISHMENT_PLANNED' NOT NULL,
	"planned_legal_structure" text DEFAULT 'SARL',
	"registration_status" text DEFAULT 'UNREGISTERED' NOT NULL,
	"registration_number" text,
	"taxpayer_number" text DEFAULT 'P030217852934P',
	"country" text DEFAULT 'Republic of Cameroon' NOT NULL,
	"city" text DEFAULT 'Yaoundé' NOT NULL,
	"street_address" text DEFAULT 'Mbankolo',
	"founder_name" text DEFAULT 'Kasah Rodrick Reboya' NOT NULL,
	"ownership_percentage" numeric DEFAULT '100' NOT NULL,
	"motto" text DEFAULT 'Building Cameroon''s Future' NOT NULL,
	"corporate_description" text,
	"employee_count" integer DEFAULT 0 NOT NULL,
	"employee_count_note" text DEFAULT 'Founder-led venture; no salaried employees yet',
	"is_reg_number_public" boolean DEFAULT false NOT NULL,
	"is_tax_id_public" boolean DEFAULT true NOT NULL,
	"is_street_address_public" boolean DEFAULT false NOT NULL,
	"is_founder_public" boolean DEFAULT true NOT NULL,
	"is_employee_count_public" boolean DEFAULT true NOT NULL,
	"verification_notes" text,
	"verified_by" text,
	"verified_at" timestamp,
	"publish_status" text DEFAULT 'PUBLISHED' NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"draft_payload" json,
	"published_payload" json,
	"scheduled_publish_at" timestamp,
	"updated_by" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "content_reviews" (
	"id" serial PRIMARY KEY NOT NULL,
	"target_type" text NOT NULL,
	"target_slug" text NOT NULL,
	"review_status" text DEFAULT 'NOT_REVIEWED' NOT NULL,
	"grammar_issues_count" integer DEFAULT 0 NOT NULL,
	"readability_score" integer DEFAULT 0 NOT NULL,
	"repeated_phrases_count" integer DEFAULT 0 NOT NULL,
	"hype_flags_count" integer DEFAULT 0 NOT NULL,
	"fact_check_issues" json,
	"report_json" json,
	"reviewer_notes" text,
	"reviewed_by" text,
	"reviewed_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "corporate_audit_logs" (
	"id" serial PRIMARY KEY NOT NULL,
	"actor_id" integer,
	"actor_email" text,
	"actor_role" text,
	"action" text NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" integer,
	"entity_title" text,
	"before_json" json,
	"after_json" json,
	"ip_address" text,
	"details" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "corporate_content_versions" (
	"id" serial PRIMARY KEY NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" integer NOT NULL,
	"version_number" integer NOT NULL,
	"entity_title" text NOT NULL,
	"change_summary" text,
	"snapshot_json" json NOT NULL,
	"created_by" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "corporate_enquiries" (
	"id" serial PRIMARY KEY NOT NULL,
	"enquiry_reference" text NOT NULL,
	"enquiry_type" text NOT NULL,
	"division_code" text,
	"full_name" text NOT NULL,
	"organization" text,
	"email" text NOT NULL,
	"phone" text,
	"country" text DEFAULT 'Cameroon' NOT NULL,
	"proposed_budget" text,
	"currency" text DEFAULT 'XAF' NOT NULL,
	"message" text NOT NULL,
	"status" text DEFAULT 'NEW' NOT NULL,
	"admin_response" text,
	"responded_by" text,
	"responded_at" timestamp,
	"archived_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "corporate_enquiries_enquiry_reference_unique" UNIQUE("enquiry_reference")
);
--> statement-breakpoint
CREATE TABLE "corporate_shares" (
	"id" serial PRIMARY KEY NOT NULL,
	"share_token_hash" text NOT NULL,
	"token_prefix" text NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" integer NOT NULL,
	"title" text NOT NULL,
	"permissions" text DEFAULT 'VIEW_ONLY' NOT NULL,
	"allow_public" boolean DEFAULT true NOT NULL,
	"include_confidential" boolean DEFAULT false NOT NULL,
	"recipient_email" text,
	"recipient_name" text,
	"expires_at" timestamp,
	"revoked_at" timestamp,
	"revoked_by" text,
	"access_count" integer DEFAULT 0 NOT NULL,
	"last_accessed_at" timestamp,
	"created_by" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "corporate_shares_share_token_hash_unique" UNIQUE("share_token_hash")
);
--> statement-breakpoint
CREATE TABLE "data_deletion_requests" (
	"id" serial PRIMARY KEY NOT NULL,
	"tracking_code" text NOT NULL,
	"email" text NOT NULL,
	"full_name" text NOT NULL,
	"request_type" text DEFAULT 'all' NOT NULL,
	"details" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"compliance_notes" text,
	"processed_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "division_services" (
	"id" serial PRIMARY KEY NOT NULL,
	"division_id" integer NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"category_group" text,
	"short_description" text NOT NULL,
	"full_description" text,
	"image_url" text,
	"investment_info" text,
	"documents_json" json,
	"scope_deliverables" json,
	"pricing_model" text DEFAULT 'Custom quotation / milestone-based',
	"currency" text DEFAULT 'XAF' NOT NULL,
	"regulatory_notes" text,
	"operational_status" text DEFAULT 'PROPOSED' NOT NULL,
	"publish_status" text DEFAULT 'PUBLISHED' NOT NULL,
	"visibility_public" boolean DEFAULT true NOT NULL,
	"display_order" integer DEFAULT 0 NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"archived_at" timestamp,
	"created_by" text,
	"updated_by" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "export_history_logs" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_email" text NOT NULL,
	"module_type" text NOT NULL,
	"record_id" text NOT NULL,
	"document_title" text NOT NULL,
	"version" text DEFAULT '1.0' NOT NULL,
	"format" text NOT NULL,
	"timestamp" timestamp DEFAULT now() NOT NULL,
	"status" text NOT NULL,
	"filename" text NOT NULL,
	"error_message" text,
	"metadata" json
);
--> statement-breakpoint
CREATE TABLE "feature_flags" (
	"id" serial PRIMARY KEY NOT NULL,
	"tenant_id" integer,
	"key" text NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"description" text,
	"rules" json,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "investor_documents" (
	"id" serial PRIMARY KEY NOT NULL,
	"investor_id" integer NOT NULL,
	"title" text NOT NULL,
	"doc_type" text DEFAULT 'PROPOSAL' NOT NULL,
	"file_url" text NOT NULL,
	"storage_provider" text DEFAULT 'cloudinary' NOT NULL,
	"storage_public_id" text,
	"storage_path" text,
	"file_name" text NOT NULL,
	"mime_type" text,
	"file_size_bytes" integer DEFAULT 0,
	"sha256_checksum" text,
	"status" text DEFAULT 'UPLOADED' NOT NULL,
	"is_confidential" boolean DEFAULT true NOT NULL,
	"review_notes" text,
	"reviewed_by" text,
	"reviewed_at" timestamp,
	"uploaded_by" text,
	"archived_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "investor_interactions" (
	"id" serial PRIMARY KEY NOT NULL,
	"investor_id" integer NOT NULL,
	"interaction_type" text DEFAULT 'NOTE' NOT NULL,
	"subject" text NOT NULL,
	"summary" text NOT NULL,
	"participants" text,
	"next_steps" text,
	"interaction_date" timestamp DEFAULT now() NOT NULL,
	"is_confidential" boolean DEFAULT true NOT NULL,
	"created_by" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "investors" (
	"id" serial PRIMARY KEY NOT NULL,
	"investor_name" text NOT NULL,
	"organization" text,
	"investor_type" text DEFAULT 'STRATEGIC_PARTNER' NOT NULL,
	"email" text,
	"phone" text,
	"investor_country" text DEFAULT 'Ghana' NOT NULL,
	"target_country" text DEFAULT 'Cameroon' NOT NULL,
	"registration_jurisdiction" text DEFAULT 'Cameroon' NOT NULL,
	"sector_focus" json,
	"ticket_size_min" numeric,
	"ticket_size_max" numeric,
	"currency" text DEFAULT 'USD' NOT NULL,
	"stage" text DEFAULT 'POTENTIAL_INVESTOR' NOT NULL,
	"summary" text,
	"confidential_notes" text,
	"publish_as_opportunity" boolean DEFAULT false NOT NULL,
	"opportunity_title" text,
	"opportunity_description" text,
	"compliance_status" text DEFAULT 'KYC_PENDING' NOT NULL,
	"ownership_implication_note" text DEFAULT 'No existing shareholding, signed investment agreement, or capital commitment implied.' NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"archived_at" timestamp,
	"created_by" text,
	"updated_by" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "legal_document_revisions" (
	"id" serial PRIMARY KEY NOT NULL,
	"legal_slug" text NOT NULL,
	"version" integer NOT NULL,
	"title" text NOT NULL,
	"snapshot_data" json NOT NULL,
	"change_summary" text,
	"author" text DEFAULT 'MADECC Admin',
	"is_published" boolean DEFAULT false,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "legal_documents" (
	"id" serial PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"doc_type" text NOT NULL,
	"title" text NOT NULL,
	"summary" text,
	"content_html" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'DRAFT' NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"effective_date" text,
	"last_updated_date" text,
	"review_status" text DEFAULT 'REVIEW_REQUIRED' NOT NULL,
	"legal_review_warning" text DEFAULT 'Requires review by qualified legal counsel before treating as final statutory text.',
	"requires_professional_review" boolean DEFAULT true NOT NULL,
	"draft_data" json,
	"published_data" json,
	"scheduled_publish_at" timestamp,
	"published_at" timestamp,
	"archived_at" timestamp,
	"updated_by" text DEFAULT 'MADECC Admin',
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "legal_documents_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "maintenance_schedules" (
	"id" serial PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"message" text NOT NULL,
	"status" text DEFAULT 'CANCELLED' NOT NULL,
	"mode" text DEFAULT 'non_intrusive_banner' NOT NULL,
	"timezone" text DEFAULT 'Africa/Douala' NOT NULL,
	"start_at" timestamp,
	"end_at" timestamp,
	"estimated_completion" text,
	"affected_scope" text DEFAULT 'Background Sync & Cloud Backup Only (All Public Pages & Calculators 100% Active)',
	"allow_admin_bypass" boolean DEFAULT true NOT NULL,
	"require_manual_confirm" boolean DEFAULT false NOT NULL,
	"full_site_advisory" boolean DEFAULT false NOT NULL,
	"subscribers_json" json,
	"last_smtp_dispatch_at" timestamp,
	"last_smtp_status" text,
	"created_by" text DEFAULT 'MADECC Admin',
	"updated_by" text DEFAULT 'MADECC Admin',
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "media_library" (
	"id" serial PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"filename" text NOT NULL,
	"file_url" text NOT NULL,
	"file_type" text DEFAULT 'image' NOT NULL,
	"mime_type" text,
	"file_size" bigint DEFAULT 0,
	"dimensions" text,
	"alt_text" text,
	"caption" text,
	"description" text,
	"credit_source" text,
	"folder" text DEFAULT 'Root',
	"subtitles_url" text,
	"transcript" text,
	"thumbnail_url" text,
	"duration_seconds" integer,
	"is_public" boolean DEFAULT true,
	"category" text DEFAULT 'General' NOT NULL,
	"tags" json,
	"used_in" json,
	"status" text DEFAULT 'ACTIVE' NOT NULL,
	"storage_provider" text DEFAULT 'cloudinary' NOT NULL,
	"public_id" text,
	"upload_status" text DEFAULT 'COMPLETED' NOT NULL,
	"upload_completed_at" timestamp,
	"owner_user_id" integer,
	"file_fingerprint" text,
	"uploaded_by" text DEFAULT 'MADECC Media Admin',
	"archived_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "page_content_revisions" (
	"id" serial PRIMARY KEY NOT NULL,
	"page_slug" text NOT NULL,
	"version" integer NOT NULL,
	"title" text,
	"snapshot_data" json NOT NULL,
	"change_summary" text,
	"author" text DEFAULT 'MADECC CMS Admin',
	"status" text DEFAULT 'PUBLISHED',
	"action_type" text DEFAULT 'PUBLISH',
	"published_at" timestamp,
	"is_published" boolean DEFAULT true,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "page_contents" (
	"id" serial PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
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
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "page_contents_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "pharma_regulatory_compliance" (
	"id" serial PRIMARY KEY NOT NULL,
	"division_id" integer,
	"country" text DEFAULT 'Republic of Cameroon' NOT NULL,
	"regulatory_authority" text NOT NULL,
	"licence_type" text NOT NULL,
	"licence_number" text,
	"licence_document_url" text,
	"licence_document_name" text,
	"storage_provider" text,
	"sha256_checksum" text,
	"issue_date" timestamp,
	"expiry_date" timestamp,
	"verification_status" text DEFAULT 'UNVERIFIED' NOT NULL,
	"responsible_professional" text,
	"professional_qualification" text,
	"approval_status" text DEFAULT 'NOT_APPLIED' NOT NULL,
	"compliance_notes" text,
	"reviewed_by" text,
	"reviewed_at" timestamp,
	"archived_at" timestamp,
	"created_by" text,
	"updated_by" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "plans" (
	"id" serial PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"monthly_price" integer NOT NULL,
	"annual_price" integer NOT NULL,
	"currency" text DEFAULT 'XAF' NOT NULL,
	"max_users" integer DEFAULT 3 NOT NULL,
	"max_projects" integer DEFAULT 5 NOT NULL,
	"max_storage_gb" integer DEFAULT 5 NOT NULL,
	"ai_credits_monthly" integer DEFAULT 100 NOT NULL,
	"features" json,
	"is_popular" boolean DEFAULT false,
	"status" text DEFAULT 'ACTIVE' NOT NULL,
	"publish_status" text DEFAULT 'PUBLISHED' NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"published_at" timestamp,
	"display_order" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "plans_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "platform_audit_logs" (
	"id" serial PRIMARY KEY NOT NULL,
	"tenant_id" integer,
	"user_id" text,
	"user_email" text,
	"action" text NOT NULL,
	"resource_type" text NOT NULL,
	"resource_id" text,
	"ip_address" text,
	"metadata" json,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pro_document_exports" (
	"id" serial PRIMARY KEY NOT NULL,
	"document_id" integer NOT NULL,
	"format" text NOT NULL,
	"file_name" text NOT NULL,
	"file_url" text,
	"storage_provider" text DEFAULT 'supabase' NOT NULL,
	"storage_path" text,
	"file_size_bytes" integer DEFAULT 0 NOT NULL,
	"orientation" text DEFAULT 'portrait' NOT NULL,
	"version_at_export" integer DEFAULT 1 NOT NULL,
	"created_by" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pro_document_settings" (
	"id" serial PRIMARY KEY NOT NULL,
	"default_page_size" text DEFAULT 'A4' NOT NULL,
	"default_orientation" text DEFAULT 'portrait' NOT NULL,
	"default_margin_mm" integer DEFAULT 20 NOT NULL,
	"auto_save_interval_sec" integer DEFAULT 15 NOT NULL,
	"default_header_text" text DEFAULT 'MADECC GROUP | Civil Engineering, Construction & Infrastructure' NOT NULL,
	"default_footer_text" text DEFAULT 'CONFIDENTIAL — MADECC GROUP | Non-Binding Proposal Document' NOT NULL,
	"confidentiality_notice" text DEFAULT 'CONFIDENTIALITY NOTICE: This document contains proprietary commercial, financial, and engineering information prepared exclusively for authorized recipients. Unauthorized reproduction or distribution is strictly prohibited.' NOT NULL,
	"require_approval_before_publish" boolean DEFAULT true NOT NULL,
	"default_confidential_sharing_private" boolean DEFAULT true NOT NULL,
	"brand_primary_color" text DEFAULT '#0F172A' NOT NULL,
	"brand_accent_color" text DEFAULT '#D97706' NOT NULL,
	"updated_by" text,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pro_document_shares" (
	"id" serial PRIMARY KEY NOT NULL,
	"document_id" integer NOT NULL,
	"share_token_hash" text NOT NULL,
	"token_prefix" text NOT NULL,
	"access_type" text DEFAULT 'VIEW_ONLY' NOT NULL,
	"recipient_email" text,
	"recipient_name" text,
	"expires_at" timestamp,
	"revoked_at" timestamp,
	"revoked_by" text,
	"access_count" integer DEFAULT 0 NOT NULL,
	"last_accessed_at" timestamp,
	"created_by" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "pro_document_shares_share_token_hash_unique" UNIQUE("share_token_hash")
);
--> statement-breakpoint
CREATE TABLE "pro_document_templates" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"category" text NOT NULL,
	"description" text,
	"content_json" json NOT NULL,
	"content_html" text NOT NULL,
	"default_orientation" text DEFAULT 'portrait' NOT NULL,
	"default_visibility" text DEFAULT 'PRIVATE' NOT NULL,
	"default_header_text" text,
	"default_footer_text" text,
	"is_confidential" boolean DEFAULT true NOT NULL,
	"is_system" boolean DEFAULT false NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_by" text,
	"updated_by" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "pro_document_templates_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "pro_document_versions" (
	"id" serial PRIMARY KEY NOT NULL,
	"document_id" integer NOT NULL,
	"version_number" integer NOT NULL,
	"title" text NOT NULL,
	"category" text NOT NULL,
	"status" text NOT NULL,
	"content_json" json NOT NULL,
	"content_html" text NOT NULL,
	"header_text" text,
	"footer_text" text,
	"signature_block" json,
	"metadata" json,
	"change_summary" text,
	"created_by" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pro_documents" (
	"id" serial PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"document_number" text NOT NULL,
	"category" text NOT NULL,
	"description" text,
	"content_json" json NOT NULL,
	"content_html" text NOT NULL,
	"template_id" integer,
	"status" text DEFAULT 'DRAFT' NOT NULL,
	"visibility" text DEFAULT 'PRIVATE' NOT NULL,
	"is_confidential" boolean DEFAULT true NOT NULL,
	"page_size" text DEFAULT 'A4' NOT NULL,
	"orientation" text DEFAULT 'portrait' NOT NULL,
	"margin_mm" integer DEFAULT 20 NOT NULL,
	"header_text" text,
	"footer_text" text,
	"show_page_numbers" boolean DEFAULT true NOT NULL,
	"show_confidentiality_footer" boolean DEFAULT true NOT NULL,
	"signature_block" json,
	"metadata" json,
	"stored_pdf_url" text,
	"stored_docx_url" text,
	"version" integer DEFAULT 1 NOT NULL,
	"created_by" text,
	"updated_by" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	"published_at" timestamp,
	"archived_at" timestamp,
	CONSTRAINT "pro_documents_document_number_unique" UNIQUE("document_number")
);
--> statement-breakpoint
CREATE TABLE "publication_history" (
	"id" serial PRIMARY KEY NOT NULL,
	"target_type" text NOT NULL,
	"target_slug" text NOT NULL,
	"target_title" text,
	"action" text NOT NULL,
	"from_status" text,
	"to_status" text,
	"version" integer,
	"scheduled_for" timestamp,
	"success" boolean DEFAULT true NOT NULL,
	"error_message" text,
	"performed_by" text DEFAULT 'MADECC Admin',
	"details" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "real_estate_projects" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"location" text NOT NULL,
	"description" text NOT NULL,
	"property_type" text NOT NULL,
	"land_area" text,
	"building_area" text,
	"floors" integer DEFAULT 1,
	"estimated_budget" text,
	"budget_currency" text DEFAULT 'XAF' NOT NULL,
	"investment_requirements" text,
	"development_stage" text DEFAULT 'PROPOSED' NOT NULL,
	"publish_status" text DEFAULT 'DRAFT' NOT NULL,
	"visibility_public" boolean DEFAULT true NOT NULL,
	"is_conceptual" boolean DEFAULT true NOT NULL,
	"disclaimer_note" text DEFAULT 'Proposed real estate development / conceptual study. Architectural renders represent design intent only and are not completed buildings.' NOT NULL,
	"photographs_json" json,
	"architectural_drawings_json" json,
	"renders_json" json,
	"feasibility_reports_json" json,
	"supporting_docs_json" json,
	"version" integer DEFAULT 1 NOT NULL,
	"archived_at" timestamp,
	"created_by" text,
	"updated_by" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "real_estate_projects_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "registration_documents" (
	"id" serial PRIMARY KEY NOT NULL,
	"profile_id" integer NOT NULL,
	"entity_id" integer,
	"title" text NOT NULL,
	"category" text DEFAULT 'REGISTRATION' NOT NULL,
	"doc_type" text NOT NULL,
	"issuer" text,
	"reference_number" text,
	"issued_at" timestamp,
	"expires_at" timestamp,
	"file_url" text NOT NULL,
	"storage_provider" text DEFAULT 'cloudinary' NOT NULL,
	"storage_public_id" text,
	"storage_path" text,
	"file_name" text NOT NULL,
	"mime_type" text,
	"file_size_bytes" integer DEFAULT 0,
	"sha256_checksum" text,
	"version" integer DEFAULT 1 NOT NULL,
	"status" text DEFAULT 'UPLOADED' NOT NULL,
	"is_confidential" boolean DEFAULT true NOT NULL,
	"review_notes" text,
	"reviewed_by" text,
	"reviewed_at" timestamp,
	"uploaded_by" text,
	"archived_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "reviewer_credentials" (
	"id" serial PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"password_hash" text NOT NULL,
	"display_name" text DEFAULT 'Meta App Review Tester' NOT NULL,
	"role" text DEFAULT 'social_media_reviewer' NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"last_login_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "reviewer_credentials_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "saas_plan_versions" (
	"id" serial PRIMARY KEY NOT NULL,
	"plan_id" integer NOT NULL,
	"plan_code" text NOT NULL,
	"version_number" integer NOT NULL,
	"changelog" text,
	"snapshot" json NOT NULL,
	"created_by" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "saas_platform_settings" (
	"id" serial PRIMARY KEY NOT NULL,
	"key" text NOT NULL,
	"value" json,
	"category" text DEFAULT 'saas' NOT NULL,
	"description" text,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	"updated_by" text,
	CONSTRAINT "saas_platform_settings_key_unique" UNIQUE("key")
);
--> statement-breakpoint
CREATE TABLE "saas_workspace_versions" (
	"id" serial PRIMARY KEY NOT NULL,
	"tenant_id" integer NOT NULL,
	"version_number" integer NOT NULL,
	"version_label" text NOT NULL,
	"changelog" text,
	"snapshot" json NOT NULL,
	"publish_status" text DEFAULT 'DRAFT' NOT NULL,
	"created_by" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sales_download_logs" (
	"id" serial PRIMARY KEY NOT NULL,
	"order_id" integer NOT NULL,
	"order_reference" text NOT NULL,
	"product_id" integer NOT NULL,
	"customer_email" text NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"timestamp" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sales_order_items" (
	"id" serial PRIMARY KEY NOT NULL,
	"order_id" integer NOT NULL,
	"product_id" integer,
	"product_title" text NOT NULL,
	"product_sku" text,
	"product_format" text DEFAULT 'DIGITAL' NOT NULL,
	"unit_price" integer NOT NULL,
	"quantity" integer DEFAULT 1 NOT NULL,
	"total_price" integer NOT NULL,
	"digital_file_url" text,
	"download_count" integer DEFAULT 0 NOT NULL,
	"last_downloaded_at" timestamp
);
--> statement-breakpoint
CREATE TABLE "sales_orders" (
	"id" serial PRIMARY KEY NOT NULL,
	"order_reference" text NOT NULL,
	"access_token" text NOT NULL,
	"customer_name" text NOT NULL,
	"customer_email" text NOT NULL,
	"customer_phone" text NOT NULL,
	"customer_whatsapp" text,
	"shipping_city" text DEFAULT 'Yaoundé' NOT NULL,
	"shipping_address" text,
	"delivery_method" text DEFAULT 'DIGITAL_DOWNLOAD' NOT NULL,
	"subtotal" integer DEFAULT 0 NOT NULL,
	"delivery_fee" integer DEFAULT 0 NOT NULL,
	"tax_amount" integer DEFAULT 0 NOT NULL,
	"grand_total" integer DEFAULT 0 NOT NULL,
	"currency" text DEFAULT 'XAF' NOT NULL,
	"order_status" text DEFAULT 'PENDING' NOT NULL,
	"payment_status" text DEFAULT 'UNPAID' NOT NULL,
	"payment_method" text DEFAULT 'MTN_MOMO' NOT NULL,
	"internal_notes" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "sales_orders_order_reference_unique" UNIQUE("order_reference"),
	CONSTRAINT "sales_orders_access_token_unique" UNIQUE("access_token")
);
--> statement-breakpoint
CREATE TABLE "sales_payments" (
	"id" serial PRIMARY KEY NOT NULL,
	"order_id" integer NOT NULL,
	"order_reference" text NOT NULL,
	"amount" integer NOT NULL,
	"currency" text DEFAULT 'XAF' NOT NULL,
	"payment_method" text NOT NULL,
	"transaction_reference" text NOT NULL,
	"payer_phone" text,
	"payer_name" text,
	"proof_image_url" text,
	"status" text DEFAULT 'AWAITING_VERIFICATION' NOT NULL,
	"rejection_reason" text,
	"verified_by" text,
	"verified_at" timestamp,
	"customer_notified" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sales_products" (
	"id" serial PRIMARY KEY NOT NULL,
	"sku" text NOT NULL,
	"title" text NOT NULL,
	"slug" text NOT NULL,
	"description" text NOT NULL,
	"short_description" text,
	"category" text DEFAULT 'Civil Engineering Textbooks' NOT NULL,
	"year_level" text DEFAULT 'General',
	"subject" text DEFAULT 'Civil Engineering',
	"format" text DEFAULT 'DIGITAL' NOT NULL,
	"price" integer DEFAULT 0 NOT NULL,
	"compare_at_price" integer,
	"cover_image" text NOT NULL,
	"preview_pdf_url" text,
	"digital_file_url" text,
	"digital_file_name" text,
	"digital_file_size_mb" numeric,
	"stock_quantity" integer DEFAULT 100,
	"track_inventory" boolean DEFAULT false NOT NULL,
	"isbn" text,
	"author" text DEFAULT 'KRR Engineering Editorial Board',
	"publisher" text DEFAULT 'KRR Group & MADECC Publishing, Yaoundé',
	"publication_year" integer DEFAULT 2026,
	"pages_count" integer DEFAULT 350,
	"language" text DEFAULT 'English & French',
	"status" text DEFAULT 'PUBLISHED' NOT NULL,
	"featured" boolean DEFAULT false NOT NULL,
	"tags" json,
	"display_order" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "sales_products_sku_unique" UNIQUE("sku"),
	CONSTRAINT "sales_products_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "security_admin_preferences" (
	"id" serial PRIMARY KEY NOT NULL,
	"admin_email" text NOT NULL,
	"default_time_window" text DEFAULT '24h' NOT NULL,
	"auto_refresh_seconds" integer DEFAULT 30 NOT NULL,
	"email_notifications_enabled" boolean DEFAULT true NOT NULL,
	"alert_recipient_email" text DEFAULT 'kreboya603@gmail.com' NOT NULL,
	"sound_alert_enabled" boolean DEFAULT false NOT NULL,
	"preferences_json" json,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "security_admin_preferences_admin_email_unique" UNIQUE("admin_email")
);
--> statement-breakpoint
CREATE TABLE "security_alert_policies" (
	"id" serial PRIMARY KEY NOT NULL,
	"policy_key" text NOT NULL,
	"name" text NOT NULL,
	"description" text NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"threshold_count" integer DEFAULT 5 NOT NULL,
	"window_seconds" integer DEFAULT 300 NOT NULL,
	"auto_block_ip" boolean DEFAULT false NOT NULL,
	"auto_block_minutes" integer DEFAULT 60 NOT NULL,
	"notify_email" boolean DEFAULT true NOT NULL,
	"updated_by" text,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "security_alert_policies_policy_key_unique" UNIQUE("policy_key")
);
--> statement-breakpoint
CREATE TABLE "security_alerts" (
	"id" serial PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"alert_type" text NOT NULL,
	"severity" text DEFAULT 'HIGH' NOT NULL,
	"status" text DEFAULT 'OPEN' NOT NULL,
	"ip_address" text,
	"path" text,
	"event_count" integer DEFAULT 1 NOT NULL,
	"summary" text NOT NULL,
	"evidence_json" json,
	"acknowledged_by" text,
	"acknowledged_at" timestamp,
	"resolved_by" text,
	"resolved_at" timestamp,
	"email_notified" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "security_audit_trail" (
	"id" serial PRIMARY KEY NOT NULL,
	"actor_email" text,
	"actor_role" text,
	"action" text NOT NULL,
	"target_type" text NOT NULL,
	"target_id" text,
	"ip_address" text,
	"details_json" json,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "security_blocked_ips" (
	"id" serial PRIMARY KEY NOT NULL,
	"ip_address" text NOT NULL,
	"cidr" text,
	"reason" text NOT NULL,
	"severity" text DEFAULT 'HIGH' NOT NULL,
	"source" text DEFAULT 'MANUAL' NOT NULL,
	"blocked_by" text,
	"expires_at" timestamp,
	"is_active" boolean DEFAULT true NOT NULL,
	"hit_count" integer DEFAULT 0 NOT NULL,
	"last_blocked_at" timestamp,
	"unblocked_at" timestamp,
	"unblocked_by" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "security_blocked_ips_ip_address_unique" UNIQUE("ip_address")
);
--> statement-breakpoint
CREATE TABLE "security_events" (
	"id" serial PRIMARY KEY NOT NULL,
	"event_category" text NOT NULL,
	"severity" text DEFAULT 'MEDIUM' NOT NULL,
	"threat_type" text NOT NULL,
	"ip_address" text NOT NULL,
	"user_agent" text,
	"method" text NOT NULL,
	"path" text NOT NULL,
	"query_summary" text,
	"country_code" text,
	"country_name" text,
	"region_name" text,
	"city" text,
	"asn_org" text,
	"http_status" integer DEFAULT 403,
	"blocked" boolean DEFAULT false NOT NULL,
	"actor_user_id" text,
	"actor_email" text,
	"details_json" json,
	"resolved" boolean DEFAULT false NOT NULL,
	"resolved_at" timestamp,
	"resolved_by" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "security_incidents" (
	"id" serial PRIMARY KEY NOT NULL,
	"incident_code" text NOT NULL,
	"title" text NOT NULL,
	"severity" text DEFAULT 'HIGH' NOT NULL,
	"status" text DEFAULT 'INVESTIGATING' NOT NULL,
	"category" text NOT NULL,
	"affected_ip" text,
	"affected_user_email" text,
	"root_cause" text,
	"containment_actions" text,
	"timeline_json" json,
	"created_by" text,
	"closed_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "security_incidents_incident_code_unique" UNIQUE("incident_code")
);
--> statement-breakpoint
CREATE TABLE "security_ip_intelligence" (
	"id" serial PRIMARY KEY NOT NULL,
	"ip_address" text NOT NULL,
	"rdap_status" text DEFAULT 'PENDING' NOT NULL,
	"network_name" text,
	"cidr" text,
	"country_code" text,
	"asn" text,
	"asn_org" text,
	"abuse_email" text,
	"abuse_phone" text,
	"whois_summary_json" json,
	"total_requests" integer DEFAULT 0 NOT NULL,
	"threat_hits" integer DEFAULT 0 NOT NULL,
	"last_seen_at" timestamp DEFAULT now() NOT NULL,
	"last_enriched_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "security_ip_intelligence_ip_address_unique" UNIQUE("ip_address")
);
--> statement-breakpoint
CREATE TABLE "security_traffic_stats_hourly" (
	"id" serial PRIMARY KEY NOT NULL,
	"bucket_hour" text NOT NULL,
	"total_requests" integer DEFAULT 0 NOT NULL,
	"visitor_views" integer DEFAULT 0 NOT NULL,
	"bot_requests" integer DEFAULT 0 NOT NULL,
	"blocked_requests" integer DEFAULT 0 NOT NULL,
	"auth_failures" integer DEFAULT 0 NOT NULL,
	"threat_events" integer DEFAULT 0 NOT NULL,
	"unique_ips" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "security_traffic_stats_hourly_bucket_hour_unique" UNIQUE("bucket_hour")
);
--> statement-breakpoint
CREATE TABLE "security_visitor_logs" (
	"id" serial PRIMARY KEY NOT NULL,
	"session_id" text,
	"ip_address" text NOT NULL,
	"user_agent" text,
	"device_type" text DEFAULT 'desktop',
	"browser" text DEFAULT 'Unknown',
	"os" text DEFAULT 'Unknown',
	"country_code" text,
	"country_name" text,
	"region_name" text,
	"city" text,
	"asn_org" text,
	"path" text NOT NULL,
	"tab" text,
	"referrer" text,
	"is_bot" boolean DEFAULT false NOT NULL,
	"bot_name" text,
	"user_email" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "site_routes_config" (
	"id" serial PRIMARY KEY NOT NULL,
	"path" text NOT NULL,
	"page_group" text DEFAULT 'public' NOT NULL,
	"title" text NOT NULL,
	"meta_description" text,
	"robots_index" boolean DEFAULT true NOT NULL,
	"robots_follow" boolean DEFAULT true NOT NULL,
	"include_in_sitemap" boolean DEFAULT true NOT NULL,
	"priority" text DEFAULT '0.8' NOT NULL,
	"changefreq" text DEFAULT 'weekly' NOT NULL,
	"is_system_route" boolean DEFAULT false NOT NULL,
	"status" text DEFAULT 'PUBLISHED' NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "site_routes_config_path_unique" UNIQUE("path")
);
--> statement-breakpoint
CREATE TABLE "site_settings" (
	"id" serial PRIMARY KEY NOT NULL,
	"site_name" text DEFAULT 'MADECC GROUP' NOT NULL,
	"tagline" text DEFAULT 'Premier Engineering, Construction & Project Management in Cameroon',
	"developer_name" text DEFAULT 'Kasah Rodrick Reboya',
	"phone" text DEFAULT '+237 683 31 64 86',
	"phone_secondary" text DEFAULT '+237 671 063 511',
	"phone_tertiary" text DEFAULT '+237 640 194 505',
	"emergency_phone" text DEFAULT '+237 683 31 64 86',
	"email" text DEFAULT 'kreboya603@gmail.com',
	"secondary_email" text DEFAULT 'Infomadeccconstruction@gmail.com',
	"office_address_yaounde" text DEFAULT 'Mbankolo, Yaoundé, Centre Region, Cameroon',
	"office_address_douala" text DEFAULT 'Akwa, Douala, Littoral Region, Cameroon',
	"business_hours" text DEFAULT 'Mon - Fri: 08:00 - 18:00 | Sat: 08:30 - 14:00 (GMT+1)',
	"whatsapp_number" text DEFAULT '+237 683 31 64 86',
	"whatsapp_secondary" text DEFAULT '+237 671 063 511',
	"payment_mtn_numbers" text DEFAULT '671063511, 683316486, 671289643',
	"payment_orange_numbers" text DEFAULT '689115595, 640194505',
	"payment_instructions" text DEFAULT 'Send payment via MTN Mobile Money or Orange Money to any of our official merchant/business accounts. Retain the transaction ID for instant verification.',
	"facebook_url" text DEFAULT 'https://facebook.com/madeccgroup',
	"linkedin_url" text DEFAULT 'https://linkedin.com/company/madecc-group',
	"instagram_url" text DEFAULT 'https://instagram.com/madeccgroup',
	"youtube_url" text DEFAULT 'https://youtube.com/@madeccgroup',
	"twitter_url" text DEFAULT 'https://x.com/madeccgroup',
	"tiktok_url" text DEFAULT 'https://tiktok.com/@madeccgroup',
	"pinterest_url" text DEFAULT 'https://pinterest.com/madeccgroup',
	"share_headline" text DEFAULT 'MADECC GROUP — Premier Construction & Engineering',
	"share_description" text DEFAULT 'Leading Cameroonian construction, civil engineering and project management firm.',
	"logo_url" text,
	"favicon_url" text,
	"legal_status" text DEFAULT 'Individual establishment registration pending',
	"rccm_number" text DEFAULT '',
	"niu_tax_id" text DEFAULT 'P030217852934P',
	"theme_settings" json,
	"global_seo" json,
	"navigation_links" json,
	"footer_content" json,
	"emergency_banner" json,
	"timezone" text DEFAULT 'Africa/Douala',
	"developer_portal_config" json,
	"discovery_config" json,
	"updated_by" text DEFAULT 'MADECC Executive Admin',
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "subscriptions" (
	"id" serial PRIMARY KEY NOT NULL,
	"tenant_id" integer NOT NULL,
	"plan_code" text NOT NULL,
	"billing_cycle" text DEFAULT 'MONTHLY' NOT NULL,
	"amount" integer NOT NULL,
	"currency" text DEFAULT 'XAF' NOT NULL,
	"status" text DEFAULT 'PENDING_CONFIRMATION' NOT NULL,
	"payment_method" text,
	"payment_reference" text,
	"sender_phone" text,
	"proof_url" text,
	"notes" text,
	"start_date" timestamp DEFAULT now() NOT NULL,
	"renewal_date" timestamp NOT NULL,
	"confirmed_at" timestamp,
	"confirmed_by" text,
	"thank_you_shown" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tenant_domains" (
	"id" serial PRIMARY KEY NOT NULL,
	"tenant_id" integer NOT NULL,
	"domain" text NOT NULL,
	"domain_type" text DEFAULT 'CUSTOM' NOT NULL,
	"status" text DEFAULT 'ACTIVE' NOT NULL,
	"ssl_status" text DEFAULT 'PROVISIONED',
	"verification_token" text,
	"verified_at" timestamp DEFAULT now(),
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "tenant_domains_domain_unique" UNIQUE("domain")
);
--> statement-breakpoint
CREATE TABLE "tenant_memberships" (
	"id" serial PRIMARY KEY NOT NULL,
	"tenant_id" integer NOT NULL,
	"user_id" text NOT NULL,
	"email" text NOT NULL,
	"full_name" text,
	"role" text DEFAULT 'MEMBER' NOT NULL,
	"permissions" json,
	"status" text DEFAULT 'ACTIVE' NOT NULL,
	"invited_by" text,
	"invited_at" timestamp,
	"last_active_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tenants" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"legal_name" text,
	"logo_url" text,
	"favicon_url" text,
	"brand_cover_url" text,
	"primary_domain" text,
	"custom_domain" text,
	"status" text DEFAULT 'ACTIVE' NOT NULL,
	"publish_status" text DEFAULT 'PUBLISHED' NOT NULL,
	"published_version" integer DEFAULT 1 NOT NULL,
	"published_at" timestamp,
	"last_republished_at" timestamp,
	"plan_code" text DEFAULT 'ENTERPRISE' NOT NULL,
	"currency" text DEFAULT 'XAF' NOT NULL,
	"timezone" text DEFAULT 'Africa/Douala',
	"phone" text,
	"email" text,
	"address" text,
	"country" text DEFAULT 'Cameroon',
	"settings" json,
	"ai_credits_balance" integer DEFAULT 10000 NOT NULL,
	"storage_usage_bytes" integer DEFAULT 0 NOT NULL,
	"is_flagship" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "tenants_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "upload_sessions" (
	"id" serial PRIMARY KEY NOT NULL,
	"session_token" text NOT NULL,
	"provider" text NOT NULL,
	"folder" text DEFAULT 'madecc/cms_media',
	"filename" text NOT NULL,
	"mime_type" text,
	"file_type" text,
	"expected_size" bigint DEFAULT 0 NOT NULL,
	"uploaded_size" bigint DEFAULT 0,
	"file_fingerprint" text,
	"bucket_name" text,
	"object_path" text,
	"public_id" text,
	"resource_type" text,
	"file_url" text,
	"status" text DEFAULT 'PENDING' NOT NULL,
	"owner_user_id" integer,
	"owner_email" text,
	"expires_at" timestamp NOT NULL,
	"completed_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "upload_sessions_session_token_unique" UNIQUE("session_token")
);
--> statement-breakpoint
CREATE TABLE "usage_events" (
	"id" serial PRIMARY KEY NOT NULL,
	"tenant_id" integer NOT NULL,
	"user_id" text,
	"event_type" text NOT NULL,
	"quantity" integer DEFAULT 1 NOT NULL,
	"unit" text DEFAULT 'credit' NOT NULL,
	"estimated_cost" integer DEFAULT 0,
	"metadata" json,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "visitor_announcements" (
	"id" serial PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"message" text NOT NULL,
	"category" text DEFAULT 'NOTICE' NOT NULL,
	"priority" integer DEFAULT 1 NOT NULL,
	"display_location" text DEFAULT 'site_wide_banner' NOT NULL,
	"target_pages" json,
	"cta_text" text,
	"cta_link" text,
	"dismissible" boolean DEFAULT true NOT NULL,
	"active" boolean DEFAULT false NOT NULL,
	"publish_at" timestamp,
	"expire_at" timestamp,
	"timezone" text DEFAULT 'Africa/Douala' NOT NULL,
	"notify_subscribers_smtp" boolean DEFAULT false NOT NULL,
	"last_smtp_status" text,
	"created_by" text DEFAULT 'MADECC Admin',
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "blog_posts" ADD COLUMN "image_alt" text;--> statement-breakpoint
ALTER TABLE "blog_posts" ADD COLUMN "status" text DEFAULT 'PUBLISHED' NOT NULL;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "image_alt" text;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "gallery_images" json;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "publish_status" text DEFAULT 'PUBLISHED' NOT NULL;--> statement-breakpoint
ALTER TABLE "signed_receipts" ADD COLUMN "client_email" text;--> statement-breakpoint
ALTER TABLE "signed_receipts" ADD COLUMN "currency" text DEFAULT 'XAF';--> statement-breakpoint
ALTER TABLE "signed_receipts" ADD COLUMN "version" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "signed_receipts" ADD COLUMN "status" text DEFAULT 'ISSUED' NOT NULL;--> statement-breakpoint
ALTER TABLE "signed_receipts" ADD COLUMN "updated_at" timestamp DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "admin_role" text DEFAULT 'STANDARD';--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "corporate_permissions" json;--> statement-breakpoint
ALTER TABLE "api_access_requests" ADD CONSTRAINT "api_access_requests_customer_id_api_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."api_customers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "api_entitlements" ADD CONSTRAINT "api_entitlements_customer_id_api_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."api_customers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "api_keys" ADD CONSTRAINT "api_keys_customer_id_api_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."api_customers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "api_payment_transactions" ADD CONSTRAINT "api_payment_transactions_access_request_id_api_access_requests_id_fk" FOREIGN KEY ("access_request_id") REFERENCES "public"."api_access_requests"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_order_items" ADD CONSTRAINT "sales_order_items_order_id_sales_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."sales_orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_order_items" ADD CONSTRAINT "sales_order_items_product_id_sales_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."sales_products"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_payments" ADD CONSTRAINT "sales_payments_order_id_sales_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."sales_orders"("id") ON DELETE cascade ON UPDATE no action;