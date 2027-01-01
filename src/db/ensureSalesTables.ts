import { pool, db, getOrInitPool } from './index.ts';

let salesTablesEnsured = false;
let salesEnsureInFlight: Promise<void> | null = null;

/**
 * Ensures all KRR Group sales, book publishing, and order management tables exist in PostgreSQL
 * with all required columns, safe additive migrations, and default catalog textbooks.
 */
export async function ensureSalesTables(force = false): Promise<void> {
  if (salesTablesEnsured && !force) return;
  if (salesEnsureInFlight && !force) return salesEnsureInFlight;

  const activePool = pool || getOrInitPool();
  if (!activePool) {
    console.warn('[SALES_TABLES] No active database pool available to verify sales tables.');
    return;
  }

  const run = async () => {
    try {
      const client = await activePool.connect();
    try {
      // 1. Create sales_products table
      await client.query(`
        CREATE TABLE IF NOT EXISTS sales_products (
          id SERIAL PRIMARY KEY,
          sku TEXT NOT NULL UNIQUE,
          title TEXT NOT NULL,
          slug TEXT NOT NULL UNIQUE,
          description TEXT NOT NULL,
          short_description TEXT,
          category TEXT DEFAULT 'Civil Engineering Textbooks' NOT NULL,
          year_level TEXT DEFAULT 'General',
          subject TEXT DEFAULT 'Civil Engineering',
          format TEXT DEFAULT 'DIGITAL' NOT NULL,
          price INTEGER DEFAULT 0 NOT NULL,
          compare_at_price INTEGER,
          cover_image TEXT NOT NULL,
          preview_pdf_url TEXT,
          digital_file_url TEXT,
          digital_file_name TEXT,
          digital_file_size_mb NUMERIC,
          stock_quantity INTEGER DEFAULT 100,
          track_inventory BOOLEAN DEFAULT FALSE NOT NULL,
          isbn TEXT,
          author TEXT DEFAULT 'KRR Engineering Editorial Board',
          publisher TEXT DEFAULT 'KRR Group & MADECC Publishing, Yaoundé',
          publication_year INTEGER DEFAULT 2026,
          pages_count INTEGER DEFAULT 350,
          language TEXT DEFAULT 'English & French',
          status TEXT DEFAULT 'PUBLISHED' NOT NULL,
          featured BOOLEAN DEFAULT FALSE NOT NULL,
          tags JSONB DEFAULT '[]'::jsonb,
          display_order INTEGER DEFAULT 1 NOT NULL,
          created_at TIMESTAMP WITHOUT TIME ZONE DEFAULT now() NOT NULL,
          updated_at TIMESTAMP WITHOUT TIME ZONE DEFAULT now() NOT NULL
        );
      `);

      // 2. Safe additive columns for sales_products (guarantees schema compatibility with live Neon databases)
      const productColumns = [
        "title TEXT",
        "description TEXT",
        "short_description TEXT",
        "category TEXT DEFAULT 'Civil Engineering Textbooks'",
        "year_level TEXT DEFAULT 'General'",
        "subject TEXT DEFAULT 'Civil Engineering'",
        "format TEXT DEFAULT 'DIGITAL'",
        "price INTEGER DEFAULT 0",
        "compare_at_price INTEGER",
        "cover_image TEXT DEFAULT '/logo.png'",
        "preview_pdf_url TEXT",
        "digital_file_url TEXT",
        "digital_file_name TEXT",
        "digital_file_size_mb NUMERIC",
        "stock_quantity INTEGER DEFAULT 100",
        "track_inventory BOOLEAN DEFAULT FALSE",
        "isbn TEXT",
        "author TEXT DEFAULT 'KRR Engineering Editorial Board'",
        "publisher TEXT DEFAULT 'KRR Group & MADECC Publishing, Yaoundé'",
        "publication_year INTEGER DEFAULT 2026",
        "pages_count INTEGER DEFAULT 350",
        "language TEXT DEFAULT 'English & French'",
        "status TEXT DEFAULT 'PUBLISHED'",
        "featured BOOLEAN DEFAULT FALSE",
        "tags JSONB DEFAULT '[]'::jsonb",
        "display_order INTEGER DEFAULT 1",
        "created_at TIMESTAMP WITHOUT TIME ZONE DEFAULT now()",
        "updated_at TIMESTAMP WITHOUT TIME ZONE DEFAULT now()"
      ];

      for (const colDef of productColumns) {
        const colName = colDef.split(' ')[0];
        await client.query(`ALTER TABLE sales_products ADD COLUMN IF NOT EXISTS ${colName} ${colDef.substring(colName.length)};`);
      }

      // 3. Create sales_orders table
      await client.query(`
        CREATE TABLE IF NOT EXISTS sales_orders (
          id SERIAL PRIMARY KEY,
          order_reference TEXT NOT NULL UNIQUE,
          access_token TEXT NOT NULL UNIQUE,
          customer_name TEXT NOT NULL,
          customer_email TEXT NOT NULL,
          customer_phone TEXT NOT NULL,
          customer_whatsapp TEXT,
          shipping_city TEXT DEFAULT 'Yaoundé' NOT NULL,
          shipping_address TEXT,
          delivery_method TEXT DEFAULT 'DIGITAL_DOWNLOAD' NOT NULL,
          subtotal INTEGER DEFAULT 0 NOT NULL,
          delivery_fee INTEGER DEFAULT 0 NOT NULL,
          tax_amount INTEGER DEFAULT 0 NOT NULL,
          grand_total INTEGER DEFAULT 0 NOT NULL,
          currency TEXT DEFAULT 'XAF' NOT NULL,
          order_status TEXT DEFAULT 'PENDING' NOT NULL,
          payment_status TEXT DEFAULT 'UNPAID' NOT NULL,
          payment_method TEXT DEFAULT 'MTN_MOMO' NOT NULL,
          internal_notes TEXT,
          created_at TIMESTAMP WITHOUT TIME ZONE DEFAULT now() NOT NULL,
          updated_at TIMESTAMP WITHOUT TIME ZONE DEFAULT now() NOT NULL
        );
      `);

      // 4. Create sales_order_items table
      await client.query(`
        CREATE TABLE IF NOT EXISTS sales_order_items (
          id SERIAL PRIMARY KEY,
          order_id INTEGER REFERENCES sales_orders(id) ON DELETE CASCADE NOT NULL,
          product_id INTEGER REFERENCES sales_products(id) ON DELETE SET NULL,
          product_title TEXT NOT NULL,
          product_sku TEXT,
          product_format TEXT DEFAULT 'DIGITAL' NOT NULL,
          unit_price INTEGER NOT NULL,
          quantity INTEGER DEFAULT 1 NOT NULL,
          total_price INTEGER NOT NULL,
          digital_file_url TEXT,
          download_count INTEGER DEFAULT 0 NOT NULL,
          last_downloaded_at TIMESTAMP WITHOUT TIME ZONE
        );
      `);

      // 5. Create sales_payments table
      await client.query(`
        CREATE TABLE IF NOT EXISTS sales_payments (
          id SERIAL PRIMARY KEY,
          order_id INTEGER REFERENCES sales_orders(id) ON DELETE CASCADE NOT NULL,
          order_reference TEXT NOT NULL,
          amount INTEGER NOT NULL,
          currency TEXT DEFAULT 'XAF' NOT NULL,
          payment_method TEXT NOT NULL,
          transaction_reference TEXT NOT NULL,
          payer_phone TEXT,
          payer_name TEXT,
          proof_image_url TEXT,
          status TEXT DEFAULT 'AWAITING_VERIFICATION' NOT NULL,
          rejection_reason TEXT,
          verified_by TEXT,
          verified_at TIMESTAMP WITHOUT TIME ZONE,
          customer_notified BOOLEAN DEFAULT FALSE NOT NULL,
          created_at TIMESTAMP WITHOUT TIME ZONE DEFAULT now() NOT NULL
        );
      `);

      // 6. Create sales_download_logs table
      await client.query(`
        CREATE TABLE IF NOT EXISTS sales_download_logs (
          id SERIAL PRIMARY KEY,
          order_id INTEGER NOT NULL,
          order_reference TEXT NOT NULL,
          product_id INTEGER NOT NULL,
          customer_email TEXT NOT NULL,
          ip_address TEXT,
          user_agent TEXT,
          timestamp TIMESTAMP WITHOUT TIME ZONE DEFAULT now() NOT NULL
        );
      `);

      // 7. Create sales_publication_files table (multipart upload manifests up to 500 MB for Educational Publications)
      await client.query(`
        CREATE TABLE IF NOT EXISTS sales_publication_files (
          id SERIAL PRIMARY KEY,
          file_id TEXT NOT NULL UNIQUE,
          filename TEXT NOT NULL,
          mime_type TEXT NOT NULL,
          asset_kind TEXT NOT NULL DEFAULT 'document',
          total_size BIGINT NOT NULL,
          part_size INTEGER NOT NULL,
          total_parts INTEGER NOT NULL,
          storage_strategy TEXT NOT NULL,
          bucket_name TEXT,
          parts_json JSONB NOT NULL DEFAULT '[]'::jsonb,
          local_filename TEXT,
          status TEXT NOT NULL DEFAULT 'PENDING',
          owner_email TEXT,
          created_at TIMESTAMP WITHOUT TIME ZONE DEFAULT now() NOT NULL,
          completed_at TIMESTAMP WITHOUT TIME ZONE
        );
      `);

      // 8. Ensure audit_logs table exists
      await client.query(`
        CREATE TABLE IF NOT EXISTS audit_logs (
          id SERIAL PRIMARY KEY,
          user_id TEXT NOT NULL,
          user_email TEXT NOT NULL,
          action TEXT NOT NULL,
          details TEXT,
          ip_address TEXT,
          timestamp TIMESTAMP WITHOUT TIME ZONE DEFAULT now() NOT NULL
        );
      `);

      // 8. Seed default KRR Group textbooks if sales_products is empty
      const countRes = await client.query('SELECT count(*)::int as count FROM sales_products;');
      if (countRes.rows[0]?.count === 0) {
        console.log('[SALES_TABLES] Seeding baseline publications catalog...');
        await client.query(`
          INSERT INTO sales_products (
            sku, title, slug, description, short_description, category, year_level, subject,
            format, price, compare_at_price, cover_image, preview_pdf_url, digital_file_url,
            digital_file_name, digital_file_size_mb, stock_quantity, track_inventory, isbn,
            author, publisher, publication_year, pages_count, language, status, featured, tags, display_order
          ) VALUES 
          (
            'KRR-TXT-2026-001',
            'Cameroon Civil Engineering & Eurocode 2 Practice Manual',
            'cameroon-civil-engineering-eurocode-manual',
            'Comprehensive technical reference manual for structural engineers, project managers, and civil consultants operating in Central Africa. Fully covers limit state concrete design, Eurocode 2 (EN 1992-1-1), BAEL 91 comparison, soil-structure interaction under tropical moisture, pad footings, continuous beams, high-strength rebar scheduling (HA FeE500), and site safety compliance.',
            'The authoritative structural engineering & Eurocode 2 reference manual tailored for Central Africa construction.',
            'Civil Engineering Textbooks',
            'University & Polytechnic',
            'Structural Engineering',
            'DIGITAL',
            15000,
            25000,
            'https://images.unsplash.com/photo-1541888946425-d81bb19240f5?auto=format&fit=crop&w=1200&q=80',
            'https://madeccgroup.online/assets/sample-civil-engineering-preview.pdf',
            'https://madeccgroup.online/assets/krr-eurocode2-manual-complete-2026.pdf',
            'krr-eurocode2-manual-complete-2026.pdf',
            18.5,
            500,
            false,
            '978-9956-42-026-1',
            'Kasah Rodrick Reboya & KRR Editorial Board',
            'KRR Group & MADECC Educational Publishing, Yaoundé',
            2026,
            428,
            'English & French',
            'PUBLISHED',
            true,
            '["eurocode2", "civil-engineering", "structural-design", "cameroon-construction", "reinforced-concrete"]'::jsonb,
            1
          ),
          (
            'KRR-TXT-2026-002',
            'Building Construction & Reinforced Concrete Site Handbook',
            'building-construction-reinforced-concrete-handbook',
            'A practical, job-site illustrated field handbook covering formwork design, batching plant calibration, slump and compressive strength tests (C25/30), curing regimens in equatorial climates, and masonry detailing.',
            'Essential jobsite field guide for site engineers, foremen, and TVET construction students.',
            'Building Construction',
            'Technical School & TVET',
            'Building Construction',
            'DIGITAL',
            12500,
            18000,
            'https://images.unsplash.com/photo-1503387762-592deb58ef4e?auto=format&fit=crop&w=1200&q=80',
            'https://madeccgroup.online/assets/sample-site-handbook-preview.pdf',
            'https://madeccgroup.online/assets/krr-site-handbook-complete-2026.pdf',
            'krr-site-handbook-complete-2026.pdf',
            14.2,
            500,
            false,
            '978-9956-42-026-2',
            'KRR Engineering Editorial Board',
            'KRR Group & MADECC Educational Publishing, Yaoundé',
            2026,
            340,
            'English & French',
            'PUBLISHED',
            true,
            '["site-supervision", "concrete-handbook", "construction-management", "cameroon"]'::jsonb,
            2
          ),
          (
            'KRR-TXT-2026-003',
            'Quantity Surveying, Estimating & BOQ Master Guide for Central Africa',
            'quantity-surveying-boq-estimating-master-guide',
            'Definitive standard method of measurement (SMM) guide and parametric unit cost database for Cameroon and the CEMAC zone.',
            'Standard Method of Measurement & Unit Rate Analysis database for estimators and contractors.',
            'Quantity Surveying & BOQ',
            'Professional Practice',
            'Quantity Surveying',
            'DIGITAL',
            18000,
            30000,
            'https://images.unsplash.com/photo-1454165804606-c3d57bc86b40?auto=format&fit=crop&w=1200&q=80',
            'https://madeccgroup.online/assets/sample-qs-guide-preview.pdf',
            'https://madeccgroup.online/assets/krr-qs-estimating-master-guide-2026.pdf',
            'krr-qs-estimating-master-guide-2026.pdf',
            22.8,
            500,
            false,
            '978-9956-42-026-3',
            'KRR Quantity Surveying Practice Group',
            'KRR Group & MADECC Educational Publishing, Yaoundé',
            2026,
            490,
            'English',
            'PUBLISHED',
            true,
            '["quantity-surveying", "boq-estimating", "unit-rates", "cameroon", "tenders"]'::jsonb,
            3
          ),
          (
            'KRR-MAN-2026-004',
            'Navigation Manual (A4 PDF)',
            'navigation-manual-a4-pdf',
            'Updated v4.1 MADECC Group navigation manual (A4 PDF). Covers simplified desktop and mobile menus, A / A+ / A++ text sizing for older visitors, ad-placeholder-free AdSense readiness, all public portals, the 11-category Admin Dashboard, Neon PostgreSQL auth, and live /api/version freshness checks.',
            'Updated v4.1 printable A4 PDF manual for platform navigation, accessibility, and Admin workflows.',
            'Educational Guides',
            'General',
            'Platform Navigation',
            'DIGITAL',
            999,
            3000,
            'https://images.unsplash.com/photo-1486406146926-c627a92ad1ab?auto=format&fit=crop&w=1200&q=80',
            'https://madeccgroup.online/assets/navigation-manual-preview.pdf',
            'https://madeccgroup.online/assets/madecc-navigation-manual-2026.pdf',
            'madecc-navigation-manual-2026.pdf',
            4.5,
            1000,
            false,
            '978-9956-42-026-4',
            'MADECC Portal Engineering Team',
            'KRR Group & MADECC Publishing, Yaoundé',
            2026,
            45,
            'English & French',
            'PUBLISHED',
            false,
            '["manual", "navigation", "guide", "madecc", "pdf"]'::jsonb,
            4
          ),
          (
            'KRR-MAN-2026-005',
            'Buyer Brand Handover Manual (PDF)',
            'buyer-brand-handover-manual-pdf',
            'Updated v4.1 Buyer Brand Handover Manual (A4 PDF). Covers no-code rebranding across 11 Admin categories, paymentDomain.ts transfer, Vercel ESM / Netlify v2 / Express deployment freshness, Neon PostgreSQL Argon2id auth, WordPress sync packages, AdSense readiness without placeholder ad boxes, and Ownership Transfer Certificate.',
            'Updated v4.1 brand handover, hosting cutover, and ownership transfer certificate PDF manual.',
            'Educational Guides',
            'General',
            'Brand Handover',
            'DIGITAL',
            999,
            3500,
            'https://images.unsplash.com/photo-1497366216548-37526070297c?auto=format&fit=crop&w=1200&q=80',
            'https://madeccgroup.online/assets/brand-handover-preview.pdf',
            'https://madeccgroup.online/assets/madecc-brand-handover-manual-2026.pdf',
            'madecc-brand-handover-manual-2026.pdf',
            5.2,
            1000,
            false,
            '978-9956-42-026-5',
            'KRR Group Brand & Legal Secretariat',
            'KRR Group & MADECC Publishing, Yaoundé',
            2026,
            58,
            'English & French',
            'PUBLISHED',
            false,
            '["brand", "handover", "manual", "buyer-guide", "legal-asset"]'::jsonb,
            5
          );
        `);
      }

      // 9. Strictly additive Digital Bookshop Marketplace columns (preserves all existing rows & 500 MB uploads)
      const marketplaceProductCols = [
        "product_type TEXT DEFAULT 'DIGITAL_BOOK'",
        "version TEXT DEFAULT '1.0.0'",
        "changelog TEXT",
        "compatibility TEXT",
        "tech_specs JSONB DEFAULT '{}'::jsonb",
        "screenshots JSONB DEFAULT '[]'::jsonb",
        "live_demo_url TEXT",
        "licence_required BOOLEAN DEFAULT FALSE",
        "default_licence_type TEXT DEFAULT 'NONE'",
        "licence_options JSONB DEFAULT '[]'::jsonb",
        "update_policy TEXT DEFAULT '12 months free updates'",
        "download_limit INTEGER DEFAULT 5",
        "file_sha256 TEXT",
        "review_status TEXT DEFAULT 'APPROVED'",
        "scheduled_publish_at TIMESTAMP WITHOUT TIME ZONE",
        "published_at TIMESTAMP WITHOUT TIME ZONE",
        "published_by TEXT",
        "sales_count INTEGER DEFAULT 0",
        "rating_avg NUMERIC DEFAULT 0",
        "rating_count INTEGER DEFAULT 0",
      ];
      for (const colDef of marketplaceProductCols) {
        const colName = colDef.split(' ')[0];
        await client.query(`ALTER TABLE sales_products ADD COLUMN IF NOT EXISTS ${colName} ${colDef.substring(colName.length)};`);
      }

      const marketplaceOrderCols = [
        "coupon_code TEXT",
        "discount_amount INTEGER DEFAULT 0",
        "payment_provider TEXT",
        "provider_reference TEXT",
        "receipt_number TEXT",
        "paid_at TIMESTAMP WITHOUT TIME ZONE",
        "refund_status TEXT DEFAULT 'NONE'",
      ];
      for (const colDef of marketplaceOrderCols) {
        const colName = colDef.split(' ')[0];
        await client.query(`ALTER TABLE sales_orders ADD COLUMN IF NOT EXISTS ${colName} ${colDef.substring(colName.length)};`);
      }

      const marketplaceOrderItemCols = [
        "licence_type TEXT DEFAULT 'NONE'",
        "download_limit INTEGER DEFAULT 5",
        "product_version TEXT DEFAULT '1.0.0'",
      ];
      for (const colDef of marketplaceOrderItemCols) {
        const colName = colDef.split(' ')[0];
        await client.query(`ALTER TABLE sales_order_items ADD COLUMN IF NOT EXISTS ${colName} ${colDef.substring(colName.length)};`);
      }

      // 10. Additive Digital Bookshop Marketplace tables
      await client.query(`
        CREATE TABLE IF NOT EXISTS marketplace_categories (
          id SERIAL PRIMARY KEY,
          name TEXT NOT NULL UNIQUE,
          slug TEXT NOT NULL UNIQUE,
          description TEXT,
          icon TEXT DEFAULT 'BookOpen',
          parent_slug TEXT,
          display_order INTEGER DEFAULT 1 NOT NULL,
          is_active BOOLEAN DEFAULT TRUE NOT NULL,
          created_at TIMESTAMP WITHOUT TIME ZONE DEFAULT now() NOT NULL
        );

        CREATE TABLE IF NOT EXISTS marketplace_coupons (
          id SERIAL PRIMARY KEY,
          code TEXT NOT NULL UNIQUE,
          description TEXT,
          discount_type TEXT NOT NULL DEFAULT 'PERCENT',
          discount_value INTEGER NOT NULL DEFAULT 10,
          min_order_xaf INTEGER DEFAULT 0,
          max_discount_xaf INTEGER,
          max_uses INTEGER,
          used_count INTEGER DEFAULT 0 NOT NULL,
          starts_at TIMESTAMP WITHOUT TIME ZONE,
          expires_at TIMESTAMP WITHOUT TIME ZONE,
          applicable_categories JSONB DEFAULT '[]'::jsonb,
          is_active BOOLEAN DEFAULT TRUE NOT NULL,
          created_by TEXT,
          created_at TIMESTAMP WITHOUT TIME ZONE DEFAULT now() NOT NULL
        );

        CREATE TABLE IF NOT EXISTS marketplace_licenses (
          id SERIAL PRIMARY KEY,
          license_key TEXT NOT NULL UNIQUE,
          order_id INTEGER REFERENCES sales_orders(id) ON DELETE CASCADE,
          order_reference TEXT NOT NULL,
          order_item_id INTEGER,
          product_id INTEGER REFERENCES sales_products(id) ON DELETE SET NULL,
          product_title TEXT,
          customer_email TEXT NOT NULL,
          customer_name TEXT,
          licence_type TEXT NOT NULL DEFAULT 'SINGLE_SITE',
          max_activations INTEGER NOT NULL DEFAULT 1,
          active_domains JSONB DEFAULT '[]'::jsonb NOT NULL,
          status TEXT NOT NULL DEFAULT 'ACTIVE',
          expires_at TIMESTAMP WITHOUT TIME ZONE,
          last_validated_at TIMESTAMP WITHOUT TIME ZONE,
          notes TEXT,
          created_at TIMESTAMP WITHOUT TIME ZONE DEFAULT now() NOT NULL,
          updated_at TIMESTAMP WITHOUT TIME ZONE DEFAULT now() NOT NULL
        );

        CREATE TABLE IF NOT EXISTS marketplace_reviews (
          id SERIAL PRIMARY KEY,
          product_id INTEGER REFERENCES sales_products(id) ON DELETE CASCADE NOT NULL,
          order_id INTEGER REFERENCES sales_orders(id) ON DELETE SET NULL,
          order_reference TEXT,
          customer_name TEXT NOT NULL,
          customer_email TEXT NOT NULL,
          rating INTEGER NOT NULL,
          title TEXT,
          comment TEXT NOT NULL,
          verified_purchase BOOLEAN DEFAULT FALSE NOT NULL,
          status TEXT DEFAULT 'PENDING' NOT NULL,
          moderated_by TEXT,
          moderated_at TIMESTAMP WITHOUT TIME ZONE,
          created_at TIMESTAMP WITHOUT TIME ZONE DEFAULT now() NOT NULL
        );

        CREATE TABLE IF NOT EXISTS marketplace_product_versions (
          id SERIAL PRIMARY KEY,
          product_id INTEGER REFERENCES sales_products(id) ON DELETE CASCADE NOT NULL,
          version TEXT NOT NULL,
          release_notes TEXT,
          file_url TEXT,
          file_name TEXT,
          file_size_mb NUMERIC,
          file_sha256 TEXT,
          is_latest BOOLEAN DEFAULT TRUE NOT NULL,
          released_by TEXT,
          created_at TIMESTAMP WITHOUT TIME ZONE DEFAULT now() NOT NULL
        );

        CREATE TABLE IF NOT EXISTS marketplace_refund_requests (
          id SERIAL PRIMARY KEY,
          order_id INTEGER REFERENCES sales_orders(id) ON DELETE CASCADE,
          order_reference TEXT NOT NULL,
          customer_email TEXT NOT NULL,
          customer_name TEXT,
          amount_xaf INTEGER DEFAULT 0 NOT NULL,
          reason TEXT NOT NULL,
          status TEXT DEFAULT 'OPEN' NOT NULL,
          admin_notes TEXT,
          resolved_by TEXT,
          resolved_at TIMESTAMP WITHOUT TIME ZONE,
          created_at TIMESTAMP WITHOUT TIME ZONE DEFAULT now() NOT NULL
        );

        CREATE TABLE IF NOT EXISTS marketplace_support_tickets (
          id SERIAL PRIMARY KEY,
          ticket_ref TEXT NOT NULL UNIQUE,
          order_reference TEXT,
          product_id INTEGER REFERENCES sales_products(id) ON DELETE SET NULL,
          customer_name TEXT NOT NULL,
          customer_email TEXT NOT NULL,
          subject TEXT NOT NULL,
          message TEXT NOT NULL,
          status TEXT DEFAULT 'OPEN' NOT NULL,
          admin_reply TEXT,
          replied_by TEXT,
          replied_at TIMESTAMP WITHOUT TIME ZONE,
          created_at TIMESTAMP WITHOUT TIME ZONE DEFAULT now() NOT NULL,
          updated_at TIMESTAMP WITHOUT TIME ZONE DEFAULT now() NOT NULL
        );

        CREATE TABLE IF NOT EXISTS marketplace_webhook_events (
          id SERIAL PRIMARY KEY,
          provider TEXT NOT NULL,
          event_id TEXT NOT NULL UNIQUE,
          event_type TEXT,
          order_reference TEXT,
          signature_valid BOOLEAN DEFAULT FALSE NOT NULL,
          status TEXT DEFAULT 'RECEIVED' NOT NULL,
          payload_summary JSONB DEFAULT '{}'::jsonb,
          processed_at TIMESTAMP WITHOUT TIME ZONE,
          created_at TIMESTAMP WITHOUT TIME ZONE DEFAULT now() NOT NULL
        );

        CREATE TABLE IF NOT EXISTS marketplace_store_settings (
          id SERIAL PRIMARY KEY,
          key TEXT NOT NULL UNIQUE,
          value JSONB DEFAULT '{}'::jsonb NOT NULL,
          updated_by TEXT,
          updated_at TIMESTAMP WITHOUT TIME ZONE DEFAULT now() NOT NULL
        );
      `);

      // Seed default Digital Bookshop Marketplace categories ONLY when table is empty (NO fake products/sales!)
      const catCount = await client.query('SELECT count(*)::int AS cnt FROM marketplace_categories;');
      if ((catCount.rows[0]?.cnt ?? 0) === 0) {
        const defaultCats: Array<[string, string, string, string, number]> = [
          ['Civil Engineering Textbooks', 'civil-engineering-textbooks', 'Authoritative engineering manuals, Eurocode guides & curriculum textbooks.', 'BookOpen', 1],
          ['Digital Books & E-Books', 'digital-books', 'Downloadable technical e-books, reference handbooks, and monographs.', 'BookMarked', 2],
          ['Construction Publications', 'construction-publications', 'BOQ references, site safety manuals, and QA/QC field standards.', 'HardHat', 3],
          ['Educational Guides', 'educational-guides', 'Exam prep, academic handbooks, and professional handover manuals.', 'GraduationCap', 4],
          ['Website Templates', 'website-templates', 'Responsive corporate, construction, and enterprise website templates.', 'Globe', 5],
          ['WordPress Themes', 'wordpress-themes', 'Production-ready custom WordPress themes with clean block support.', 'Layout', 6],
          ['WordPress Plugins', 'wordpress-plugins', 'Licensed WordPress extensions, forms, calculators, and connectors.', 'Plug', 7],
          ['Visual Builder Templates', 'visual-builder-templates', 'Importable MADECC Visual Site Builder page & funnel packages.', 'Sparkles', 8],
          ['Reusable UI Components', 'reusable-components', 'Modular sections, pricing grids, hero kits, and interactive blocks.', 'Boxes', 9],
          ['Layouts & Page Sections', 'layouts-sections', 'Drop-in landing page layouts, headers, footers, and wireframes.', 'PanelTop', 10],
          ['HTML5, PHP & React Templates', 'html5-php-react-templates', 'Clean source-code kits built with HTML5, Tailwind, PHP, or React/TSX.', 'Code2', 11],
          ['Software Extensions', 'software-extensions', 'Engineering spreadsheets, CAD scripts, CLI utilities & API SDKs.', 'Cpu', 12],
          ['Digital Business Resources', 'digital-business-resources', 'Contract templates, proposal decks, SOP packs, and corporate kits.', 'Briefcase', 13],
          ['Engineering Blueprints & CAD', 'engineering-blueprints-cad', 'Standardized structural details, reinforcement schedules & drawings.', 'Compass', 14],
        ];
        for (const [name, slug, description, icon, order] of defaultCats) {
          await client.query(
            `INSERT INTO marketplace_categories (name, slug, description, icon, display_order)
             VALUES ($1, $2, $3, $4, $5) ON CONFLICT (slug) DO NOTHING`,
            [name, slug, description, icon, order]
          );
        }
      }

      // Ensure default store settings row exists (no fake data)
      await client.query(
        `INSERT INTO marketplace_store_settings (key, value, updated_by)
         VALUES ('general', $1::jsonb, 'system')
         ON CONFLICT (key) DO NOTHING`,
        [
          JSON.stringify({
            storeName: 'MADECC Group Digital Bookshop & Marketplace',
            currency: 'XAF',
            taxRatePercent: 0,
            taxLabel: 'TVA',
            defaultDownloadLimit: 5,
            supportPhone: '+237 671 063 511',
            supportWhatsapp: '237671063511',
            invoiceFooter: 'MADECC GROUP — Yaoundé, Cameroon · Official Digital Marketplace Receipt',
            autoIssueLicensesOnVerifiedPayment: true,
          }),
        ]
      );

      salesTablesEnsured = true;
      console.log('✅ [DATABASE] sales_products and Digital Bookshop Marketplace tables verified.');
    } finally {
      client.release();
    }
    } catch (err: any) {
      salesTablesEnsured = false;
      console.error('⚠️ [DATABASE ERROR] Failed verifying sales tables:', err.message);
      if (force) throw err;
    }
  };

  salesEnsureInFlight = run().finally(() => {
    salesEnsureInFlight = null;
  });

  return salesEnsureInFlight;
}
