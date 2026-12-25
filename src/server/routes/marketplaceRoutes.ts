import type express from 'express';
import crypto from 'crypto';
import { getOrInitPool } from '../../db/index.ts';
import { ensureSalesTables } from '../../db/ensureSalesTables.ts';
import { requireStaffOrAdmin, requirePrimaryAdmin, type AuthRequest } from '../../middleware/auth.ts';
import {
  generateLicenseKey,
  getPaymentProvidersStatus,
  verifyPaymentWebhookSignature,
} from '../paymentAdapters.ts';
import {
  escapeHtml,
  hasActiveDatabase,
  normalizeJsonField,
  normalizeStringArray,
  parseOptionalTimestamp,
  parsePositiveRouteId,
  parseSafeInt,
  parseSafeNumeric,
  sendPublishError,
  sendPublishSuccess,
  withSchemaSelfHeal,
} from '../publishingContract.ts';
import { ensurePublishingTables, recordPublishingOperation } from '../../db/ensurePublishingTables.ts';
import { ensureCmsTables } from '../../db/ensureCmsTables.ts';
import { sendEmail } from '../mailService.ts';
import { logAudit } from '../../lib/audit.ts';

function withMarketplaceSelfHeal<T>(operation: () => T): Promise<Awaited<T>> {
  return withSchemaSelfHeal(operation, async (force) => {
    await Promise.all([
      ensureSalesTables(force),
      ensurePublishingTables(force),
      ensureCmsTables(force),
    ]);
  });
}

const LICENCE_MAX_ACTIVATIONS: Record<string, number> = {
  NONE: 0,
  PERSONAL: 1,
  SINGLE_SITE: 1,
  MULTI_SITE: 5,
  DEVELOPER: 15,
  COMMERCIAL: 25,
  SUBSCRIPTION: 3,
};

export const DEFAULT_MARKETPLACE_CATEGORIES = [
  { id: 1, name: 'Civil Engineering Textbooks', slug: 'civil-engineering-textbooks', icon: 'BookOpen', displayOrder: 1, isActive: true },
  { id: 2, name: 'Digital Books & E-Books', slug: 'digital-books', icon: 'BookMarked', displayOrder: 2, isActive: true },
  { id: 3, name: 'Construction Publications', slug: 'construction-publications', icon: 'HardHat', displayOrder: 3, isActive: true },
  { id: 4, name: 'Educational Guides', slug: 'educational-guides', icon: 'GraduationCap', displayOrder: 4, isActive: true },
  { id: 5, name: 'Website Templates', slug: 'website-templates', icon: 'Globe', displayOrder: 5, isActive: true },
  { id: 6, name: 'WordPress Themes', slug: 'wordpress-themes', icon: 'Layout', displayOrder: 6, isActive: true },
  { id: 7, name: 'WordPress Plugins', slug: 'wordpress-plugins', icon: 'Plug', displayOrder: 7, isActive: true },
  { id: 8, name: 'Visual Builder Templates', slug: 'visual-builder-templates', icon: 'Sparkles', displayOrder: 8, isActive: true },
  { id: 9, name: 'Reusable UI Components', slug: 'reusable-components', icon: 'Boxes', displayOrder: 9, isActive: true },
  { id: 10, name: 'Layouts & Page Sections', slug: 'layouts-sections', icon: 'PanelTop', displayOrder: 10, isActive: true },
  { id: 11, name: 'HTML5, PHP & React Templates', slug: 'html5-php-react-templates', icon: 'Code2', displayOrder: 11, isActive: true },
  { id: 12, name: 'Software Extensions', slug: 'software-extensions', icon: 'Cpu', displayOrder: 12, isActive: true },
  { id: 13, name: 'Digital Business Resources', slug: 'digital-business-resources', icon: 'Briefcase', displayOrder: 13, isActive: true },
  { id: 14, name: 'Engineering Blueprints & CAD', slug: 'engineering-blueprints-cad', icon: 'Compass', displayOrder: 14, isActive: true },
];

/**
 * Generates unique licence keys & updates real `sales_count` on products
 * ONLY after an order's payment is server-verified as `VERIFIED_PAID`.
 * Idempotent: skips order items that already have generated licences.
 */
export async function issueLicensesAndCountSalesForVerifiedOrder(orderId: number): Promise<any[]> {
  const activePool = getOrInitPool();
  if (!activePool) return [];
  return withMarketplaceSelfHeal(async () => {
    const orderRes = await activePool.query('SELECT * FROM sales_orders WHERE id = $1 LIMIT 1', [orderId]);
    if (orderRes.rows.length === 0) return [];
    const order = orderRes.rows[0];
    if (order.payment_status !== 'VERIFIED_PAID') return [];

  // Assign official receipt number once
  if (!order.receipt_number) {
    const receiptNo = `RCPT-${new Date().getFullYear()}-${String(order.id).padStart(5, '0')}`;
    await activePool.query(
      `UPDATE sales_orders SET receipt_number = $1, paid_at = COALESCE(paid_at, now()) WHERE id = $2`,
      [receiptNo, order.id]
    );
  }

  const itemsRes = await activePool.query(
    `SELECT oi.*, p.licence_required, p.default_licence_type, p.title AS current_title
     FROM sales_order_items oi
     LEFT JOIN sales_products p ON p.id = oi.product_id
     WHERE oi.order_id = $1`,
    [order.id]
  );

  const issued: any[] = [];
  for (const item of itemsRes.rows) {
    // Recompute REAL verified sales count strictly from VERIFIED_PAID orders (zero faking!)
    if (item.product_id) {
      await activePool.query(
        `UPDATE sales_products
         SET sales_count = COALESCE((
           SELECT SUM(soi.quantity)::int
           FROM sales_order_items soi
           JOIN sales_orders so ON so.id = soi.order_id
           WHERE soi.product_id = $1 AND so.payment_status = 'VERIFIED_PAID' AND COALESCE(so.refund_status, 'NONE') <> 'REFUNDED'
         ), 0)
         WHERE id = $1`,
        [item.product_id]
      );
    }

    const licenceType = String(item.licence_type || item.default_licence_type || 'NONE').toUpperCase();
    const needsLicence = Boolean(item.licence_required) && licenceType !== 'NONE';
    if (!needsLicence) continue;

    // Idempotent check
    const existing = await activePool.query(
      'SELECT * FROM marketplace_licenses WHERE order_id = $1 AND order_item_id = $2',
      [order.id, item.id]
    );
    if (existing.rows.length > 0) {
      issued.push(...existing.rows);
      continue;
    }

    const qty = Math.max(1, Number(item.quantity || 1));
    const maxAct = LICENCE_MAX_ACTIVATIONS[licenceType] ?? 1;
    const expiresAt =
      licenceType === 'SUBSCRIPTION'
        ? new Date(Date.now() + 365 * 24 * 60 * 60 * 1000)
        : null;

    for (let i = 0; i < qty; i++) {
      const key = generateLicenseKey('MADECC-LIC');
      const ins = await activePool.query(
        `INSERT INTO marketplace_licenses (
          license_key, order_id, order_reference, order_item_id, product_id, product_title,
          customer_email, customer_name, licence_type, max_activations, active_domains, status, expires_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'[]'::jsonb,'ACTIVE',$11)
        RETURNING *`,
        [
          key,
          order.id,
          order.order_reference,
          item.id,
          item.product_id,
          item.product_title || item.current_title || 'Digital Product',
          order.customer_email,
          order.customer_name,
          licenceType,
          maxAct,
          expiresAt,
        ]
      );
      issued.push(ins.rows[0]);
    }
  }

    return issued;
  });
}

/**
 * Validates and computes server-authoritative coupon discount.
 */
export async function evaluateCouponCode(params: {
  code: string;
  subtotalXaf: number;
  categories?: string[];
}): Promise<{
  valid: boolean;
  code: string;
  discountAmount: number;
  message: string;
  coupon?: any;
}> {
  const cleanCode = String(params.code || '').trim().toUpperCase();
  if (!cleanCode) {
    return { valid: false, code: '', discountAmount: 0, message: 'Enter a coupon code.' };
  }
  const activePool = getOrInitPool();
  if (!activePool) {
    return { valid: false, code: cleanCode, discountAmount: 0, message: 'Database unavailable to verify coupon.' };
  }
  const res = await withMarketplaceSelfHeal(() =>
    activePool.query('SELECT * FROM marketplace_coupons WHERE UPPER(code) = $1 LIMIT 1', [cleanCode])
  );
  if (res.rows.length === 0) {
    return { valid: false, code: cleanCode, discountAmount: 0, message: `Coupon "${cleanCode}" was not found.` };
  }
  const c = res.rows[0];
  if (!c.is_active) {
    return { valid: false, code: cleanCode, discountAmount: 0, message: 'This coupon is no longer active.' };
  }
  const now = Date.now();
  if (c.starts_at && new Date(c.starts_at).getTime() > now) {
    return { valid: false, code: cleanCode, discountAmount: 0, message: 'This coupon is not active yet.' };
  }
  if (c.expires_at && new Date(c.expires_at).getTime() < now) {
    return { valid: false, code: cleanCode, discountAmount: 0, message: 'This coupon has expired.' };
  }
  if (c.max_uses && Number(c.used_count || 0) >= Number(c.max_uses)) {
    return { valid: false, code: cleanCode, discountAmount: 0, message: 'This coupon has reached its usage limit.' };
  }
  const minOrder = Number(c.min_order_xaf || 0);
  if (params.subtotalXaf < minOrder) {
    return {
      valid: false,
      code: cleanCode,
      discountAmount: 0,
      message: `Minimum order of ${minOrder.toLocaleString()} XAF required for this coupon.`,
    };
  }
  const applicable: string[] = Array.isArray(c.applicable_categories) ? c.applicable_categories : [];
  if (applicable.length > 0 && params.categories && params.categories.length > 0) {
    const allowed = new Set(applicable.map((x) => String(x).toLowerCase()));
    const matches = params.categories.some((cat) => allowed.has(String(cat).toLowerCase()));
    if (!matches) {
      return {
        valid: false,
        code: cleanCode,
        discountAmount: 0,
        message: 'This coupon does not apply to items currently in your cart.',
      };
    }
  }

  let discount = 0;
  if (String(c.discount_type).toUpperCase() === 'FIXED_XAF') {
    discount = Math.max(0, Number(c.discount_value || 0));
  } else {
    const pct = Math.min(100, Math.max(0, Number(c.discount_value || 0)));
    discount = Math.round((params.subtotalXaf * pct) / 100);
  }
  if (c.max_discount_xaf && Number(c.max_discount_xaf) > 0) {
    discount = Math.min(discount, Number(c.max_discount_xaf));
  }
  discount = Math.min(discount, params.subtotalXaf);

  return {
    valid: true,
    code: c.code,
    discountAmount: discount,
    message:
      String(c.discount_type).toUpperCase() === 'FIXED_XAF'
        ? `Coupon ${c.code} applied: -${discount.toLocaleString()} XAF`
        : `Coupon ${c.code} applied: ${c.discount_value}% off (-${discount.toLocaleString()} XAF)`,
    coupon: {
      id: c.id,
      code: c.code,
      description: c.description,
      discountType: c.discount_type,
      discountValue: c.discount_value,
    },
  };
}

export async function getMarketplaceStoreSettings(): Promise<Record<string, any>> {
  const defaults = {
    storeName: 'MADECC Group Digital Bookshop & Marketplace',
    currency: 'XAF',
    taxRatePercent: 0,
    taxLabel: 'TVA',
    defaultDownloadLimit: 5,
    supportPhone: '+237 671 063 511',
    supportWhatsapp: '237671063511',
    invoiceFooter: 'MADECC GROUP — Yaoundé, Cameroon · Official Digital Marketplace Receipt',
    autoIssueLicensesOnVerifiedPayment: true,
  };
  const activePool = getOrInitPool();
  if (!activePool) return defaults;
  try {
    const res = await withMarketplaceSelfHeal(() =>
      activePool.query(`SELECT value FROM marketplace_store_settings WHERE key = 'general' LIMIT 1`)
    );
    if (res.rows.length > 0 && res.rows[0].value && typeof res.rows[0].value === 'object') {
      return { ...defaults, ...res.rows[0].value };
    }
  } catch {
    // fallback to defaults
  }
  return defaults;
}

async function verifyScopedCustomerOrder(orderReference: string, accessToken: string) {
  const activePool = getOrInitPool();
  if (!activePool) return null;
  const ref = String(orderReference || '').trim();
  const tok = String(accessToken || '').trim();
  if (!ref || !tok) return null;
  const res = await withMarketplaceSelfHeal(() =>
    activePool.query(
      'SELECT * FROM sales_orders WHERE UPPER(order_reference) = UPPER($1) AND access_token = $2 LIMIT 1',
      [ref, tok]
    )
  );
  return res.rows[0] || null;
}

async function recalculateProductRating(productId: number) {
  const activePool = getOrInitPool();
  if (!activePool) return;
  await withMarketplaceSelfHeal(() =>
    activePool.query(
      `UPDATE sales_products
       SET rating_avg = COALESCE((
             SELECT ROUND(AVG(rating)::numeric, 2) FROM marketplace_reviews WHERE product_id = $1 AND status = 'APPROVED'
           ), 0),
           rating_count = COALESCE((
             SELECT COUNT(*)::int FROM marketplace_reviews WHERE product_id = $1 AND status = 'APPROVED'
           ), 0)
       WHERE id = $1`,
      [productId]
    )
  );
}

export function setupMarketplaceRoutes(app: express.Express) {
  // =========================================================================
  // A. PUBLIC MARKETPLACE DISCOVERY, PAYMENT PROVIDERS & COUPONS
  // =========================================================================

  app.get('/api/sales/marketplace/categories', async (_req, res) => {
    try {
      const activePool = getOrInitPool();
      if (!activePool) {
        return sendPublishSuccess(res, { categories: DEFAULT_MARKETPLACE_CATEGORIES });
      }
      const rows = await withMarketplaceSelfHeal(() =>
        activePool.query(
          `SELECT mc.*, COALESCE(pc.cnt, 0)::int AS product_count
           FROM marketplace_categories mc
           LEFT JOIN (
             SELECT category, COUNT(*)::int AS cnt FROM sales_products WHERE status = 'PUBLISHED' GROUP BY category
           ) pc ON LOWER(pc.category) = LOWER(mc.name)
           WHERE mc.is_active = TRUE
           ORDER BY mc.display_order ASC, mc.name ASC`
        )
      );
      return sendPublishSuccess(res, {
        categories: rows.rows.map((r: any) => ({
          id: r.id,
          name: r.name,
          slug: r.slug,
          description: r.description,
          icon: r.icon,
          parentSlug: r.parent_slug,
          displayOrder: r.display_order,
          productCount: r.product_count,
          isActive: r.is_active,
        })),
      });
    } catch (err: any) {
      return sendPublishError(res, err);
    }
  });

  app.get('/api/sales/payment-providers', async (_req, res) => {
    const providers = getPaymentProvidersStatus();
    const settings = await getMarketplaceStoreSettings();
    return sendPublishSuccess(res, {
      providers: providers.map(({ requiredEnvVars: _r, missingEnvVars: _m, ...pub }) => pub),
      currency: settings.currency || 'XAF',
      taxRatePercent: Number(settings.taxRatePercent || 0),
      taxLabel: settings.taxLabel || 'TVA',
    });
  });

  app.post('/api/sales/coupons/validate', async (req, res) => {
    try {
      const { code, subtotal, categories } = req.body || {};
      const result = await evaluateCouponCode({
        code: String(code || ''),
        subtotalXaf: Math.max(0, Number(subtotal || 0)),
        categories: Array.isArray(categories) ? categories : undefined,
      });
      if (!result.valid) {
        return res.status(400).json({ success: false, ...result, error: result.message });
      }
      return sendPublishSuccess(res, result);
    } catch (err: any) {
      return sendPublishError(res, err);
    }
  });

  // Public verified reviews for a product
  app.get('/api/sales/products/:id/reviews', async (req, res) => {
    try {
      const productId = parsePositiveRouteId(req.params.id);
      if (!productId) return sendPublishError(res, 'Invalid product ID.', 400);
      const activePool = getOrInitPool();
      if (!activePool) return sendPublishSuccess(res, { reviews: [], average: 0, count: 0 });
      const rows = await withMarketplaceSelfHeal(() =>
        activePool.query(
          `SELECT id, product_id, customer_name, rating, title, comment, verified_purchase, created_at
           FROM marketplace_reviews
           WHERE product_id = $1 AND status = 'APPROVED'
           ORDER BY created_at DESC LIMIT 100`,
          [productId]
        )
      );
      const count = rows.rows.length;
      const average = count > 0
        ? Number((rows.rows.reduce((s: number, r: any) => s + Number(r.rating), 0) / count).toFixed(2))
        : 0;
      return sendPublishSuccess(res, {
        reviews: rows.rows.map((r: any) => ({
          id: r.id,
          productId: r.product_id,
          customerName: r.customer_name,
          rating: Number(r.rating),
          title: r.title,
          comment: r.comment,
          verifiedPurchase: Boolean(r.verified_purchase),
          createdAt: r.created_at,
        })),
        average,
        count,
      });
    } catch (err: any) {
      return sendPublishError(res, err);
    }
  });

  // Public product changelog / version history (NEVER returns file_url!)
  app.get('/api/sales/products/:id/versions', async (req, res) => {
    try {
      const productId = parsePositiveRouteId(req.params.id);
      if (!productId) return sendPublishError(res, 'Invalid product ID.', 400);
      const activePool = getOrInitPool();
      if (!activePool) return sendPublishSuccess(res, { versions: [] });
      const rows = await withMarketplaceSelfHeal(() =>
        activePool.query(
          `SELECT id, version, release_notes, file_name, file_size_mb, file_sha256, is_latest, created_at
           FROM marketplace_product_versions
           WHERE product_id = $1
           ORDER BY created_at DESC LIMIT 30`,
          [productId]
        )
      );
      return sendPublishSuccess(res, {
        versions: rows.rows.map((r: any) => ({
          id: r.id,
          version: r.version,
          releaseNotes: r.release_notes,
          fileName: r.file_name,
          fileSizeMb: r.file_size_mb,
          fileSha256: r.file_sha256,
          isLatest: Boolean(r.is_latest),
          createdAt: r.created_at,
        })),
      });
    } catch (err: any) {
      return sendPublishError(res, err);
    }
  });

  // Submit VERIFIED purchase review (requires valid VERIFIED_PAID orderReference + accessToken!)
  app.post('/api/sales/products/:id/reviews', async (req, res) => {
    try {
      const productId = parsePositiveRouteId(req.params.id);
      if (!productId) return sendPublishError(res, 'Invalid product ID.', 400);
      if (!hasActiveDatabase()) return sendPublishError(res, 'Database unavailable.', 503);

      const { orderReference, accessToken, rating, title, comment } = req.body || {};
      const cleanRating = parseSafeInt(rating, 0) ?? 0;
      if (cleanRating < 1 || cleanRating > 5) {
        return sendPublishError(res, 'Rating must be between 1 and 5.', 400);
      }
      if (!comment || String(comment).trim().length < 8) {
        return sendPublishError(res, 'Please enter a review comment (at least 8 characters).', 400);
      }

      const order = await verifyScopedCustomerOrder(orderReference, accessToken);
      if (!order) {
        return sendPublishError(res, 'Verified order reference and access token are required to submit a review.', 403);
      }
      if (order.payment_status !== 'VERIFIED_PAID') {
        return sendPublishError(res, 'Reviews can only be submitted after payment is verified.', 403);
      }

      const activePool = getOrInitPool()!;
      const outcome = await withMarketplaceSelfHeal(async () => {
        const purchased = await activePool.query(
          'SELECT id FROM sales_order_items WHERE order_id = $1 AND product_id = $2 LIMIT 1',
          [order.id, productId]
        );
        if (purchased.rows.length === 0) {
          return { errorStatus: 403, errorMessage: 'This order does not contain the selected product.' };
        }

        const dup = await activePool.query(
          'SELECT id FROM marketplace_reviews WHERE product_id = $1 AND order_id = $2 LIMIT 1',
          [productId, order.id]
        );
        if (dup.rows.length > 0) {
          return { errorStatus: 409, errorMessage: 'You have already submitted a review for this product from this order.' };
        }

        const ins = await activePool.query(
          `INSERT INTO marketplace_reviews (
            product_id, order_id, order_reference, customer_name, customer_email,
            rating, title, comment, verified_purchase, status
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,TRUE,'PENDING')
          RETURNING id, rating, title, comment, status, verified_purchase, created_at`,
          [
            productId,
            order.id,
            order.order_reference,
            order.customer_name,
            order.customer_email,
            cleanRating,
            title ? String(title).trim().slice(0, 120) : null,
            String(comment).trim().slice(0, 1500),
          ]
        );
        return { review: ins.rows[0] };
      });

      if (outcome.errorStatus) {
        return sendPublishError(res, outcome.errorMessage!, outcome.errorStatus);
      }

      return sendPublishSuccess(
        res,
        {
          review: outcome.review,
          message: 'Thank you! Your verified buyer review has been submitted for moderation.',
        },
        201
      );
    } catch (err: any) {
      return sendPublishError(res, err);
    }
  });

  // =========================================================================
  // B. PUBLIC & API PRODUCT LICENCE VALIDATION / DOMAIN ACTIVATION
  // =========================================================================

  app.post('/api/sales/licenses/validate', async (req, res) => {
    try {
      const key = String(req.body?.licenseKey || '').trim().toUpperCase();
      const domain = String(req.body?.domain || '').trim().toLowerCase().replace(/^https?:\/\//, '').split('/')[0];
      if (!key) return sendPublishError(res, 'licenseKey is required.', 400);
      const activePool = getOrInitPool();
      if (!activePool) return sendPublishError(res, 'Database unavailable.', 503);

      const outcome = await withMarketplaceSelfHeal(async () => {
        const rows = await activePool.query(
          'SELECT * FROM marketplace_licenses WHERE UPPER(license_key) = $1 LIMIT 1',
          [key]
        );
        if (rows.rows.length === 0) {
          return { notFound: true as const };
        }
        const lic = rows.rows[0];
        const isExpired = lic.expires_at && new Date(lic.expires_at).getTime() < Date.now();
        const effectiveStatus = isExpired && lic.status === 'ACTIVE' ? 'EXPIRED' : lic.status;
        const domains: string[] = Array.isArray(lic.active_domains) ? lic.active_domains : [];

        await activePool.query(
          'UPDATE marketplace_licenses SET last_validated_at = now(), status = $1 WHERE id = $2',
          [effectiveStatus, lic.id]
        );

        const valid = effectiveStatus === 'ACTIVE' && (!domain || domains.includes(domain));
        return {
          notFound: false as const,
          payload: {
            valid,
            status: effectiveStatus,
            licenceType: lic.licence_type,
            productId: lic.product_id,
            productTitle: lic.product_title,
            maxActivations: lic.max_activations,
            activationsUsed: domains.length,
            domainActivated: domain ? domains.includes(domain) : undefined,
            expiresAt: lic.expires_at,
          },
        };
      });

      if (outcome.notFound) {
        return res.status(404).json({ success: false, valid: false, code: 'LICENSE_NOT_FOUND', error: 'Licence key not found.' });
      }
      return sendPublishSuccess(res, outcome.payload!);
    } catch (err: any) {
      return sendPublishError(res, err);
    }
  });

  app.post('/api/sales/licenses/activate', async (req, res) => {
    try {
      const key = String(req.body?.licenseKey || '').trim().toUpperCase();
      const rawDomain = String(req.body?.domain || '').trim().toLowerCase();
      const domain = rawDomain.replace(/^https?:\/\//, '').split('/')[0].replace(/[^a-z0-9.:-]/g, '');
      const orderReference = String(req.body?.orderReference || '').trim();
      const accessToken = String(req.body?.accessToken || '').trim();

      if (!key || !domain || domain.length < 3) {
        return sendPublishError(res, 'Valid licenseKey and domain are required.', 400);
      }
      const activePool = getOrInitPool();
      if (!activePool) return sendPublishError(res, 'Database unavailable.', 503);

      const scopedOrder =
        orderReference || accessToken ? await verifyScopedCustomerOrder(orderReference, accessToken) : null;

      const outcome = await withMarketplaceSelfHeal(async () => {
        const rows = await activePool.query(
          'SELECT * FROM marketplace_licenses WHERE UPPER(license_key) = $1 LIMIT 1',
          [key]
        );
        if (rows.rows.length === 0) return { errorStatus: 404, errorMessage: 'Licence key not found.' };
        const lic = rows.rows[0];

        if (orderReference || accessToken) {
          if (!scopedOrder || scopedOrder.id !== lic.order_id) {
            return { errorStatus: 403, errorMessage: 'Licence key does not belong to the verified order.' };
          }
        }
        if (lic.status !== 'ACTIVE') {
          return { errorStatus: 403, errorMessage: `Licence is ${lic.status} and cannot be activated.` };
        }
        if (lic.expires_at && new Date(lic.expires_at).getTime() < Date.now()) {
          await activePool.query(`UPDATE marketplace_licenses SET status = 'EXPIRED' WHERE id = $1`, [lic.id]);
          return { errorStatus: 403, errorMessage: 'Licence has expired.' };
        }

        const domains: string[] = Array.isArray(lic.active_domains) ? [...lic.active_domains] : [];
        if (!domains.includes(domain)) {
          if (domains.length >= Number(lic.max_activations || 1)) {
            return {
              errorStatus: 409,
              errorMessage: `Activation limit reached (${domains.length}/${lic.max_activations}). Deactivate an existing domain first.`,
            };
          }
          domains.push(domain);
          await activePool.query(
            `UPDATE marketplace_licenses SET active_domains = $1::jsonb, last_validated_at = now(), updated_at = now() WHERE id = $2`,
            [JSON.stringify(domains), lic.id]
          );
        }

        return {
          payload: {
            message: `Domain "${domain}" activated successfully.`,
            activeDomains: domains,
            activationsUsed: domains.length,
            maxActivations: lic.max_activations,
          },
        };
      });

      if (outcome.errorStatus) {
        return sendPublishError(res, outcome.errorMessage!, outcome.errorStatus);
      }
      return sendPublishSuccess(res, outcome.payload!);
    } catch (err: any) {
      return sendPublishError(res, err);
    }
  });

  app.post('/api/sales/licenses/deactivate', async (req, res) => {
    try {
      const key = String(req.body?.licenseKey || '').trim().toUpperCase();
      const domain = String(req.body?.domain || '').trim().toLowerCase().replace(/^https?:\/\//, '').split('/')[0];
      const order = await verifyScopedCustomerOrder(req.body?.orderReference, req.body?.accessToken);
      if (!order) {
        return sendPublishError(res, 'Verified orderReference and accessToken are required to deactivate a domain.', 403);
      }
      const activePool = getOrInitPool()!;
      const outcome = await withMarketplaceSelfHeal(async () => {
        const rows = await activePool.query(
          'SELECT * FROM marketplace_licenses WHERE UPPER(license_key) = $1 AND order_id = $2 LIMIT 1',
          [key, order.id]
        );
        if (rows.rows.length === 0) return { errorStatus: 404, errorMessage: 'Licence not found for this order.' };
        const domains = (Array.isArray(rows.rows[0].active_domains) ? rows.rows[0].active_domains : []).filter(
          (d: string) => d.toLowerCase() !== domain
        );
        await activePool.query(
          `UPDATE marketplace_licenses SET active_domains = $1::jsonb, updated_at = now() WHERE id = $2`,
          [JSON.stringify(domains), rows.rows[0].id]
        );
        return {
          payload: {
            message: `Domain "${domain}" deactivated.`,
            activeDomains: domains,
          },
        };
      });
      if (outcome.errorStatus) {
        return sendPublishError(res, outcome.errorMessage!, outcome.errorStatus);
      }
      return sendPublishSuccess(res, outcome.payload!);
    } catch (err: any) {
      return sendPublishError(res, err);
    }
  });

  // =========================================================================
  // C. SCOPED CUSTOMER PORTAL (ORDER + RECEIPT + LICENCES + SUPPORT + REFUNDS)
  // =========================================================================

  app.get('/api/sales/customer/portal', async (req, res) => {
    try {
      const orderRef = String(req.query.order || req.query.orderReference || '').trim();
      const token = String(req.query.token || req.query.accessToken || '').trim();
      if (!orderRef || !token) {
        return sendPublishError(res, 'Order reference and secure access token are required.', 400);
      }
      const order = await verifyScopedCustomerOrder(orderRef, token);
      if (!order) {
        return sendPublishError(res, 'Invalid order reference or access token.', 404);
      }

      const activePool = getOrInitPool()!;
      const [itemsRes, licensesRes, ticketsRes, refundsRes, paymentsRes, versionsRes] = await withMarketplaceSelfHeal(() =>
        Promise.all([
          activePool.query(
            `SELECT oi.id, oi.product_id, oi.product_title, oi.product_sku, oi.product_format,
                    oi.unit_price, oi.quantity, oi.total_price, oi.download_count, oi.last_downloaded_at,
                    oi.licence_type, COALESCE(oi.download_limit, p.download_limit, 5) AS download_limit,
                    p.version AS latest_version, p.file_sha256, p.cover_image, p.digital_file_name, p.digital_file_size_mb
             FROM sales_order_items oi
             LEFT JOIN sales_products p ON p.id = oi.product_id
             WHERE oi.order_id = $1`,
            [order.id]
          ),
          activePool.query(
            `SELECT id, license_key, product_id, product_title, licence_type, max_activations, active_domains, status, expires_at, created_at
             FROM marketplace_licenses WHERE order_id = $1 ORDER BY id ASC`,
            [order.id]
          ),
          activePool.query(
            `SELECT id, ticket_ref, product_id, subject, message, status, admin_reply, replied_at, created_at
             FROM marketplace_support_tickets WHERE UPPER(order_reference) = UPPER($1) ORDER BY created_at DESC`,
            [order.order_reference]
          ),
          activePool.query(
            `SELECT id, amount_xaf, reason, status, admin_notes, resolved_at, created_at
             FROM marketplace_refund_requests WHERE order_id = $1 ORDER BY created_at DESC`,
            [order.id]
          ),
          activePool.query(
            `SELECT id, amount, currency, payment_method, transaction_reference, status, rejection_reason, verified_at, created_at
             FROM sales_payments WHERE order_id = $1 ORDER BY created_at DESC`,
            [order.id]
          ),
          activePool.query(
            `SELECT v.id, v.product_id, v.version, v.release_notes, v.file_name, v.file_size_mb, v.created_at
             FROM marketplace_product_versions v
             WHERE v.product_id IN (SELECT product_id FROM sales_order_items WHERE order_id = $1 AND product_id IS NOT NULL)
             ORDER BY v.created_at DESC LIMIT 20`,
            [order.id]
          ),
        ])
      );

      return sendPublishSuccess(res, {
        order: {
          id: order.id,
          orderReference: order.order_reference,
          receiptNumber: order.receipt_number || `RCPT-${order.id}`,
          customerName: order.customer_name,
          customerEmail: order.customer_email,
          customerPhone: order.customer_phone,
          deliveryMethod: order.delivery_method,
          subtotal: order.subtotal,
          couponCode: order.coupon_code || null,
          discountAmount: Number(order.discount_amount || 0),
          deliveryFee: order.delivery_fee,
          taxAmount: order.tax_amount,
          grandTotal: order.grand_total,
          currency: order.currency,
          orderStatus: order.order_status,
          paymentStatus: order.payment_status,
          paymentMethod: order.payment_method,
          refundStatus: order.refund_status || 'NONE',
          paidAt: order.paid_at,
          createdAt: order.created_at,
        },
        items: itemsRes.rows,
        licenses: licensesRes.rows,
        supportTickets: ticketsRes.rows,
        refundRequests: refundsRes.rows,
        payments: paymentsRes.rows,
        availableUpdates: order.payment_status === 'VERIFIED_PAID' ? versionsRes.rows : [],
      });
    } catch (err: any) {
      return sendPublishError(res, err);
    }
  });

  app.post('/api/sales/support-tickets', async (req, res) => {
    try {
      const { orderReference, accessToken, productId, subject, message } = req.body || {};
      const order = await verifyScopedCustomerOrder(orderReference, accessToken);
      if (!order) {
        return sendPublishError(res, 'Valid orderReference and accessToken are required.', 403);
      }
      if (!subject?.trim() || !message?.trim()) {
        return sendPublishError(res, 'Subject and message are required.', 400);
      }
      const activePool = getOrInitPool()!;
      const ticketRef = `SUP-${Date.now().toString(36).toUpperCase().slice(-6)}`;
      const ins = await withMarketplaceSelfHeal(() =>
        activePool.query(
          `INSERT INTO marketplace_support_tickets (
            ticket_ref, order_reference, product_id, customer_name, customer_email, subject, message, status
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,'OPEN')
          RETURNING *`,
          [
            ticketRef,
            order.order_reference,
            parseSafeInt(productId, null),
            order.customer_name,
            order.customer_email,
            String(subject).trim().slice(0, 160),
            String(message).trim().slice(0, 3000),
          ]
        )
      );
      return sendPublishSuccess(res, { ticket: ins.rows[0], message: `Support ticket ${ticketRef} opened.` }, 201);
    } catch (err: any) {
      return sendPublishError(res, err);
    }
  });

  app.post('/api/sales/refund-requests', async (req, res) => {
    try {
      const { orderReference, accessToken, reason } = req.body || {};
      const order = await verifyScopedCustomerOrder(orderReference, accessToken);
      if (!order) {
        return sendPublishError(res, 'Valid orderReference and accessToken are required.', 403);
      }
      if (order.payment_status !== 'VERIFIED_PAID') {
        return sendPublishError(res, 'Refund requests apply only to verified paid orders.', 400);
      }
      if (!reason || String(reason).trim().length < 10) {
        return sendPublishError(res, 'Please provide a clear refund reason (at least 10 characters).', 400);
      }
      const activePool = getOrInitPool()!;
      const outcome = await withMarketplaceSelfHeal(async () => {
        const openDup = await activePool.query(
          `SELECT id FROM marketplace_refund_requests WHERE order_id = $1 AND status IN ('OPEN','UNDER_REVIEW') LIMIT 1`,
          [order.id]
        );
        if (openDup.rows.length > 0) {
          return { conflict: true as const };
        }
        const ins = await activePool.query(
          `INSERT INTO marketplace_refund_requests (
            order_id, order_reference, customer_email, customer_name, amount_xaf, reason, status
          ) VALUES ($1,$2,$3,$4,$5,$6,'OPEN')
          RETURNING *`,
          [
            order.id,
            order.order_reference,
            order.customer_email,
            order.customer_name,
            order.grand_total,
            String(reason).trim().slice(0, 2000),
          ]
        );
        await activePool.query(`UPDATE sales_orders SET refund_status = 'REQUESTED' WHERE id = $1`, [order.id]);
        return { conflict: false as const, refund: ins.rows[0] };
      });
      if (outcome.conflict) {
        return sendPublishError(res, 'A refund request for this order is already open.', 409);
      }
      return sendPublishSuccess(res, { refund: outcome.refund, message: 'Refund request submitted for finance review.' }, 201);
    } catch (err: any) {
      return sendPublishError(res, err);
    }
  });

  // =========================================================================
  // D. IDEMPOTENT SIGNED PAYMENT WEBHOOK ENDPOINT
  // =========================================================================

  app.post('/api/webhooks/marketplace/:provider', async (req: any, res) => {
    const provider = String(req.params.provider || '').toUpperCase().replace(/[^A-Z0-9_]/g, '');
    const rawBody = typeof req.rawBody === 'string' ? req.rawBody : JSON.stringify(req.body || {});
    const verification = verifyPaymentWebhookSignature({
      provider,
      rawBody,
      headers: req.headers,
    });

    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const eventId = String(
      body.id || body.event_id || body.data?.id || crypto.createHash('sha256').update(`${provider}:${rawBody}`).digest('hex').slice(0, 32)
    );
    const eventType = String(body.type || body.event || 'payment.update');
    const orderRef = String(
      body.data?.tx_ref || body.data?.object?.metadata?.orderReference || body.orderReference || ''
    ).trim();

    if (!verification.valid) {
      return res.status(401).json({
        success: false,
        code: 'INVALID_WEBHOOK_SIGNATURE',
        error: verification.reason,
        timestamp: new Date().toISOString(),
      });
    }

    const activePool = getOrInitPool();
    if (!activePool) {
      return sendPublishError(res, 'Database unavailable to process verified webhook.', 503);
    }

    try {
      const outcome = await withMarketplaceSelfHeal(async () => {
        // Idempotency guard: unique event_id prevents double-crediting on webhook retries
        const dup = await activePool.query(
          'SELECT id, status FROM marketplace_webhook_events WHERE event_id = $1 LIMIT 1',
          [eventId]
        );
        if (dup.rows.length > 0) {
          return { deduplicated: true as const, status: dup.rows[0].status };
        }

        await activePool.query(
          `INSERT INTO marketplace_webhook_events (provider, event_id, event_type, order_reference, signature_valid, status, payload_summary)
           VALUES ($1,$2,$3,$4,TRUE,'PROCESSING',$5::jsonb)`,
          [provider, eventId, eventType, orderRef || null, JSON.stringify({ eventType, orderRef })]
        );

        const isPaidEvent =
          (provider === 'FLUTTERWAVE' && body.event === 'charge.completed' && body.data?.status === 'successful') ||
          (provider === 'STRIPE' && (body.type === 'checkout.session.completed' || body.type === 'payment_intent.succeeded')) ||
          ((provider === 'MTN_MOMO' || provider === 'ORANGE_MONEY' || provider === 'PAYPAL') &&
            String(body.status || '').toUpperCase() === 'PAID');

        let unlocked = false;
        let verifiedOrderId: number | null = null;
        if (isPaidEvent && orderRef) {
          const orderRes = await activePool.query(
            'SELECT * FROM sales_orders WHERE UPPER(order_reference) = UPPER($1) LIMIT 1',
            [orderRef]
          );
          if (orderRes.rows.length > 0) {
            const order = orderRes.rows[0];
            const paidAmount = Number(
              body.data?.amount ?? (body.data?.object?.amount_total ? body.data.object.amount_total : body.amount ?? 0)
            );
            // Amount verification: never unlock if paid amount is less than server grand_total!
            if (paidAmount >= Number(order.grand_total)) {
              await activePool.query(
                `UPDATE sales_orders
                 SET payment_status = 'VERIFIED_PAID',
                     order_status = CASE WHEN delivery_method = 'DIGITAL_DOWNLOAD' THEN 'COMPLETED' ELSE 'PROCESSING' END,
                     payment_provider = $1,
                     provider_reference = $2,
                     paid_at = COALESCE(paid_at, now()),
                     updated_at = now()
                 WHERE id = $3`,
                [provider, eventId, order.id]
              );
              verifiedOrderId = order.id;
              unlocked = true;
            }
          }
        }

        await activePool.query(
          `UPDATE marketplace_webhook_events SET status = $1, processed_at = now() WHERE event_id = $2`,
          [unlocked ? 'PROCESSED_PAID' : 'PROCESSED_NOOP', eventId]
        );

        return { deduplicated: false as const, unlocked, verifiedOrderId };
      });

      if (outcome.deduplicated) {
        return sendPublishSuccess(res, { deduplicated: true, eventId, status: outcome.status });
      }
      if (outcome.verifiedOrderId) {
        await issueLicensesAndCountSalesForVerifiedOrder(outcome.verifiedOrderId);
      }

      return sendPublishSuccess(res, { eventId, unlocked: outcome.unlocked });
    } catch (err: any) {
      return sendPublishError(res, err);
    }
  });

  // =========================================================================
  // E. ADMIN MARKETPLACE MANAGEMENT MODULES (ALL SERVER-SIDE RBAC GUARDED)
  // =========================================================================

  // Real Revenue & Sales Analytics (strictly computed from VERIFIED_PAID orders — ZERO fake numbers!)
  app.get('/api/admin/marketplace/analytics', requireStaffOrAdmin, async (_req: AuthRequest, res) => {
    try {
      const providers = getPaymentProvidersStatus();
      const settings = await getMarketplaceStoreSettings();
      const activePool = getOrInitPool();
      if (!activePool) {
        return sendPublishSuccess(res, {
          dbConnected: false,
          summary: {
            totalRevenueXaf: 0,
            verifiedOrdersCount: 0,
            pendingOrdersCount: 0,
            totalDiscountsXaf: 0,
            totalTaxXaf: 0,
            publishedProductsCount: 0,
            draftProductsCount: 0,
            activeLicensesCount: 0,
            totalDownloadsCount: 0,
            pendingReviewsCount: 0,
            openRefundsCount: 0,
            openTicketsCount: 0,
            uniqueCustomersCount: 0,
          },
          topProducts: [],
          revenueByCategory: [],
          paymentProviders: providers,
          storeSettings: settings,
        });
      }

      const [
        revRes,
        prodRes,
        licRes,
        dlRes,
        reviewRes,
        refundRes,
        ticketRes,
        topProdRes,
        catRevRes,
      ] = await withMarketplaceSelfHeal(() =>
        Promise.all([
          activePool.query(`
            SELECT
              COALESCE(SUM(CASE WHEN payment_status = 'VERIFIED_PAID' AND COALESCE(refund_status,'NONE') <> 'REFUNDED' THEN grand_total ELSE 0 END), 0)::bigint AS revenue,
              COALESCE(SUM(CASE WHEN payment_status = 'VERIFIED_PAID' THEN COALESCE(discount_amount,0) ELSE 0 END), 0)::bigint AS discounts,
              COALESCE(SUM(CASE WHEN payment_status = 'VERIFIED_PAID' THEN COALESCE(tax_amount,0) ELSE 0 END), 0)::bigint AS taxes,
              COUNT(*) FILTER (WHERE payment_status = 'VERIFIED_PAID')::int AS paid_orders,
              COUNT(*) FILTER (WHERE payment_status IN ('UNPAID','AWAITING_VERIFICATION'))::int AS pending_orders,
              COUNT(DISTINCT LOWER(customer_email)) FILTER (WHERE payment_status = 'VERIFIED_PAID')::int AS unique_customers
            FROM sales_orders
          `),
          activePool.query(`
            SELECT
              COUNT(*) FILTER (WHERE status = 'PUBLISHED')::int AS published,
              COUNT(*) FILTER (WHERE status <> 'PUBLISHED')::int AS drafts
            FROM sales_products
          `),
          activePool.query(`SELECT COUNT(*) FILTER (WHERE status = 'ACTIVE')::int AS active FROM marketplace_licenses`),
          activePool.query(`SELECT COUNT(*)::int AS total FROM sales_download_logs`),
          activePool.query(`SELECT COUNT(*) FILTER (WHERE status = 'PENDING')::int AS pending FROM marketplace_reviews`),
          activePool.query(`SELECT COUNT(*) FILTER (WHERE status IN ('OPEN','UNDER_REVIEW'))::int AS open_cnt FROM marketplace_refund_requests`),
          activePool.query(`SELECT COUNT(*) FILTER (WHERE status IN ('OPEN','IN_PROGRESS'))::int AS open_cnt FROM marketplace_support_tickets`),
          activePool.query(`
            SELECT oi.product_id, oi.product_title, SUM(oi.quantity)::int AS units_sold, SUM(oi.total_price)::bigint AS revenue_xaf
            FROM sales_order_items oi
            JOIN sales_orders so ON so.id = oi.order_id
            WHERE so.payment_status = 'VERIFIED_PAID' AND COALESCE(so.refund_status,'NONE') <> 'REFUNDED'
            GROUP BY oi.product_id, oi.product_title
            ORDER BY revenue_xaf DESC LIMIT 10
          `),
          activePool.query(`
            SELECT COALESCE(p.category, 'Uncategorized') AS category, SUM(oi.quantity)::int AS units_sold, SUM(oi.total_price)::bigint AS revenue_xaf
            FROM sales_order_items oi
            JOIN sales_orders so ON so.id = oi.order_id
            LEFT JOIN sales_products p ON p.id = oi.product_id
            WHERE so.payment_status = 'VERIFIED_PAID' AND COALESCE(so.refund_status,'NONE') <> 'REFUNDED'
            GROUP BY COALESCE(p.category, 'Uncategorized')
            ORDER BY revenue_xaf DESC
          `),
        ])
      );

      const r = revRes.rows[0] || {};
      return sendPublishSuccess(res, {
        dbConnected: true,
        summary: {
          totalRevenueXaf: Number(r.revenue || 0),
          verifiedOrdersCount: Number(r.paid_orders || 0),
          pendingOrdersCount: Number(r.pending_orders || 0),
          totalDiscountsXaf: Number(r.discounts || 0),
          totalTaxXaf: Number(r.taxes || 0),
          publishedProductsCount: Number(prodRes.rows[0]?.published || 0),
          draftProductsCount: Number(prodRes.rows[0]?.drafts || 0),
          activeLicensesCount: Number(licRes.rows[0]?.active || 0),
          totalDownloadsCount: Number(dlRes.rows[0]?.total || 0),
          pendingReviewsCount: Number(reviewRes.rows[0]?.pending || 0),
          openRefundsCount: Number(refundRes.rows[0]?.open_cnt || 0),
          openTicketsCount: Number(ticketRes.rows[0]?.open_cnt || 0),
          uniqueCustomersCount: Number(r.unique_customers || 0),
        },
        topProducts: topProdRes.rows,
        revenueByCategory: catRevRes.rows,
        paymentProviders: providers,
        storeSettings: settings,
      });
    } catch (err: any) {
      return sendPublishError(res, err);
    }
  });

  // Categories CRUD
  app.get('/api/admin/marketplace/categories', requireStaffOrAdmin, async (_req, res) => {
    try {
      const activePool = getOrInitPool();
      if (!activePool) return sendPublishSuccess(res, { categories: DEFAULT_MARKETPLACE_CATEGORIES });
      const rows = await withMarketplaceSelfHeal(() =>
        activePool.query('SELECT * FROM marketplace_categories ORDER BY display_order ASC, name ASC')
      );
      return sendPublishSuccess(res, { categories: rows.rows });
    } catch (err: any) {
      return sendPublishError(res, err);
    }
  });

  app.post('/api/admin/marketplace/categories', requireStaffOrAdmin, async (req: AuthRequest, res) => {
    try {
      const activePool = getOrInitPool();
      if (!activePool) return sendPublishError(res, 'Database unavailable.', 503);
      const { name, description, icon, displayOrder, isActive } = req.body || {};
      if (!name?.trim()) return sendPublishError(res, 'Category name is required.', 400);
      const slug = String(req.body?.slug || name)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '');
      const ins = await withMarketplaceSelfHeal(() =>
        activePool.query(
          `INSERT INTO marketplace_categories (name, slug, description, icon, display_order, is_active)
           VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
          [
            String(name).trim(),
            slug,
            description ? String(description).trim() : null,
            icon || 'BookOpen',
            parseSafeInt(displayOrder, 15) ?? 15,
            isActive !== false,
          ]
        )
      );
      return sendPublishSuccess(res, { category: ins.rows[0] }, 201);
    } catch (err: any) {
      return sendPublishError(res, err);
    }
  });

  app.delete('/api/admin/marketplace/categories/:id', requireStaffOrAdmin, async (req, res) => {
    try {
      const id = parsePositiveRouteId(req.params.id);
      if (!id) return sendPublishError(res, 'Invalid category ID.', 400);
      const activePool = getOrInitPool();
      if (!activePool) return sendPublishError(res, 'Database unavailable.', 503);
      await withMarketplaceSelfHeal(() =>
        activePool.query('DELETE FROM marketplace_categories WHERE id = $1', [id])
      );
      return sendPublishSuccess(res, { deletedId: id });
    } catch (err: any) {
      return sendPublishError(res, err);
    }
  });

  // Coupons CRUD
  app.get('/api/admin/marketplace/coupons', requireStaffOrAdmin, async (_req, res) => {
    try {
      const activePool = getOrInitPool();
      if (!activePool) return sendPublishSuccess(res, { coupons: [] });
      const rows = await withMarketplaceSelfHeal(() =>
        activePool.query('SELECT * FROM marketplace_coupons ORDER BY created_at DESC')
      );
      return sendPublishSuccess(res, { coupons: rows.rows });
    } catch (err: any) {
      return sendPublishError(res, err);
    }
  });

  app.post('/api/admin/marketplace/coupons', requireStaffOrAdmin, async (req: AuthRequest, res) => {
    try {
      const activePool = getOrInitPool();
      if (!activePool) return sendPublishError(res, 'Database unavailable.', 503);
      const b = req.body || {};
      const code = String(b.code || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
      if (!code || code.length < 3) return sendPublishError(res, 'Coupon code (min 3 alphanumeric chars) is required.', 400);
      const discountType = String(b.discountType || 'PERCENT').toUpperCase() === 'FIXED_XAF' ? 'FIXED_XAF' : 'PERCENT';
      const discountValue = parseSafeInt(b.discountValue, 0) ?? 0;
      if (discountValue <= 0 || (discountType === 'PERCENT' && discountValue > 100)) {
        return sendPublishError(res, 'Invalid discount value.', 400);
      }
      const ins = await withMarketplaceSelfHeal(() =>
        activePool.query(
          `INSERT INTO marketplace_coupons (
            code, description, discount_type, discount_value, min_order_xaf, max_discount_xaf,
            max_uses, starts_at, expires_at, applicable_categories, is_active, created_by
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11,$12) RETURNING *`,
          [
            code,
            b.description ? String(b.description).trim() : null,
            discountType,
            discountValue,
            parseSafeInt(b.minOrderXaf, 0) ?? 0,
            parseSafeInt(b.maxDiscountXaf, null),
            parseSafeInt(b.maxUses, null),
            parseOptionalTimestamp(b.startsAt),
            parseOptionalTimestamp(b.expiresAt),
            JSON.stringify(normalizeStringArray(b.applicableCategories)),
            b.isActive !== false,
            req.dbUser?.email || 'Admin',
          ]
        )
      );
      return sendPublishSuccess(res, { coupon: ins.rows[0] }, 201);
    } catch (err: any) {
      return sendPublishError(res, err);
    }
  });

  app.patch('/api/admin/marketplace/coupons/:id', requireStaffOrAdmin, async (req, res) => {
    try {
      const id = parsePositiveRouteId(req.params.id);
      if (!id) return sendPublishError(res, 'Invalid coupon ID.', 400);
      const activePool = getOrInitPool();
      if (!activePool) return sendPublishError(res, 'Database unavailable.', 503);
      const isActive = Boolean(req.body?.isActive);
      const upd = await withMarketplaceSelfHeal(() =>
        activePool.query(
          'UPDATE marketplace_coupons SET is_active = $1 WHERE id = $2 RETURNING *',
          [isActive, id]
        )
      );
      if (upd.rows.length === 0) return sendPublishError(res, 'Coupon not found.', 404);
      return sendPublishSuccess(res, { coupon: upd.rows[0] });
    } catch (err: any) {
      return sendPublishError(res, err);
    }
  });

  app.delete('/api/admin/marketplace/coupons/:id', requireStaffOrAdmin, async (req, res) => {
    try {
      const id = parsePositiveRouteId(req.params.id);
      if (!id) return sendPublishError(res, 'Invalid coupon ID.', 400);
      const activePool = getOrInitPool();
      if (!activePool) return sendPublishError(res, 'Database unavailable.', 503);
      await withMarketplaceSelfHeal(() =>
        activePool.query('DELETE FROM marketplace_coupons WHERE id = $1', [id])
      );
      return sendPublishSuccess(res, { deletedId: id });
    } catch (err: any) {
      return sendPublishError(res, err);
    }
  });

  // Licences Admin Management
  app.get('/api/admin/marketplace/licenses', requireStaffOrAdmin, async (_req, res) => {
    try {
      const activePool = getOrInitPool();
      if (!activePool) return sendPublishSuccess(res, { licenses: [] });
      const rows = await withMarketplaceSelfHeal(() =>
        activePool.query('SELECT * FROM marketplace_licenses ORDER BY created_at DESC LIMIT 200')
      );
      return sendPublishSuccess(res, { licenses: rows.rows });
    } catch (err: any) {
      return sendPublishError(res, err);
    }
  });

  app.patch('/api/admin/marketplace/licenses/:id', requireStaffOrAdmin, async (req: AuthRequest, res) => {
    try {
      const id = parsePositiveRouteId(req.params.id);
      if (!id) return sendPublishError(res, 'Invalid licence ID.', 400);
      const activePool = getOrInitPool();
      if (!activePool) return sendPublishError(res, 'Database unavailable.', 503);
      const { status, maxActivations, expiresAt, clearDomains, notes } = req.body || {};
      const safeStatus = ['ACTIVE', 'SUSPENDED', 'REVOKED', 'EXPIRED'].includes(String(status || '').toUpperCase())
        ? String(status).toUpperCase()
        : null;
      const upd = await withMarketplaceSelfHeal(() =>
        activePool.query(
          `UPDATE marketplace_licenses
           SET status = COALESCE($1, status),
               max_activations = COALESCE($2, max_activations),
               expires_at = CASE WHEN $3::boolean THEN $4::timestamp ELSE expires_at END,
               active_domains = CASE WHEN $5::boolean THEN '[]'::jsonb ELSE active_domains END,
               notes = COALESCE($6, notes),
               updated_at = now()
           WHERE id = $7 RETURNING *`,
          [
            safeStatus,
            maxActivations !== undefined ? parseSafeInt(maxActivations, 1) : null,
            expiresAt !== undefined,
            parseOptionalTimestamp(expiresAt),
            Boolean(clearDomains),
            notes !== undefined ? String(notes) : null,
            id,
          ]
        )
      );
      if (upd.rows.length === 0) return sendPublishError(res, 'Licence not found.', 404);
      await logAudit(req.dbUser?.uid || 'admin', req.dbUser?.email || 'Admin', 'UPDATE_LICENSE', `Updated licence #${id} (${safeStatus || 'fields'})`).catch(() => {});
      return sendPublishSuccess(res, { license: upd.rows[0] });
    } catch (err: any) {
      return sendPublishError(res, err);
    }
  });

  // Product Versions (Release Update + optional file swap)
  app.post('/api/admin/marketplace/products/:id/versions', requireStaffOrAdmin, async (req: AuthRequest, res) => {
    try {
      const productId = parsePositiveRouteId(req.params.id);
      if (!productId) return sendPublishError(res, 'Invalid product ID.', 400);
      const activePool = getOrInitPool();
      if (!activePool) return sendPublishError(res, 'Database unavailable.', 503);

      const { version, releaseNotes, fileUrl, fileName, fileSizeMb, fileSha256 } = req.body || {};
      if (!version?.trim()) return sendPublishError(res, 'Version string (e.g. 1.2.0) is required.', 400);

      const ins = await withMarketplaceSelfHeal(async () => {
        await activePool.query('UPDATE marketplace_product_versions SET is_latest = FALSE WHERE product_id = $1', [productId]);
        const inserted = await activePool.query(
          `INSERT INTO marketplace_product_versions (
            product_id, version, release_notes, file_url, file_name, file_size_mb, file_sha256, is_latest, released_by
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,TRUE,$8) RETURNING *`,
          [
            productId,
            String(version).trim(),
            releaseNotes ? String(releaseNotes).trim() : null,
            fileUrl ? String(fileUrl).trim() : null,
            fileName ? String(fileName).trim() : null,
            parseSafeNumeric(fileSizeMb, null),
            fileSha256 ? String(fileSha256).trim() : null,
            req.dbUser?.email || 'Admin',
          ]
        );

        await activePool.query(
          `UPDATE sales_products
           SET version = $1,
               changelog = COALESCE($2, changelog),
               digital_file_url = COALESCE($3, digital_file_url),
               digital_file_name = COALESCE($4, digital_file_name),
               digital_file_size_mb = COALESCE($5, digital_file_size_mb),
               file_sha256 = COALESCE($6, file_sha256),
               updated_at = now()
           WHERE id = $7`,
          [
            String(version).trim(),
            releaseNotes ? String(releaseNotes).trim() : null,
            fileUrl ? String(fileUrl).trim() : null,
            fileName ? String(fileName).trim() : null,
            parseSafeNumeric(fileSizeMb, null),
            fileSha256 ? String(fileSha256).trim() : null,
            productId,
          ]
        );
        return inserted;
      });

      await recordPublishingOperation({
        moduleType: 'product',
        entityId: productId,
        entityTitle: `Product #${productId} v${String(version).trim()}`,
        action: 'UPDATE_PUBLISHED',
        status: 'PUBLISHED_TO_DATABASE',
        performedBy: req.dbUser?.email || 'Admin',
      }).catch(() => {});

      return sendPublishSuccess(res, { version: ins.rows[0], message: `Released version ${version}.` }, 201);
    } catch (err: any) {
      return sendPublishError(res, err);
    }
  });

  // Reviews Moderation
  app.get('/api/admin/marketplace/reviews', requireStaffOrAdmin, async (_req, res) => {
    try {
      const activePool = getOrInitPool();
      if (!activePool) return sendPublishSuccess(res, { reviews: [] });
      const rows = await withMarketplaceSelfHeal(() =>
        activePool.query(
          `SELECT r.*, p.title AS product_title
           FROM marketplace_reviews r
           LEFT JOIN sales_products p ON p.id = r.product_id
           ORDER BY r.created_at DESC LIMIT 200`
        )
      );
      return sendPublishSuccess(res, { reviews: rows.rows });
    } catch (err: any) {
      return sendPublishError(res, err);
    }
  });

  app.patch('/api/admin/marketplace/reviews/:id', requireStaffOrAdmin, async (req: AuthRequest, res) => {
    try {
      const id = parsePositiveRouteId(req.params.id);
      if (!id) return sendPublishError(res, 'Invalid review ID.', 400);
      const status = String(req.body?.status || '').toUpperCase();
      if (!['APPROVED', 'REJECTED', 'PENDING'].includes(status)) {
        return sendPublishError(res, 'Status must be APPROVED, REJECTED, or PENDING.', 400);
      }
      const activePool = getOrInitPool();
      if (!activePool) return sendPublishError(res, 'Database unavailable.', 503);
      const upd = await withMarketplaceSelfHeal(() =>
        activePool.query(
          `UPDATE marketplace_reviews SET status = $1, moderated_by = $2, moderated_at = now() WHERE id = $3 RETURNING *`,
          [status, req.dbUser?.email || 'Admin', id]
        )
      );
      if (upd.rows.length === 0) return sendPublishError(res, 'Review not found.', 404);
      await recalculateProductRating(upd.rows[0].product_id);
      return sendPublishSuccess(res, { review: upd.rows[0] });
    } catch (err: any) {
      return sendPublishError(res, err);
    }
  });

  // Refunds & Disputes Admin Queue
  app.get('/api/admin/marketplace/refunds', requireStaffOrAdmin, async (_req, res) => {
    try {
      const activePool = getOrInitPool();
      if (!activePool) return sendPublishSuccess(res, { refunds: [] });
      const rows = await withMarketplaceSelfHeal(() =>
        activePool.query('SELECT * FROM marketplace_refund_requests ORDER BY created_at DESC LIMIT 100')
      );
      return sendPublishSuccess(res, { refunds: rows.rows });
    } catch (err: any) {
      return sendPublishError(res, err);
    }
  });

  app.patch('/api/admin/marketplace/refunds/:id', requirePrimaryAdmin, async (req: AuthRequest, res) => {
    try {
      const id = parsePositiveRouteId(req.params.id);
      if (!id) return sendPublishError(res, 'Invalid refund ID.', 400);
      const status = String(req.body?.status || '').toUpperCase();
      if (!['UNDER_REVIEW', 'APPROVED', 'REJECTED', 'REFUNDED'].includes(status)) {
        return sendPublishError(res, 'Invalid refund status.', 400);
      }
      const activePool = getOrInitPool();
      if (!activePool) return sendPublishError(res, 'Database unavailable.', 503);
      const outcome = await withMarketplaceSelfHeal(async () => {
        const upd = await activePool.query(
          `UPDATE marketplace_refund_requests
           SET status = $1, admin_notes = COALESCE($2, admin_notes), resolved_by = $3, resolved_at = now()
           WHERE id = $4 RETURNING *`,
          [status, req.body?.adminNotes ? String(req.body.adminNotes) : null, req.dbUser?.email || 'Admin', id]
        );
        if (upd.rows.length === 0) return { notFound: true as const };
        const ref = upd.rows[0];
        if (ref.order_id) {
          await activePool.query('UPDATE sales_orders SET refund_status = $1 WHERE id = $2', [status, ref.order_id]);
          if (status === 'REFUNDED') {
            // Revoke issued licences when an order is refunded
            await activePool.query(
              `UPDATE marketplace_licenses SET status = 'REVOKED', notes = 'Revoked due to order refund', updated_at = now() WHERE order_id = $1`,
              [ref.order_id]
            );
          }
        }
        return { notFound: false as const, refund: ref };
      });
      if (outcome.notFound) return sendPublishError(res, 'Refund request not found.', 404);
      return sendPublishSuccess(res, { refund: outcome.refund });
    } catch (err: any) {
      return sendPublishError(res, err);
    }
  });

  // Customer Support Tickets Queue
  app.get('/api/admin/marketplace/support-tickets', requireStaffOrAdmin, async (_req, res) => {
    try {
      const activePool = getOrInitPool();
      if (!activePool) return sendPublishSuccess(res, { tickets: [] });
      const rows = await withMarketplaceSelfHeal(() =>
        activePool.query('SELECT * FROM marketplace_support_tickets ORDER BY created_at DESC LIMIT 150')
      );
      return sendPublishSuccess(res, { tickets: rows.rows });
    } catch (err: any) {
      return sendPublishError(res, err);
    }
  });

  app.patch('/api/admin/marketplace/support-tickets/:id', requireStaffOrAdmin, async (req: AuthRequest, res) => {
    try {
      const id = parsePositiveRouteId(req.params.id);
      if (!id) return sendPublishError(res, 'Invalid ticket ID.', 400);
      const activePool = getOrInitPool();
      if (!activePool) return sendPublishError(res, 'Database unavailable.', 503);
      const status = ['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'].includes(String(req.body?.status || '').toUpperCase())
        ? String(req.body.status).toUpperCase()
        : 'RESOLVED';
      const reply = req.body?.adminReply ? String(req.body.adminReply).trim() : null;
      const upd = await withMarketplaceSelfHeal(() =>
        activePool.query(
          `UPDATE marketplace_support_tickets
           SET status = $1, admin_reply = COALESCE($2, admin_reply), replied_by = $3, replied_at = now(), updated_at = now()
           WHERE id = $4 RETURNING *`,
          [status, reply, req.dbUser?.email || 'Admin', id]
        )
      );
      if (upd.rows.length === 0) return sendPublishError(res, 'Ticket not found.', 404);
      const t = upd.rows[0];
      if (reply && t.customer_email) {
        const html = `<p>Dear <strong>${escapeHtml(t.customer_name)}</strong>,</p><p>Update on your support ticket <strong>${escapeHtml(t.ticket_ref)}</strong> (${escapeHtml(t.subject)}):</p><blockquote style="border-left:3px solid #f59e0b;padding-left:12px;">${escapeHtml(reply)}</blockquote><p>Status: <strong>${escapeHtml(status)}</strong></p>`;
        sendEmail(t.customer_email, `[MADECC Marketplace] Reply to Ticket ${t.ticket_ref}`, reply, html).catch(() => {});
      }
      return sendPublishSuccess(res, { ticket: t });
    } catch (err: any) {
      return sendPublishError(res, err);
    }
  });

  // Download Logs Monitoring
  app.get('/api/admin/marketplace/downloads', requireStaffOrAdmin, async (_req, res) => {
    try {
      const activePool = getOrInitPool();
      if (!activePool) return sendPublishSuccess(res, { logs: [] });
      const rows = await withMarketplaceSelfHeal(() =>
        activePool.query(
          `SELECT l.*, p.title AS product_title
           FROM sales_download_logs l
           LEFT JOIN sales_products p ON p.id = l.product_id
           ORDER BY l.timestamp DESC LIMIT 200`
        )
      );
      return sendPublishSuccess(res, { logs: rows.rows });
    } catch (err: any) {
      return sendPublishError(res, err);
    }
  });

  // Store & Tax Settings
  app.get('/api/admin/marketplace/settings', requireStaffOrAdmin, async (_req, res) => {
    const settings = await getMarketplaceStoreSettings();
    return sendPublishSuccess(res, { settings, paymentProviders: getPaymentProvidersStatus() });
  });

  app.put('/api/admin/marketplace/settings', requirePrimaryAdmin, async (req: AuthRequest, res) => {
    try {
      const activePool = getOrInitPool();
      if (!activePool) return sendPublishError(res, 'Database unavailable.', 503);
      const prev = await getMarketplaceStoreSettings();
      const incoming = normalizeJsonField<Record<string, any>>(req.body || {}, {});
      const taxRate = Math.min(50, Math.max(0, Number(incoming.taxRatePercent ?? prev.taxRatePercent ?? 0)));
      const next = {
        ...prev,
        storeName: String(incoming.storeName || prev.storeName).slice(0, 120),
        currency: String(incoming.currency || prev.currency || 'XAF').toUpperCase().slice(0, 6),
        taxRatePercent: Number.isFinite(taxRate) ? taxRate : 0,
        taxLabel: String(incoming.taxLabel || prev.taxLabel || 'TVA').slice(0, 24),
        defaultDownloadLimit: Math.max(1, Math.min(100, parseSafeInt(incoming.defaultDownloadLimit, prev.defaultDownloadLimit) ?? 5)),
        supportPhone: String(incoming.supportPhone || prev.supportPhone).slice(0, 40),
        supportWhatsapp: String(incoming.supportWhatsapp || prev.supportWhatsapp).replace(/[^0-9]/g, '').slice(0, 20),
        invoiceFooter: String(incoming.invoiceFooter || prev.invoiceFooter).slice(0, 240),
        autoIssueLicensesOnVerifiedPayment: incoming.autoIssueLicensesOnVerifiedPayment !== false,
      };
      await withMarketplaceSelfHeal(() =>
        activePool.query(
          `INSERT INTO marketplace_store_settings (key, value, updated_by, updated_at)
           VALUES ('general', $1::jsonb, $2, now())
           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()`,
          [JSON.stringify(next), req.dbUser?.email || 'Admin']
        )
      );
      return sendPublishSuccess(res, { settings: next, message: 'Marketplace settings saved.' });
    } catch (err: any) {
      return sendPublishError(res, err);
    }
  });
}
