import express from 'express';
import crypto from 'crypto';
import { db } from '../../db/index.ts';
import { 
  salesProducts, 
  salesOrders, 
  salesOrderItems, 
  salesPayments, 
  salesDownloadLogs,
  siteSettings, 
  auditLogs 
} from '../../db/schema.ts';
import { eq, desc, and, sql, or, like, inArray } from 'drizzle-orm';
import { requireStaffOrAdmin } from '../../middleware/auth.ts';
import { sendNotificationEmail, sendEmail, SMTP_CANONICAL_USER } from '../mailService.ts';
import { getSiteSettings } from '../../db/ensureSiteSettings.ts';
import { ensureSalesTables } from '../../db/ensureSalesTables.ts';
import { isServerlessRuntime } from '../storageService.ts';
import { escapeHtml } from '../publishingContract.ts';
import {
  abortPublicationUpload,
  appendLocalPublicationChunk,
  buildPublicationDownloadManifest,
  completePublicationUpload,
  extractPublicationFileIdFromUrl,
  getPublicationFileRecord,
  initPublicationUpload,
  issuePublicationPartTicket,
  isValidPublicationFileId,
  streamPublicationFileToResponse,
} from '../publicationUploadService.ts';
import { getOrInitPool } from '../../db/index.ts';
import {
  hasActiveDatabase,
  normalizeJsonField,
  normalizeStringArray,
  parseOptionalTimestamp,
  parseSafeInt,
  sendPublishError,
  withSchemaSelfHeal,
} from '../publishingContract.ts';
import { ensurePublishingTables, recordPublishingOperation } from '../../db/ensurePublishingTables.ts';
import {
  evaluateCouponCode,
  getMarketplaceStoreSettings,
  issueLicensesAndCountSalesForVerifiedOrder,
} from './marketplaceRoutes.ts';

function withSalesSelfHeal<T>(operation: () => T): Promise<Awaited<T>> {
  return withSchemaSelfHeal(operation, async (force) => {
    await Promise.all([
      ensureSalesTables(force),
      ensurePublishingTables(force),
    ]);
  });
}

function stripPrivateProductFields(row: any) {
  if (!row || typeof row !== 'object') return row;
  const { digitalFileUrl: _d1, digital_file_url: _d2, ...safe } = row;
  return {
    ...safe,
    productType: row.productType ?? row.product_type ?? 'DIGITAL_BOOK',
    version: row.version ?? '1.0.0',
    changelog: row.changelog ?? null,
    compatibility: row.compatibility ?? null,
    techSpecs: row.techSpecs ?? row.tech_specs ?? {},
    screenshots: Array.isArray(row.screenshots) ? row.screenshots : [],
    liveDemoUrl: row.liveDemoUrl ?? row.live_demo_url ?? null,
    licenceRequired: Boolean(row.licenceRequired ?? row.licence_required ?? false),
    defaultLicenceType: row.defaultLicenceType ?? row.default_licence_type ?? 'NONE',
    licenceOptions: Array.isArray(row.licenceOptions ?? row.licence_options)
      ? (row.licenceOptions ?? row.licence_options)
      : [],
    updatePolicy: row.updatePolicy ?? row.update_policy ?? '12 months free updates',
    downloadLimit: Number(row.downloadLimit ?? row.download_limit ?? 5),
    fileSha256: row.fileSha256 ?? row.file_sha256 ?? null,
    salesCount: Number(row.salesCount ?? row.sales_count ?? 0),
    ratingAvg: Number(row.ratingAvg ?? row.rating_avg ?? 0),
    ratingCount: Number(row.ratingCount ?? row.rating_count ?? 0),
    hasDigitalPackage: Boolean(row.digitalFileUrl || row.digital_file_url || row.digitalFileName || row.digital_file_name),
  };
}

function mapRawDbProduct(r: any, includePrivateUrl = false) {
  const mapped: any = {
    id: r.id,
    sku: r.sku,
    title: r.title,
    slug: r.slug,
    description: r.description,
    shortDescription: r.short_description,
    category: r.category,
    yearLevel: r.year_level,
    subject: r.subject,
    format: r.format,
    price: Number(r.price || 0),
    compareAtPrice: r.compare_at_price !== null && r.compare_at_price !== undefined ? Number(r.compare_at_price) : null,
    coverImage: r.cover_image,
    previewPdfUrl: r.preview_pdf_url,
    digitalFileName: r.digital_file_name,
    digitalFileSizeMb: r.digital_file_size_mb,
    stockQuantity: r.stock_quantity,
    trackInventory: Boolean(r.track_inventory),
    isbn: r.isbn,
    author: r.author,
    publisher: r.publisher,
    publicationYear: r.publication_year,
    pagesCount: r.pages_count,
    language: r.language,
    status: r.status,
    featured: Boolean(r.featured),
    tags: Array.isArray(r.tags) ? r.tags : [],
    displayOrder: Number(r.display_order || 1),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    productType: r.product_type || 'DIGITAL_BOOK',
    version: r.version || '1.0.0',
    changelog: r.changelog || null,
    compatibility: r.compatibility || null,
    techSpecs: r.tech_specs && typeof r.tech_specs === 'object' ? r.tech_specs : {},
    screenshots: Array.isArray(r.screenshots) ? r.screenshots : [],
    liveDemoUrl: r.live_demo_url || null,
    licenceRequired: Boolean(r.licence_required),
    defaultLicenceType: r.default_licence_type || 'NONE',
    licenceOptions: Array.isArray(r.licence_options) ? r.licence_options : [],
    updatePolicy: r.update_policy || '12 months free updates',
    downloadLimit: Number(r.download_limit || 5),
    fileSha256: r.file_sha256 || null,
    reviewStatus: r.review_status || 'APPROVED',
    scheduledPublishAt: r.scheduled_publish_at || null,
    publishedAt: r.published_at || null,
    publishedBy: r.published_by || null,
    salesCount: Number(r.sales_count || 0),
    ratingAvg: Number(r.rating_avg || 0),
    ratingCount: Number(r.rating_count || 0),
    hasDigitalPackage: Boolean(r.digital_file_url || r.digital_file_name),
  };
  if (includePrivateUrl) {
    mapped.digitalFileUrl = r.digital_file_url || null;
  }
  return mapped;
}

export function setupSalesRoutes(app: express.Express) {
  // =========================================================================
  // 1. PUBLIC PRODUCT CATALOGUE
  // =========================================================================

  // List published products with search, filtering, and sorting (NEVER exposes digitalFileUrl!)
  app.get('/api/sales/products', async (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      const search = ((req.query.search as string) || '').trim().toLowerCase();
      const category = (req.query.category as string) || '';
      const productType = (req.query.productType as string) || '';
      const yearLevel = (req.query.yearLevel as string) || '';
      const subject = (req.query.subject as string) || '';
      const format = (req.query.format as string) || '';
      const featuredOnly = req.query.featured === 'true';
      const minPrice = req.query.minPrice !== undefined && req.query.minPrice !== '' ? Number(req.query.minPrice) : null;
      const maxPrice = req.query.maxPrice !== undefined && req.query.maxPrice !== '' ? Number(req.query.maxPrice) : null;
      const sort = (req.query.sort as string) || 'featured';
      const page = Math.max(1, parseInt((req.query.page as string) || '1', 10) || 1);
      const limit = Math.min(50, Math.max(1, parseInt((req.query.limit as string) || '12', 10) || 12));
      const offset = (page - 1) * limit;

      const activePool = getOrInitPool();
      if (!activePool) {
        return res.json({ success: true, products: [], total: 0, page, limit, pages: 0 });
      }

      await ensureSalesTables();
      // Auto-publish any due SCHEDULED products
      await activePool
        .query(
          `UPDATE sales_products
           SET status = 'PUBLISHED', published_at = COALESCE(published_at, now()), scheduled_publish_at = NULL, updated_at = now()
           WHERE status = 'SCHEDULED' AND scheduled_publish_at IS NOT NULL AND scheduled_publish_at <= now()`
        )
        .catch(() => {});

      const rawRes = await activePool.query(`SELECT * FROM sales_products WHERE status = 'PUBLISHED'`);
      let allProducts = rawRes.rows.map((r: any) => mapRawDbProduct(r, false));

      if (category && category !== 'ALL') {
        allProducts = allProducts.filter((p: any) => String(p.category || '').toLowerCase() === category.toLowerCase());
      }
      if (productType && productType !== 'ALL') {
        allProducts = allProducts.filter((p: any) => String(p.productType || '').toUpperCase() === productType.toUpperCase());
      }
      if (yearLevel && yearLevel !== 'ALL') {
        allProducts = allProducts.filter((p: any) => p.yearLevel === yearLevel);
      }
      if (subject && subject !== 'ALL') {
        allProducts = allProducts.filter((p: any) => p.subject === subject);
      }
      if (format && format !== 'ALL') {
        allProducts = allProducts.filter((p: any) => p.format === format);
      }
      if (featuredOnly) {
        allProducts = allProducts.filter((p: any) => p.featured);
      }
      if (minPrice !== null && Number.isFinite(minPrice)) {
        allProducts = allProducts.filter((p: any) => p.price >= minPrice);
      }
      if (maxPrice !== null && Number.isFinite(maxPrice)) {
        allProducts = allProducts.filter((p: any) => p.price <= maxPrice);
      }

      if (search) {
        allProducts = allProducts.filter((p: any) =>
          p.title?.toLowerCase().includes(search) ||
          p.description?.toLowerCase().includes(search) ||
          p.shortDescription?.toLowerCase().includes(search) ||
          p.category?.toLowerCase().includes(search) ||
          p.author?.toLowerCase().includes(search) ||
          p.compatibility?.toLowerCase().includes(search) ||
          p.sku?.toLowerCase().includes(search) ||
          p.isbn?.toLowerCase().includes(search) ||
          (Array.isArray(p.tags) && p.tags.some((t: any) => String(t).toLowerCase().includes(search)))
        );
      }

      if (sort === 'price-asc') {
        allProducts.sort((a: any, b: any) => a.price - b.price);
      } else if (sort === 'price-desc') {
        allProducts.sort((a: any, b: any) => b.price - a.price);
      } else if (sort === 'newest') {
        allProducts.sort((a: any, b: any) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      } else if (sort === 'bestselling') {
        // Strictly ordered by REAL verified salesCount from VERIFIED_PAID orders!
        allProducts.sort((a: any, b: any) => (b.salesCount - a.salesCount) || (b.featured ? 1 : 0) - (a.featured ? 1 : 0));
      } else if (sort === 'rating') {
        allProducts.sort((a: any, b: any) => (b.ratingAvg - a.ratingAvg) || (b.ratingCount - a.ratingCount));
      } else if (sort === 'title') {
        allProducts.sort((a: any, b: any) => a.title.localeCompare(b.title));
      } else {
        allProducts.sort((a: any, b: any) => {
          if (a.featured && !b.featured) return -1;
          if (!a.featured && b.featured) return 1;
          return a.displayOrder - b.displayOrder;
        });
      }

      const total = allProducts.length;
      const paginated = allProducts.slice(offset, offset + limit).map(stripPrivateProductFields);

      res.json({
        success: true,
        products: paginated,
        total,
        page,
        limit,
        pages: Math.ceil(total / limit)
      });
    } catch (err: any) {
      console.error('[SALES_PRODUCTS_GET_ERROR]', err);
      res.status(500).json({ success: false, error: err.message || 'Failed to retrieve products' });
    }
  });

  // Get distinct categories, year levels, and subjects
  app.get('/api/sales/categories', async (_req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      const activePool = getOrInitPool();
      if (!activePool) {
        return res.json({ success: true, categories: [], yearLevels: [], subjects: [] });
      }
      await ensureSalesTables();

      const [prodRes, mcRes] = await Promise.all([
        activePool.query(`SELECT category, year_level, subject FROM sales_products WHERE status = 'PUBLISHED'`),
        activePool.query(`SELECT name FROM marketplace_categories WHERE is_active = TRUE ORDER BY display_order ASC`).catch(() => ({ rows: [] })),
      ]);

      const categories = Array.from(
        new Set([
          ...prodRes.rows.map((p: any) => p.category).filter(Boolean),
          ...mcRes.rows.map((c: any) => c.name).filter(Boolean),
        ])
      );
      const yearLevels = Array.from(new Set(prodRes.rows.map((p: any) => p.year_level).filter(Boolean)));
      const subjects = Array.from(new Set(prodRes.rows.map((p: any) => p.subject).filter(Boolean)));

      res.json({
        success: true,
        categories,
        yearLevels,
        subjects
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // Single Product Details (ONLY published products publicly; NEVER returns digitalFileUrl)
  app.get('/api/sales/products/:slugOrId', async (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      const activePool = getOrInitPool();
      if (!activePool) {
        return res.status(404).json({ success: false, error: 'Product not found' });
      }
      await ensureSalesTables();
      const { slugOrId } = req.params;
      const isNumeric = /^\d+$/.test(slugOrId);

      const q = isNumeric
        ? await activePool.query(`SELECT * FROM sales_products WHERE id = $1 AND status = 'PUBLISHED' LIMIT 1`, [parseInt(slugOrId, 10)])
        : await activePool.query(`SELECT * FROM sales_products WHERE slug = $1 AND status = 'PUBLISHED' LIMIT 1`, [slugOrId]);

      if (q.rows.length === 0) {
        return res.status(404).json({ success: false, error: 'Product not found' });
      }

      const safeProduct = mapRawDbProduct(q.rows[0], false);
      const relatedRes = await activePool.query(
        `SELECT * FROM sales_products WHERE status = 'PUBLISHED' AND id <> $1 AND category = $2 ORDER BY featured DESC, sales_count DESC LIMIT 4`,
        [safeProduct.id, safeProduct.category]
      );

      res.json({
        success: true,
        product: safeProduct,
        relatedProducts: relatedRes.rows.map((r: any) => mapRawDbProduct(r, false)),
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // =========================================================================
  // 2. CHECKOUT & ORDER CREATION (SERVER-AUTHORITATIVE PRICE RECALCULATION)
  // =========================================================================
  app.post('/api/sales/checkout', async (req, res) => {
    try {
      const { 
        items, 
        customerName, 
        customerEmail, 
        customerPhone, 
        customerWhatsapp, 
        shippingCity, 
        shippingAddress, 
        deliveryMethod, 
        paymentMethod 
      } = req.body;

      if (!items || !Array.isArray(items) || items.length === 0) {
        return res.status(400).json({ success: false, error: 'Shopping cart is empty' });
      }

      if (!customerName || !customerEmail || !customerPhone) {
        return res.status(400).json({ success: false, error: 'Name, email, and phone number are required' });
      }

      // Fetch official current database products to prevent client price tampering
      const productIds = items.map(i => Number(i.productId)).filter(id => !isNaN(id));
      const dbProducts = await db.select().from(salesProducts).where(inArray(salesProducts.id, productIds));

      if (dbProducts.length === 0) {
        return res.status(400).json({ success: false, error: 'None of the requested products could be found' });
      }

      const productMap = new Map<number, any>();
      dbProducts.forEach((p: any) => productMap.set(p.id, p));

      // Calculate server-verified line items and subtotals
      const validatedLineItems: any[] = [];
      let calculatedSubtotal = 0;
      let hasPhysicalProduct = false;

      for (const cartItem of items) {
        const prod = productMap.get(Number(cartItem.productId));
        if (!prod) continue;

        const qty = Math.max(1, parseInt(cartItem.quantity, 10) || 1);
        const itemTotal = prod.price * qty;
        calculatedSubtotal += itemTotal;

        if (prod.format === 'PHYSICAL' || prod.format === 'BUNDLE') {
          hasPhysicalProduct = true;
        }

        validatedLineItems.push({
          productId: prod.id,
          productTitle: prod.title,
          productSku: prod.sku,
          productFormat: prod.format,
          unitPrice: prod.price,
          quantity: qty,
          totalPrice: itemTotal,
          digitalFileUrl: prod.digitalFileUrl || null
        });
      }

      if (validatedLineItems.length === 0) {
        return res.status(400).json({ success: false, error: 'No valid products in cart' });
      }

      // Calculate delivery fee
      let calculatedDeliveryFee = 0;
      const selectedDelivery = deliveryMethod || (hasPhysicalProduct ? 'HOME_DELIVERY' : 'DIGITAL_DOWNLOAD');

      if (hasPhysicalProduct) {
        if (selectedDelivery === 'HOME_DELIVERY') {
          calculatedDeliveryFee = 2500; // Standard urban delivery in Cameroon (Yaoundé / Douala)
        } else if (selectedDelivery.startsWith('AGENCY_PICKUP')) {
          calculatedDeliveryFee = 1000;
        }
      }

      // Server-authoritative coupon & tax evaluation
      const couponCodeRaw = typeof req.body?.couponCode === 'string' ? req.body.couponCode.trim() : '';
      let appliedCouponCode: string | null = null;
      let appliedDiscount = 0;
      if (couponCodeRaw) {
        const cartCategories = dbProducts.map((p: any) => p.category).filter(Boolean);
        const evalRes = await evaluateCouponCode({
          code: couponCodeRaw,
          subtotalXaf: calculatedSubtotal,
          categories: cartCategories,
        });
        if (!evalRes.valid) {
          return res.status(400).json({ success: false, error: evalRes.message });
        }
        appliedCouponCode = evalRes.code;
        appliedDiscount = evalRes.discountAmount;
      }

      const marketSettings = await getMarketplaceStoreSettings();
      const taxRatePercent = Math.max(0, Math.min(50, Number(marketSettings.taxRatePercent || 0)));
      const taxableBase = Math.max(0, calculatedSubtotal - appliedDiscount);
      const calculatedTaxAmount = taxRatePercent > 0 ? Math.round((taxableBase * taxRatePercent) / 100) : 0;
      const calculatedGrandTotal = Math.max(0, taxableBase + calculatedTaxAmount + calculatedDeliveryFee);
      const isFreeOrder = calculatedGrandTotal === 0;

      // Unique human-readable order reference and cryptographic access token
      const randomSuffix = crypto.randomInt(1000, 10000);
      const orderReference = `KRR-ORD-${new Date().getFullYear()}-${randomSuffix}`;
      const accessToken = `krr_token_${crypto.randomBytes(16).toString('hex')}`;

      // Insert order in database (Free items are automatically verified and completed)
      const insertedOrder = await db.insert(salesOrders).values({
        orderReference,
        accessToken,
        customerName: customerName.trim(),
        customerEmail: customerEmail.trim().toLowerCase(),
        customerPhone: customerPhone.trim(),
        customerWhatsapp: customerWhatsapp ? customerWhatsapp.trim() : null,
        shippingCity: shippingCity || 'Yaoundé',
        shippingAddress: shippingAddress ? shippingAddress.trim() : null,
        deliveryMethod: selectedDelivery,
        subtotal: calculatedSubtotal,
        deliveryFee: calculatedDeliveryFee,
        taxAmount: calculatedTaxAmount,
        grandTotal: calculatedGrandTotal,
        currency: 'XAF',
        orderStatus: isFreeOrder ? 'COMPLETED' : 'PENDING',
        paymentStatus: isFreeOrder ? 'VERIFIED_PAID' : 'UNPAID',
        paymentMethod: paymentMethod || 'MTN_MOMO'
      }).returning();

      const newOrder = insertedOrder[0];
      const activePool = getOrInitPool();
      if (activePool && (appliedCouponCode || appliedDiscount > 0)) {
        await activePool.query(
          `UPDATE sales_orders SET coupon_code = $1, discount_amount = $2, payment_provider = $3 WHERE id = $4`,
          [appliedCouponCode, appliedDiscount, paymentMethod || 'MTN_MOMO', newOrder.id]
        ).catch(() => {});
        if (appliedCouponCode) {
          await activePool.query(
            `UPDATE marketplace_coupons SET used_count = used_count + 1 WHERE UPPER(code) = UPPER($1)`,
            [appliedCouponCode]
          ).catch(() => {});
        }
      }

      // Insert line items
      for (const item of validatedLineItems) {
        const cartMatch = items.find((ci: any) => Number(ci.productId) === item.productId);
        const insItem = await db.insert(salesOrderItems).values({
          orderId: newOrder.id,
          productId: item.productId,
          productTitle: item.productTitle,
          productSku: item.productSku,
          productFormat: item.productFormat,
          unitPrice: item.unitPrice,
          quantity: item.quantity,
          totalPrice: item.totalPrice,
          digitalFileUrl: item.digitalFileUrl
        }).returning();
        if (activePool && insItem[0]?.id && cartMatch?.licenceType) {
          await activePool.query(
            `UPDATE sales_order_items SET licence_type = $1 WHERE id = $2`,
            [String(cartMatch.licenceType).toUpperCase().slice(0, 32), insItem[0].id]
          ).catch(() => {});
        }
      }

      if (isFreeOrder) {
        await issueLicensesAndCountSalesForVerifiedOrder(newOrder.id).catch((e) =>
          console.warn('[FREE_ORDER_LICENSE_WARN]', e?.message || e)
        );
      }

      // Fetch payment instructions from site settings
      const settings = await getSiteSettings();
      const mtnNumbers = settings.paymentMtnNumbers || '671063511, 683316486';
      const orangeNumbers = settings.paymentOrangeNumbers || '689115595, 640194505';

      // Send order creation email to customer
      try {
        const orderEmailSubject = `[KRR Group] Order Confirmation — Ref: ${orderReference}`;
        const orderEmailText = `Dear ${newOrder.customerName}, thank you for your order with KRR Group / MADECC Educational Publishing.\nOrder Ref: ${orderReference}\nTotal: ${calculatedGrandTotal.toLocaleString()} XAF\nPayment accounts: MTN (${mtnNumbers}) | Orange (${orangeNumbers})\nTrack order: ${process.env.APP_URL || ''}/?tab=order-tracking&order=${orderReference}&token=${accessToken}`;
        const trackHref = `${process.env.APP_URL || ''}/?tab=order-tracking&order=${encodeURIComponent(orderReference)}&token=${encodeURIComponent(accessToken)}`;
        const orderEmailHtml = `
            <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; color: #1e293b;">
              <h2 style="color: #0f172a; border-bottom: 2px solid #f59e0b; padding-bottom: 8px;">KRR Group Order Confirmation</h2>
              <p>Dear <strong>${escapeHtml(newOrder.customerName)}</strong>,</p>
              <p>Thank you for your order with KRR Group / MADECC Educational Publishing. Your order reference is:</p>
              <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 16px; margin: 16px 0;">
                <p style="margin: 0; font-size: 18px; font-weight: bold; color: #f59e0b;">Order Ref: ${escapeHtml(orderReference)}</p>
                <p style="margin: 4px 0 0 0; color: #64748b;">Total Amount Due: <strong>${calculatedGrandTotal.toLocaleString()} XAF</strong></p>
              </div>
              <h3 style="color: #0f172a;">Payment Instructions:</h3>
              <p>Please transfer <strong>${calculatedGrandTotal.toLocaleString()} XAF</strong> using either of our verified merchant accounts:</p>
              <ul>
                <li><strong>MTN Mobile Money:</strong> ${escapeHtml(mtnNumbers)}</li>
                <li><strong>Orange Money:</strong> ${escapeHtml(orangeNumbers)}</li>
              </ul>
              <p>After transferring, please record your transaction reference (TXID) on your order tracking link below so our staff can verify and deliver your order immediately:</p>
              <p style="text-align: center; margin: 24px 0;">
                <a href="${escapeHtml(trackHref)}" 
                   style="background: #f59e0b; color: #0f172a; padding: 12px 24px; text-decoration: none; font-weight: bold; border-radius: 6px;">
                  View Order & Submit Payment Proof →
                </a>
              </p>
              <p style="font-size: 12px; color: #94a3b8;">KRR Group — Yaoundé, Cameroon | Contact: +237 671 063 511</p>
            </div>
          `;
        await sendEmail(newOrder.customerEmail, orderEmailSubject, orderEmailText, orderEmailHtml);
      } catch (mailErr) {
        console.warn('[ORDER_CONFIRMATION_EMAIL_WARN]', mailErr);
      }

      res.json({
        success: true,
        orderId: newOrder.id,
        orderReference,
        accessToken,
        subtotal: calculatedSubtotal,
        deliveryFee: calculatedDeliveryFee,
        grandTotal: calculatedGrandTotal,
        paymentMethod: newOrder.paymentMethod,
        paymentInstructions: settings.paymentInstructions || 'Transfer payment via MTN MoMo or Orange Money and upload your transaction receipt.',
        mtnNumbers,
        orangeNumbers
      });
    } catch (err: any) {
      console.error('[SALES_CHECKOUT_ERROR]', err);
      res.status(500).json({ success: false, error: err.message || 'Failed to process checkout' });
    }
  });

  // =========================================================================
  // 3. PAYMENT SUBMISSION (MANUAL MOBILE MONEY / ORANGE / BANK PROOF)
  // =========================================================================
  app.post('/api/sales/orders/:orderRef/payment', async (req, res) => {
    try {
      const { orderRef } = req.params;
      const { 
        transactionReference, 
        payerName, 
        payerPhone, 
        paymentMethod, 
        proofImageUrl,
        accessToken,
        customerEmail 
      } = req.body;

      if (!transactionReference) {
        return res.status(400).json({ success: false, error: 'Transaction reference (TXID) is required' });
      }

      // Lookup order
      const orders = await db.select().from(salesOrders).where(eq(salesOrders.orderReference, orderRef)).limit(1);
      if (orders.length === 0) {
        return res.status(404).json({ success: false, error: 'Order not found' });
      }

      const order = orders[0];

      // Verify authorization if token or email provided
      if (accessToken && order.accessToken !== accessToken) {
        return res.status(403).json({ success: false, error: 'Invalid order access token' });
      } else if (!accessToken && customerEmail && order.customerEmail.toLowerCase() !== customerEmail.toLowerCase().trim()) {
        return res.status(403).json({ success: false, error: 'Email does not match this order' });
      }

      // Insert payment record
      const insertedPayment = await db.insert(salesPayments).values({
        orderId: order.id,
        orderReference: order.orderReference,
        amount: order.grandTotal,
        currency: order.currency,
        paymentMethod: paymentMethod || order.paymentMethod,
        transactionReference: transactionReference.trim(),
        payerPhone: payerPhone ? payerPhone.trim() : order.customerPhone,
        payerName: payerName ? payerName.trim() : order.customerName,
        proofImageUrl: proofImageUrl || null,
        status: 'AWAITING_VERIFICATION'
      }).returning();

      // Update order status to AWAITING_VERIFICATION (Never mark as paid automatically!)
      await db.update(salesOrders)
        .set({ 
          paymentStatus: 'AWAITING_VERIFICATION',
          updatedAt: new Date()
        })
        .where(eq(salesOrders.id, order.id));

      // Notify administrator
      try {
        const notifSubject = `[ACTION REQUIRED] New Payment Proof Submitted: ${order.orderReference}`;
        const notifText = `Customer ${order.customerName} submitted transaction reference ${transactionReference} (${order.grandTotal.toLocaleString()} XAF) via ${paymentMethod || order.paymentMethod}. Please verify in the KRR Group Admin Dashboard.`;
        const notifHtml = `<p>Customer <strong>${escapeHtml(order.customerName)}</strong> submitted transaction reference <strong>${escapeHtml(transactionReference)}</strong> (${order.grandTotal.toLocaleString()} XAF) via ${escapeHtml(paymentMethod || order.paymentMethod)}.</p><p>Please verify in the KRR Group Admin Dashboard.</p>`;
        await sendNotificationEmail(notifSubject, notifText, notifHtml);
      } catch (notifyErr) {
        console.warn('[ADMIN_NOTIFY_WARN]', notifyErr);
      }

      res.json({
        success: true,
        message: 'Payment submission received successfully. Staff will verify your transaction shortly.',
        payment: insertedPayment[0]
      });
    } catch (err: any) {
      console.error('[SALES_PAYMENT_SUBMISSION_ERROR]', err);
      res.status(500).json({ success: false, error: err.message || 'Failed to submit payment proof' });
    }
  });

  // =========================================================================
  // 4. CUSTOMER ORDER TRACKING
  // =========================================================================
  app.get('/api/sales/orders/track', async (req, res) => {
    try {
      const orderRef = (req.query.orderReference as string || req.query.orderRef as string || req.query.order as string || '').trim();
      const token = (req.query.accessToken as string || req.query.token as string || '').trim();
      const email = (req.query.customerEmail as string || req.query.email as string || '').trim().toLowerCase();

      if (!orderRef) {
        return res.status(400).json({ success: false, error: 'Order reference is required' });
      }

      const orders = await db.select().from(salesOrders).where(eq(salesOrders.orderReference, orderRef)).limit(1);
      if (orders.length === 0) {
        return res.status(404).json({ success: false, error: 'Order not found' });
      }

      const order = orders[0];

      // Verification check: requires either matching accessToken OR matching customerEmail
      const isTokenValid = token && order.accessToken === token;
      const isEmailValid = email && order.customerEmail.toLowerCase() === email;

      if (!isTokenValid && !isEmailValid) {
        return res.status(403).json({ 
          success: false, 
          error: 'Verification required. Please provide your order access token or the email address used during purchase.' 
        });
      }

      // Fetch items and payments
      const items = await db.select().from(salesOrderItems).where(eq(salesOrderItems.orderId, order.id));
      const payments = await db.select().from(salesPayments).where(eq(salesPayments.orderId, order.id)).orderBy(desc(salesPayments.createdAt));

      // Fetch site settings for payment instructions
      const settings = await getSiteSettings();

      // Digital downloads are ONLY unlocked if payment is VERIFIED_PAID
      const isPaid = order.paymentStatus === 'VERIFIED_PAID';

      const safeItems = items.map((item: any) => ({
        id: item.id,
        productId: item.productId,
        productTitle: item.productTitle,
        productSku: item.productSku,
        productFormat: item.productFormat,
        unitPrice: item.unitPrice,
        quantity: item.quantity,
        totalPrice: item.totalPrice,
        downloadCount: item.downloadCount,
        isDigitalAvailable: isPaid && (item.productFormat === 'DIGITAL' || item.productFormat === 'BUNDLE') && Boolean(item.digitalFileUrl),
        isMultipart: Boolean(extractPublicationFileIdFromUrl(item.digitalFileUrl)),
        downloadUrl: isPaid && (item.productFormat === 'DIGITAL' || item.productFormat === 'BUNDLE') && item.digitalFileUrl 
          ? `/api/sales/orders/${order.orderReference}/download/${item.productId}?token=${order.accessToken}`
          : null
      }));

      res.json({
        success: true,
        order: {
          id: order.id,
          orderReference: order.orderReference,
          customerName: order.customerName,
          customerEmail: order.customerEmail,
          customerPhone: order.customerPhone,
          customerWhatsapp: order.customerWhatsapp,
          shippingCity: order.shippingCity,
          shippingAddress: order.shippingAddress,
          deliveryMethod: order.deliveryMethod,
          subtotal: order.subtotal,
          deliveryFee: order.deliveryFee,
          grandTotal: order.grandTotal,
          currency: order.currency,
          orderStatus: order.orderStatus,
          paymentStatus: order.paymentStatus,
          paymentMethod: order.paymentMethod,
          createdAt: order.createdAt,
          items: safeItems,
          payments,
          paymentInstructions: settings.paymentInstructions || 'Transfer payment via MTN Mobile Money or Orange Money and upload transaction details.',
          mtnNumbers: settings.paymentMtnNumbers || '671063511, 683316486',
          orangeNumbers: settings.paymentOrangeNumbers || '689115595, 640194505'
        }
      });
    } catch (err: any) {
      console.error('[SALES_ORDER_TRACK_ERROR]', err);
      res.status(500).json({ success: false, error: err.message || 'Failed to track order' });
    }
  });

  // =========================================================================
  // 4B. 1-CLICK FAST UNLOCK (ADMIN ONLY INSTANT APPROVAL)
  // =========================================================================
  app.post('/api/sales/orders/:orderRef/fast-unlock', requireStaffOrAdmin, async (req, res) => {
    try {
      const { orderRef } = req.params;
      const orders = await db.select().from(salesOrders).where(eq(salesOrders.orderReference, orderRef)).limit(1);
      if (orders.length === 0) {
        return res.status(404).json({ success: false, error: 'Order not found' });
      }
      const order = orders[0];

      // Shift to VERIFIED_PAID & COMPLETED immediately
      await db.update(salesOrders).set({
        paymentStatus: 'VERIFIED_PAID',
        orderStatus: 'COMPLETED',
        updatedAt: new Date()
      }).where(eq(salesOrders.id, order.id));

      // Approve any pending payment records attached to this order
      await db.update(salesPayments).set({
        status: 'APPROVED',
        verifiedBy: 'Store Administrator (1-Click Fast Unlock)',
        verifiedAt: new Date(),
        customerNotified: true
      }).where(eq(salesPayments.orderId, order.id));

      const issuedLicenses = await issueLicensesAndCountSalesForVerifiedOrder(order.id).catch((e) => {
        console.warn('[FAST_UNLOCK_LICENSE_WARN]', e?.message || e);
        return [];
      });

      res.json({
        success: true,
        message: `Order ${orderRef} approved & unlocked.${issuedLicenses.length > 0 ? ` ${issuedLicenses.length} licence key(s) generated.` : ''}`,
        issuedLicensesCount: issuedLicenses.length,
        order: {
          ...order,
          paymentStatus: 'VERIFIED_PAID',
          orderStatus: 'COMPLETED'
        }
      });
    } catch (err: any) {
      console.error('[FAST_UNLOCK_ERROR]', err);
      res.status(500).json({ success: false, error: err.message || 'Failed to fast-unlock order' });
    }
  });

  // =========================================================================
  // 5. SECURE DIGITAL PRODUCT DELIVERY (PROTECTED DOWNLOAD LINK)
  // =========================================================================
  app.get('/api/sales/orders/:orderRef/download/:productId', async (req, res) => {
    try {
      const { orderRef, productId } = req.params;
      const token = (req.query.token as string || '').trim();

      if (!token) {
        return res.status(401).json({ success: false, error: 'Unauthorized: missing access token' });
      }

      // Verify order and token
      const orders = await db.select().from(salesOrders).where(eq(salesOrders.orderReference, orderRef)).limit(1);
      if (orders.length === 0) {
        return res.status(404).json({ success: false, error: 'Order not found' });
      }

      const order = orders[0];
      if (order.accessToken !== token) {
        return res.status(403).json({ success: false, error: 'Invalid access token for this order' });
      }

      // Ensure payment is verified (unpaid download requires a cryptographically verified admin session)
      let isVerifiedAdmin = false;
      if (order.paymentStatus !== 'VERIFIED_PAID') {
        const authHeader = req.headers.authorization || '';
        const bearerToken = authHeader.startsWith('Bearer ')
          ? authHeader.split('Bearer ')[1]?.trim()
          : (req as any).cookies?.madecc_auth_session
            ? String((req as any).cookies.madecc_auth_session).trim()
            : '';
        if (bearerToken) {
          try {
            const { validateDatabaseSession } = await import('../../lib/sessionService.ts');
            const sess = await validateDatabaseSession(bearerToken);
            if (sess) {
              const { isAuthorizedAdminEmail } = await import('../../middleware/auth.ts');
              if (sess.role === 'admin' && isAuthorizedAdminEmail(sess.email)) {
                isVerifiedAdmin = true;
              } else {
                const { pool, getOrInitPool } = await import('../../db/index.ts');
                const activePool = pool || getOrInitPool();
                if (activePool) {
                  const roleCheck = await activePool.query(
                    `SELECT 1 FROM users u
                     LEFT JOIN user_roles ur ON ur.user_id = u.id
                     LEFT JOIN roles r ON r.id = ur.role_id AND r.is_active = TRUE
                     WHERE LOWER(u.email) = $1
                       AND (r.slug = 'super_admin' OR (u.role = 'admin' AND u.admin_role = 'SUPER_ADMIN'))
                     LIMIT 1;`,
                    [sess.email.toLowerCase().trim()]
                  );
                  if (roleCheck.rows.length > 0) {
                    isVerifiedAdmin = true;
                  }
                }
              }
            }
          } catch {
            isVerifiedAdmin = false;
          }
        }
      }
      if (order.paymentStatus !== 'VERIFIED_PAID' && !isVerifiedAdmin) {
        return res.status(402).json({
          success: false,
          error: 'Payment required: This order is awaiting verification. Digital downloads unlock once payment is approved by staff.'
        });
      }

      // Verify product exists in order items
      const items = await db.select().from(salesOrderItems).where(
        and(
          eq(salesOrderItems.orderId, order.id),
          eq(salesOrderItems.productId, parseInt(productId, 10))
        )
      ).limit(1);

      if (items.length === 0) {
        return res.status(404).json({ success: false, error: 'Product not found in this order' });
      }

      const item = items[0];
      const digitalUrl = item.digitalFileUrl;

      if (!digitalUrl) {
        return res.status(404).json({ success: false, error: 'No digital file is associated with this product' });
      }

      // Enforce per-order download limit for non-admin customers
      if (!isVerifiedAdmin) {
        const activePool = getOrInitPool();
        let downloadLimit = 5;
        if (activePool) {
          try {
            const limRes = await activePool.query(
              `SELECT COALESCE(oi.download_limit, p.download_limit, 5)::int AS lim
               FROM sales_order_items oi
               LEFT JOIN sales_products p ON p.id = oi.product_id
               WHERE oi.id = $1 LIMIT 1`,
              [item.id]
            );
            if (limRes.rows.length > 0 && limRes.rows[0].lim !== null) {
              downloadLimit = Number(limRes.rows[0].lim);
            }
          } catch {
            // fallback to default limit 5
          }
        }
        const currentCount = Number(item.downloadCount || 0);
        if (downloadLimit > 0 && currentCount >= downloadLimit) {
          return res.status(403).json({
            success: false,
            code: 'DOWNLOAD_LIMIT_REACHED',
            error: `Download limit reached (${currentCount}/${downloadLimit}). Please open a support ticket with your order reference if you need additional downloads.`
          });
        }
      }

      // Log download event
      await db.insert(salesDownloadLogs).values({
        orderId: order.id,
        orderReference: order.orderReference,
        productId: item.productId,
        customerEmail: order.customerEmail,
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'] || null
      });

      // Increment download counter
      await db.update(salesOrderItems).set({
        downloadCount: (item.downloadCount || 0) + 1,
        lastDownloadedAt: new Date()
      }).where(eq(salesOrderItems.id, item.id));

      const wantsManifest = String(req.query.manifest || '') === '1';
      const pubFileId = extractPublicationFileIdFromUrl(digitalUrl);

      if (pubFileId) {
        const record = await getPublicationFileRecord(pubFileId);
        if (!record || record.status !== 'COMPLETED') {
          return res.status(404).json({ success: false, error: 'Uploaded publication file could not be found.' });
        }

        if (wantsManifest) {
          if (record.storageStrategy === 'local_chunked') {
            return res.json({
              success: true,
              multipart: false,
              directUrl: `/api/sales/orders/${encodeURIComponent(order.orderReference)}/download/${item.productId}?token=${encodeURIComponent(order.accessToken)}`,
              filename: record.filename,
              mimeType: record.mimeType,
              totalSize: record.totalSize,
            });
          }
          const manifest = await buildPublicationDownloadManifest(record);
          res.setHeader('Cache-Control', 'no-store, private');
          return res.json({
            success: true,
            multipart: true,
            ...manifest,
          });
        }

        // On buffered serverless runtimes (6 MB response cap), hand off large multipart assembly to order tracking UI
        if (isServerlessRuntime() && record.storageStrategy !== 'local_chunked') {
          const trackUrl = `/?tab=order-tracking&order=${encodeURIComponent(order.orderReference)}&token=${encodeURIComponent(order.accessToken)}&autodownload=${encodeURIComponent(String(item.productId))}`;
          return res.redirect(trackUrl);
        }

        await streamPublicationFileToResponse(req, res, record, 'attachment');
        return;
      }

      if (wantsManifest) {
        res.setHeader('Cache-Control', 'no-store, private');
        return res.json({
          success: true,
          multipart: false,
          directUrl: digitalUrl,
        });
      }

      // Validate download redirect URL strictly (https/http URL or safe internal /uploads/ path; block scheme-relative // or javascript:)
      const trimmedDigitalUrl = String(digitalUrl || '').trim();
      const isSafeRemote = /^https?:\/\/[^/]/i.test(trimmedDigitalUrl);
      const isSafeLocalUpload = /^\/(?!\/)(?:uploads|media|assets)\//i.test(trimmedDigitalUrl);
      if (!isSafeRemote && !isSafeLocalUpload) {
        return res.status(400).json({ success: false, error: 'Invalid or unsafe digital download location.' });
      }
      return res.redirect(trimmedDigitalUrl);
    } catch (err: any) {
      console.error('[DIGITAL_DOWNLOAD_ERROR]', err);
      if (!res.headersSent) {
        res.status(500).json({ success: false, error: err.message || 'Download processing failed' });
      }
    }
  });

  // =========================================================================
  // 5B. EDUCATIONAL PUBLICATION LARGE-FILE UPLOADS (SCOPED TO 500 MB MAX)
  // =========================================================================
  app.post('/api/admin/sales/publications/upload/init', requireStaffOrAdmin, async (req: any, res) => {
    res.setHeader('Cache-Control', 'no-store, private');
    try {
      const { filename, mimeType, fileSize, kind, preferredStrategy } = req.body || {};
      const allowedStrategies = new Set(['auto', 'supabase_parts', 'cloudinary_parts', 'local_chunked']);
      const safePreferred = allowedStrategies.has(preferredStrategy) ? preferredStrategy : 'auto';
      const result = await initPublicationUpload({
        filename: String(filename || ''),
        mimeType: mimeType ? String(mimeType) : undefined,
        fileSize: Number(fileSize),
        kind: kind === 'cover' ? 'cover' : 'document',
        preferredStrategy: safePreferred,
        ownerEmail: req.dbUser?.email || null,
      });
      return res.status(result.status).json(result.body);
    } catch (err: any) {
      console.error('[PUB_UPLOAD_INIT_ERROR]', err);
      return res.status(500).json({ success: false, error: err?.message || 'Failed initializing publication upload.' });
    }
  });

  app.post('/api/admin/sales/publications/upload/part-ticket', requireStaffOrAdmin, async (req: any, res) => {
    res.setHeader('Cache-Control', 'no-store, private');
    try {
      const { fileId, partIndex } = req.body || {};
      const result = await issuePublicationPartTicket({
        fileId: String(fileId || ''),
        partIndex: Number(partIndex),
      });
      return res.status(result.status).json(result.body);
    } catch (err: any) {
      console.error('[PUB_UPLOAD_PART_TICKET_ERROR]', err);
      return res.status(500).json({ success: false, error: err?.message || 'Failed signing publication upload part.' });
    }
  });

  app.post(
    '/api/admin/sales/publications/upload/local-chunk',
    requireStaffOrAdmin,
    express.raw({ type: 'application/octet-stream', limit: '5mb' }),
    async (req: any, res) => {
      res.setHeader('Cache-Control', 'no-store, private');
      try {
        const fileId = String(req.query.fileId || req.headers['x-publication-file-id'] || '');
        const partIndex = Number(req.query.partIndex ?? req.headers['x-publication-part-index']);
        const chunk = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
        const result = await appendLocalPublicationChunk({ fileId, partIndex, chunk });
        return res.status(result.status).json(result.body);
      } catch (err: any) {
        console.error('[PUB_UPLOAD_LOCAL_CHUNK_ERROR]', err);
        return res.status(500).json({ success: false, error: err?.message || 'Failed writing publication chunk.' });
      }
    }
  );

  app.post('/api/admin/sales/publications/upload/complete', requireStaffOrAdmin, async (req: any, res) => {
    res.setHeader('Cache-Control', 'no-store, private');
    try {
      const { fileId, parts } = req.body || {};
      const result = await completePublicationUpload({
        fileId: String(fileId || ''),
        parts: Array.isArray(parts) ? parts : undefined,
      });
      return res.status(result.status).json(result.body);
    } catch (err: any) {
      console.error('[PUB_UPLOAD_COMPLETE_ERROR]', err);
      return res.status(500).json({ success: false, error: err?.message || 'Failed finalizing publication upload.' });
    }
  });

  app.post('/api/admin/sales/publications/upload/abort', requireStaffOrAdmin, async (req: any, res) => {
    res.setHeader('Cache-Control', 'no-store, private');
    try {
      const fileId = String(req.body?.fileId || '');
      await abortPublicationUpload(fileId);
      return res.json({ success: true });
    } catch {
      return res.json({ success: true });
    }
  });

  // Serve assembled publication files: covers are public, paid digital book documents require staff/admin auth
  // (Customers always download paid books through /api/sales/orders/:orderRef/download/:productId?token=...)
  app.get('/api/sales/publications/file/:fileId', async (req: any, res, next) => {
    try {
      const { fileId } = req.params;
      if (!isValidPublicationFileId(fileId)) {
        return res.status(400).json({ success: false, error: 'Invalid publication file identifier.' });
      }
      const record = await getPublicationFileRecord(fileId);
      if (!record || record.status !== 'COMPLETED') {
        return res.status(404).json({ success: false, error: 'Publication file not found.' });
      }

      if (record.assetKind !== 'cover') {
        return requireStaffOrAdmin(req, res, async () => {
          try {
            if (String(req.query.manifest || '') === '1') {
              const manifest = await buildPublicationDownloadManifest(record);
              res.setHeader('Cache-Control', 'no-store, private');
              return res.json({ success: true, multipart: record.storageStrategy !== 'local_chunked', ...manifest });
            }
            await streamPublicationFileToResponse(req, res, record, 'attachment');
          } catch (streamErr: any) {
            if (!res.headersSent) {
              res.status(500).json({ success: false, error: streamErr?.message || 'Failed streaming publication.' });
            }
          }
        });
      }

      await streamPublicationFileToResponse(req, res, record, 'inline');
    } catch (err: any) {
      if (!res.headersSent) {
        return res.status(500).json({ success: false, error: err?.message || 'Failed serving publication file.' });
      }
      next(err);
    }
  });

  // =========================================================================
  // 6. ADMINISTRATIVE SALES MANAGEMENT (DASHBOARD METRICS, PRODUCTS, ORDERS, PAYMENTS)
  // =========================================================================

  // Dashboard Overview Metrics
  app.get('/api/admin/sales/dashboard-metrics', requireStaffOrAdmin, async (req, res) => {
    try {
      if (!hasActiveDatabase()) {
        return res.json({
          success: true,
          metrics: {
            totalOrders: 0,
            pendingVerificationCount: 0,
            verifiedOrdersCount: 0,
            totalVerifiedRevenue: 0,
            pendingOrdersCount: 0,
            completedOrdersCount: 0,
            totalProductsCount: 0,
            lowStockCount: 0
          }
        });
      }

      const [ordersRes, _paymentsRes, productsRes] = await withSalesSelfHeal(() =>
        Promise.all([
          db.select().from(salesOrders),
          db.select().from(salesPayments),
          db.select().from(salesProducts)
        ])
      );

      const totalOrders = ordersRes.length;
      const pendingVerificationCount = ordersRes.filter((o: any) => o.paymentStatus === 'AWAITING_VERIFICATION').length;
      const verifiedOrders = ordersRes.filter((o: any) => o.paymentStatus === 'VERIFIED_PAID');
      const verifiedOrdersCount = verifiedOrders.length;
      const totalVerifiedRevenue = verifiedOrders.reduce((sum: number, o: any) => sum + (o.grandTotal || 0), 0);

      const pendingOrdersCount = ordersRes.filter((o: any) => o.orderStatus === 'PENDING' || o.orderStatus === 'PROCESSING').length;
      const completedOrdersCount = ordersRes.filter((o: any) => o.orderStatus === 'COMPLETED').length;

      const totalProductsCount = productsRes.length;
      const lowStockCount = productsRes.filter((p: any) => p.trackInventory && p.stockQuantity !== null && p.stockQuantity < 10).length;

      res.json({
        success: true,
        metrics: {
          totalOrders,
          pendingVerificationCount,
          verifiedOrdersCount,
          totalVerifiedRevenue,
          pendingOrdersCount,
          completedOrdersCount,
          totalProductsCount,
          lowStockCount
        }
      });
    } catch (err: any) {
      console.error('[ADMIN_SALES_METRICS_ERROR]', err);
      return sendPublishError(res, err);
    }
  });

  // Admin Product List
  app.get('/api/admin/sales/products', requireStaffOrAdmin, async (req, res) => {
    try {
      const activePool = getOrInitPool();
      if (!activePool) {
        return res.json({ success: true, products: [] });
      }
      const rows = await withSalesSelfHeal(() =>
        activePool.query('SELECT * FROM sales_products ORDER BY display_order ASC, created_at DESC')
      );
      const products = rows.rows.map((r: any) => mapRawDbProduct(r, true));
      res.json({ success: true, products });
    } catch (err: any) {
      return sendPublishError(res, err);
    }
  });

  // Helpers to safely sanitize integers, numerics, and strings for PostgreSQL
  const sanitizeInt = (val: any, fallback: number | null = null): number | null => {
    if (val === null || val === undefined || val === '') return fallback;
    const cleaned = String(val).replace(/[^0-9-]/g, '');
    if (!cleaned) return fallback;
    const num = parseInt(cleaned, 10);
    return isNaN(num) ? fallback : num;
  };

  const sanitizeNumeric = (val: any, fallback: string | null = null): string | null => {
    if (val === null || val === undefined || val === '') return fallback;
    const cleaned = String(val).replace(/[^0-9.]/g, '');
    if (!cleaned || isNaN(Number(cleaned))) return fallback;
    return cleaned;
  };

  const formatFriendlySalesError = (err: any): string => {
    if (!err) return 'An unexpected server error occurred';
    const msg = typeof err === 'string' ? err : (err.message || String(err));
    if (msg.includes('sales_products_sku_key') || msg.includes('unique constraint "sales_products_sku_key"')) {
      return 'A publication with this SKU already exists. Please choose a unique SKU.';
    }
    if (msg.includes('sales_products_slug_key') || msg.includes('unique constraint "sales_products_slug_key"')) {
      return 'A publication with this title or slug already exists. Please choose a distinct title or slug.';
    }
    if (msg.includes('unique constraint')) {
      return 'A database record with these unique details already exists.';
    }
    if (msg.includes('not-null constraint') || msg.includes('violates not-null')) {
      const match = msg.match(/column "([^"]+)" of relation "sales_products"/);
      return `Please fill in required field: ${match ? match[1] : 'required information'}.`;
    }
    if (msg.includes('invalid input syntax for type numeric') || msg.includes('invalid input syntax for integer')) {
      return 'Invalid number format. Please ensure price, stock, and file sizes are numbers only.';
    }
    return msg;
  };

  // Create Product
  app.post('/api/admin/sales/products', requireStaffOrAdmin, async (req: any, res) => {
    try {
      if (!hasActiveDatabase()) {
        return sendPublishError(res, 'Database unavailable.', 503, 'DATABASE_NOT_CONFIGURED');
      }
      const data = req.body;
      if (!data.title?.trim() || !data.sku?.trim() || data.price === undefined || data.price === null || data.price === '') {
        return res.status(400).json({ success: false, error: 'Title, SKU, and price are required' });
      }

      const targetSku = data.sku.trim().toUpperCase();

      const cleanPrice = sanitizeInt(data.price, 0) || 0;
      const cleanComparePrice = sanitizeInt(data.compareAtPrice, null);
      const cleanStock = sanitizeInt(data.stockQuantity, 100);
      const cleanPubYear = sanitizeInt(data.publicationYear, 2026);
      const cleanPages = sanitizeInt(data.pagesCount, 300);
      const cleanDisplayOrder = sanitizeInt(data.displayOrder, 1);
      const cleanFileSizeMb = sanitizeNumeric(data.digitalFileSizeMb, null);

      const createResult = await withSalesSelfHeal(async () => {
        const existingSku = await db.select({ id: salesProducts.id }).from(salesProducts).where(eq(salesProducts.sku, targetSku)).limit(1);
        if (existingSku.length > 0) {
          return { conflictSku: true as const };
        }

        let baseSlug = (data.slug || data.title)
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/(^-|-$)/g, '');
        if (!baseSlug) baseSlug = `pub-${Date.now().toString(36)}`;

        let slug = baseSlug;
        let counter = 1;
        while (true) {
          const collision = await db.select({ id: salesProducts.id }).from(salesProducts).where(eq(salesProducts.slug, slug)).limit(1);
          if (collision.length === 0) break;
          slug = `${baseSlug}-${Date.now().toString(36).slice(-4)}${counter > 1 ? `-${counter}` : ''}`;
          counter++;
        }

        const productValues = {
          sku: targetSku,
          title: data.title.trim(),
          slug,
          description: data.description?.trim() || `Official educational textbook and curriculum reference published by ${data.publisher || 'KRR Group & MADECC Publishing, Yaoundé'}.`,
          shortDescription: data.shortDescription?.trim() || '',
          category: data.category || 'Civil Engineering Textbooks',
          yearLevel: data.yearLevel || 'General',
          subject: data.subject || 'Civil Engineering',
          format: data.format || 'DIGITAL',
          price: cleanPrice,
          compareAtPrice: cleanComparePrice,
          coverImage: data.coverImage?.trim() || '/logo.png',
          previewPdfUrl: data.previewPdfUrl?.trim() || null,
          digitalFileUrl: data.digitalFileUrl?.trim() || null,
          digitalFileName: data.digitalFileName?.trim() || null,
          digitalFileSizeMb: cleanFileSizeMb,
          stockQuantity: cleanStock,
          trackInventory: Boolean(data.trackInventory),
          isbn: data.isbn ? data.isbn.trim() : null,
          author: data.author?.trim() || 'KRR Engineering Editorial Board',
          publisher: data.publisher?.trim() || 'KRR Group & MADECC Publishing, Yaoundé',
          publicationYear: cleanPubYear,
          pagesCount: cleanPages,
          language: data.language?.trim() || 'English & French',
          status: data.status || 'PUBLISHED',
          featured: Boolean(data.featured),
          tags: Array.isArray(data.tags) ? data.tags : [],
          displayOrder: cleanDisplayOrder
        };

        const inserted = await db.insert(salesProducts).values(productValues).returning();

        // Persist extended Digital Bookshop Marketplace fields (strictly additive columns)
        const activePool = getOrInitPool();
        if (activePool && inserted?.[0]?.id) {
          const safeProductStatus = String(data.status || 'PUBLISHED').toUpperCase();
          await activePool.query(
            `UPDATE sales_products SET
              product_type = $1,
              version = $2,
              changelog = $3,
              compatibility = $4,
              tech_specs = $5::jsonb,
              screenshots = $6::jsonb,
              live_demo_url = $7,
              licence_required = $8,
              default_licence_type = $9,
              licence_options = $10::jsonb,
              update_policy = $11,
              download_limit = $12,
              file_sha256 = $13,
              scheduled_publish_at = $14,
              published_at = CASE WHEN $15 = 'PUBLISHED' THEN COALESCE(published_at, now()) ELSE published_at END,
              published_by = CASE WHEN $15 = 'PUBLISHED' THEN $16 ELSE published_by END
             WHERE id = $17`,
            [
              String(data.productType || 'DIGITAL_BOOK').toUpperCase().slice(0, 40),
              String(data.version || '1.0.0').trim().slice(0, 32),
              data.changelog ? String(data.changelog).trim() : null,
              data.compatibility ? String(data.compatibility).trim().slice(0, 240) : null,
              JSON.stringify(normalizeJsonField(data.techSpecs, {})),
              JSON.stringify(normalizeStringArray(data.screenshots)),
              data.liveDemoUrl ? String(data.liveDemoUrl).trim() : null,
              Boolean(data.licenceRequired),
              String(data.defaultLicenceType || (data.licenceRequired ? 'SINGLE_SITE' : 'NONE')).toUpperCase().slice(0, 32),
              JSON.stringify(normalizeJsonField(data.licenceOptions, [])),
              String(data.updatePolicy || '12 months free updates').trim().slice(0, 160),
              Math.max(1, Math.min(100, parseSafeInt(data.downloadLimit, 5) ?? 5)),
              data.fileSha256 ? String(data.fileSha256).trim().slice(0, 128) : null,
              parseOptionalTimestamp(data.scheduledPublishAt),
              safeProductStatus,
              req.dbUser?.email || 'Admin',
              inserted[0].id,
            ]
          ).catch((e: any) => console.warn('[PRODUCT_EXT_FIELDS_WARN]', e?.message || e));
        }

        return { product: inserted[0] };
      });

      if ('conflictSku' in createResult) {
        return res.status(409).json({
          success: false,
          error: `A publication with SKU "${targetSku}" already exists. Please choose a different SKU or click "Auto SKU".`
        });
      }

      const createdProduct = createResult.product;

      await recordPublishingOperation({
        moduleType: 'product',
        entityId: createdProduct?.id,
        entitySlug: createdProduct?.slug,
        entityTitle: data.title.trim(),
        action: String(data.status || 'PUBLISHED').toUpperCase() === 'PUBLISHED' ? 'PUBLISH' : 'SAVE_DRAFT',
        status:
          String(data.status || 'PUBLISHED').toUpperCase() === 'PUBLISHED'
            ? 'PUBLISHED_TO_DATABASE'
            : String(data.status || 'DRAFT').toUpperCase(),
        scheduledFor: data.scheduledPublishAt || null,
        performedBy: req.dbUser?.email || 'Admin',
      }).catch(() => {});

      // Safe Audit Log
      try {
        await db.insert(auditLogs).values({
          userId: req.dbUser?.uid || String(req.dbUser?.id || 'admin'),
          userEmail: req.dbUser?.email || 'admin@krrgroup.com',
          action: 'CREATE_SALES_PRODUCT',
          details: `Created product "${data.title}" (SKU: ${targetSku})`
        });
      } catch (auditErr: any) {
        console.warn('[AUDIT_LOG_WARN]', auditErr.message);
      }

      res.json({ success: true, product: createdProduct });
    } catch (err: any) {
      console.error('[ADMIN_CREATE_PRODUCT_ERROR]', err);
      res.status(500).json({ success: false, error: formatFriendlySalesError(err) });
    }
  });

  // Edit Product
  app.put('/api/admin/sales/products/:id', requireStaffOrAdmin, async (req: any, res) => {
    try {
      if (!hasActiveDatabase()) {
        return sendPublishError(res, 'Database unavailable.', 503, 'DATABASE_NOT_CONFIGURED');
      }
      const id = parseInt(req.params.id, 10);
      const data = req.body;

      const cleanPrice = sanitizeInt(data.price, 0) || 0;
      const cleanComparePrice = sanitizeInt(data.compareAtPrice, null);
      const cleanStock = sanitizeInt(data.stockQuantity, 100);
      const cleanPubYear = sanitizeInt(data.publicationYear, 2026);
      const cleanPages = sanitizeInt(data.pagesCount, 300);
      const cleanDisplayOrder = sanitizeInt(data.displayOrder, 1);
      const cleanFileSizeMb = sanitizeNumeric(data.digitalFileSizeMb, null);

      const updateValues = {
        title: data.title ? data.title.trim() : undefined,
        sku: data.sku ? data.sku.trim().toUpperCase() : undefined,
        description: data.description !== undefined ? data.description.trim() : undefined,
        shortDescription: data.shortDescription !== undefined ? data.shortDescription.trim() : undefined,
        category: data.category,
        yearLevel: data.yearLevel,
        subject: data.subject,
        format: data.format,
        price: cleanPrice,
        compareAtPrice: cleanComparePrice,
        coverImage: data.coverImage ? data.coverImage.trim() : '/logo.png',
        previewPdfUrl: data.previewPdfUrl ? data.previewPdfUrl.trim() : null,
        digitalFileUrl: data.digitalFileUrl ? data.digitalFileUrl.trim() : null,
        digitalFileName: data.digitalFileName ? data.digitalFileName.trim() : null,
        digitalFileSizeMb: cleanFileSizeMb,
        stockQuantity: cleanStock,
        trackInventory: Boolean(data.trackInventory),
        isbn: data.isbn ? data.isbn.trim() : null,
        author: data.author ? data.author.trim() : undefined,
        publisher: data.publisher ? data.publisher.trim() : undefined,
        publicationYear: cleanPubYear,
        pagesCount: cleanPages,
        language: data.language,
        status: data.status,
        featured: Boolean(data.featured),
        tags: Array.isArray(data.tags) ? data.tags : [],
        displayOrder: cleanDisplayOrder,
        updatedAt: new Date()
      };

      const updateResult = await withSalesSelfHeal(async () => {
        if (data.sku) {
          const targetSku = data.sku.trim().toUpperCase();
          const existingSku = await db.select({ id: salesProducts.id }).from(salesProducts).where(eq(salesProducts.sku, targetSku)).limit(1);
          if (existingSku.length > 0 && existingSku[0].id !== id) {
            return { conflictSku: targetSku };
          }
        }

        const updated = await db.update(salesProducts).set(updateValues).where(eq(salesProducts.id, id)).returning();

        // Persist extended Digital Bookshop Marketplace fields when supplied
        const activePoolUpd = getOrInitPool();
        if (activePoolUpd && updated?.[0]?.id) {
          const hasExt =
            data.productType !== undefined ||
            data.version !== undefined ||
            data.changelog !== undefined ||
            data.compatibility !== undefined ||
            data.techSpecs !== undefined ||
            data.screenshots !== undefined ||
            data.liveDemoUrl !== undefined ||
            data.licenceRequired !== undefined ||
            data.defaultLicenceType !== undefined ||
            data.downloadLimit !== undefined ||
            data.updatePolicy !== undefined ||
            data.fileSha256 !== undefined ||
            data.scheduledPublishAt !== undefined;
          if (hasExt) {
            await activePoolUpd.query(
              `UPDATE sales_products SET
                product_type = COALESCE($1, product_type),
                version = COALESCE($2, version),
                changelog = CASE WHEN $3::boolean THEN $4 ELSE changelog END,
                compatibility = CASE WHEN $5::boolean THEN $6 ELSE compatibility END,
                tech_specs = CASE WHEN $7::boolean THEN $8::jsonb ELSE tech_specs END,
                screenshots = CASE WHEN $9::boolean THEN $10::jsonb ELSE screenshots END,
                live_demo_url = CASE WHEN $11::boolean THEN $12 ELSE live_demo_url END,
                licence_required = CASE WHEN $13::boolean THEN $14 ELSE licence_required END,
                default_licence_type = COALESCE($15, default_licence_type),
                update_policy = COALESCE($16, update_policy),
                download_limit = COALESCE($17, download_limit),
                file_sha256 = CASE WHEN $18::boolean THEN $19 ELSE file_sha256 END,
                scheduled_publish_at = CASE WHEN $20::boolean THEN $21::timestamp ELSE scheduled_publish_at END
               WHERE id = $22`,
              [
                data.productType !== undefined ? String(data.productType).toUpperCase().slice(0, 40) : null,
                data.version !== undefined ? String(data.version).trim().slice(0, 32) : null,
                data.changelog !== undefined,
                data.changelog ? String(data.changelog).trim() : null,
                data.compatibility !== undefined,
                data.compatibility ? String(data.compatibility).trim().slice(0, 240) : null,
                data.techSpecs !== undefined,
                JSON.stringify(normalizeJsonField(data.techSpecs, {})),
                data.screenshots !== undefined,
                JSON.stringify(normalizeStringArray(data.screenshots)),
                data.liveDemoUrl !== undefined,
                data.liveDemoUrl ? String(data.liveDemoUrl).trim() : null,
                data.licenceRequired !== undefined,
                Boolean(data.licenceRequired),
                data.defaultLicenceType !== undefined ? String(data.defaultLicenceType).toUpperCase().slice(0, 32) : null,
                data.updatePolicy !== undefined ? String(data.updatePolicy).trim().slice(0, 160) : null,
                data.downloadLimit !== undefined ? Math.max(1, Math.min(100, parseSafeInt(data.downloadLimit, 5) ?? 5)) : null,
                data.fileSha256 !== undefined,
                data.fileSha256 ? String(data.fileSha256).trim().slice(0, 128) : null,
                data.scheduledPublishAt !== undefined,
                parseOptionalTimestamp(data.scheduledPublishAt),
                id,
              ]
            ).catch((e: any) => console.warn('[PRODUCT_UPD_EXT_WARN]', e?.message || e));
          }
        }

        return { product: updated[0] };
      });

      if ('conflictSku' in updateResult) {
        return res.status(409).json({
          success: false,
          error: `Another publication already has SKU "${updateResult.conflictSku}". Please enter a unique SKU.`
        });
      }

      const updatedProduct = updateResult.product;

      await recordPublishingOperation({
        moduleType: 'product',
        entityId: id,
        entitySlug: updatedProduct?.slug,
        entityTitle: updatedProduct?.title || data.title || `Product #${id}`,
        action: String(data.status || '').toUpperCase() === 'PUBLISHED' ? 'UPDATE_PUBLISHED' : 'SAVE_DRAFT',
        status:
          String(updatedProduct?.status || '').toUpperCase() === 'PUBLISHED'
            ? 'PUBLISHED_TO_DATABASE'
            : String(updatedProduct?.status || 'DRAFT').toUpperCase(),
        performedBy: req.dbUser?.email || 'Admin',
      }).catch(() => {});

      // Safe Audit Log
      try {
        await db.insert(auditLogs).values({
          userId: req.dbUser?.uid || String(req.dbUser?.id || 'admin'),
          userEmail: req.dbUser?.email || 'admin@krrgroup.com',
          action: 'UPDATE_SALES_PRODUCT',
          details: `Updated product #${id} "${data.title}"`
        });
      } catch (auditErr: any) {
        console.warn('[AUDIT_LOG_WARN]', auditErr.message);
      }

      res.json({ success: true, product: updatedProduct });
    } catch (err: any) {
      console.error('[ADMIN_UPDATE_PRODUCT_ERROR]', err);
      res.status(500).json({ success: false, error: formatFriendlySalesError(err) });
    }
  });

  // Delete / Archive Product
  app.delete('/api/admin/sales/products/:id', requireStaffOrAdmin, async (req: any, res) => {
    try {
      const id = parseInt(req.params.id, 10);
      await withSalesSelfHeal(() => db.delete(salesProducts).where(eq(salesProducts.id, id)));

      try {
        await db.insert(auditLogs).values({
          userId: req.dbUser?.uid || 'admin',
          userEmail: req.dbUser?.email || 'admin@krrgroup.com',
          action: 'DELETE_SALES_PRODUCT',
          details: `Deleted product #${id}`
        });
      } catch (auditErr: any) {
        console.warn('[AUDIT_LOG_WARN]', auditErr.message);
      }

      res.json({ success: true, message: 'Product deleted successfully' });
    } catch (err: any) {
      console.error('[ADMIN_DELETE_PRODUCT_ERROR]', err);
      res.status(500).json({ success: false, error: formatFriendlySalesError(err) });
    }
  });


  // Admin Order Listing with search, status filters
  app.get('/api/admin/sales/orders', requireStaffOrAdmin, async (req, res) => {
    try {
      const search = ((req.query.search as string) || '').trim().toLowerCase();
      const orderStatus = (req.query.orderStatus as string) || 'ALL';
      const paymentStatus = (req.query.paymentStatus as string) || 'ALL';

      let orders = await withSalesSelfHeal(() => db.select().from(salesOrders).orderBy(desc(salesOrders.createdAt)));

      if (search) {
        orders = orders.filter((o: any) =>
          o.orderReference?.toLowerCase().includes(search) ||
          o.customerName?.toLowerCase().includes(search) ||
          o.customerEmail?.toLowerCase().includes(search) ||
          o.customerPhone?.toLowerCase().includes(search)
        );
      }

      if (orderStatus !== 'ALL') {
        orders = orders.filter((o: any) => o.orderStatus === orderStatus);
      }

      if (paymentStatus !== 'ALL') {
        orders = orders.filter((o: any) => o.paymentStatus === paymentStatus);
      }

      res.json({ success: true, orders });
    } catch (err: any) {
      return sendPublishError(res, err);
    }
  });

  // Admin Single Order Details
  app.get('/api/admin/sales/orders/:id', requireStaffOrAdmin, async (req, res) => {
    try {
      const id = parseInt(req.params.id, 10);
      const data = await withSalesSelfHeal(async () => {
        const orders = await db.select().from(salesOrders).where(eq(salesOrders.id, id)).limit(1);
        if (orders.length === 0) return null;
        const order = orders[0];
        const items = await db.select().from(salesOrderItems).where(eq(salesOrderItems.orderId, order.id));
        const payments = await db.select().from(salesPayments).where(eq(salesPayments.orderId, order.id)).orderBy(desc(salesPayments.createdAt));
        return { order, items, payments };
      });
      if (!data) {
        return res.status(404).json({ success: false, error: 'Order not found' });
      }

      res.json({
        success: true,
        order: {
          ...data.order,
          items: data.items,
          payments: data.payments
        }
      });
    } catch (err: any) {
      return sendPublishError(res, err);
    }
  });

  // Admin Update Order Status
  app.patch('/api/admin/sales/orders/:id/status', requireStaffOrAdmin, async (req: any, res) => {
    try {
      const id = parseInt(req.params.id, 10);
      const { orderStatus, internalNotes } = req.body;

      const updatePayload: any = { updatedAt: new Date() };
      if (orderStatus) updatePayload.orderStatus = orderStatus;
      if (internalNotes !== undefined) updatePayload.internalNotes = internalNotes;

      const updated = await withSalesSelfHeal(() =>
        db.update(salesOrders).set(updatePayload).where(eq(salesOrders.id, id)).returning()
      );

      try {
        await db.insert(auditLogs).values({
          userId: req.dbUser?.uid || 'admin',
          userEmail: req.dbUser?.email || 'admin@krrgroup.com',
          action: 'UPDATE_ORDER_STATUS',
          details: `Updated order #${id} status to ${orderStatus || 'unchanged'}`
        });
      } catch (auditErr: any) {
        console.warn('[AUDIT_LOG_WARN]', auditErr.message);
      }

      res.json({ success: true, order: updated[0] });
    } catch (err: any) {
      return sendPublishError(res, err);
    }
  });

  // Admin Payment Verification Queue
  app.get('/api/admin/sales/payments/pending', requireStaffOrAdmin, async (req, res) => {
    try {
      const payments = await withSalesSelfHeal(() =>
        db.select().from(salesPayments).where(eq(salesPayments.status, 'AWAITING_VERIFICATION')).orderBy(desc(salesPayments.createdAt))
      );
      res.json({ success: true, payments });
    } catch (err: any) {
      return sendPublishError(res, err);
    }
  });

  // Admin Approve or Reject Payment Submission
  app.post('/api/admin/sales/payments/:paymentId/verify', requireStaffOrAdmin, async (req: any, res) => {
    try {
      const paymentId = parseInt(req.params.paymentId, 10);
      const { action, rejectionReason } = req.body; // 'APPROVE' | 'REJECT'

      if (action !== 'APPROVE' && action !== 'REJECT') {
        return res.status(400).json({ success: false, error: 'Action must be APPROVE or REJECT' });
      }

      if (action === 'REJECT' && !rejectionReason) {
        return res.status(400).json({ success: false, error: 'Rejection reason is required when rejecting a payment' });
      }

      const reviewerEmail = req.dbUser?.email || 'admin@krrgroup.com';
      const now = new Date();

      const verifyResult = await withSalesSelfHeal(async () => {
        const payments = await db.select().from(salesPayments).where(eq(salesPayments.id, paymentId)).limit(1);
        if (payments.length === 0) {
          return { notFound: true as const };
        }
        const payment = payments[0];
        const orders = await db.select().from(salesOrders).where(eq(salesOrders.id, payment.orderId)).limit(1);
        const order = orders[0];

        if (action === 'APPROVE') {
          await db.update(salesPayments).set({
            status: 'APPROVED',
            verifiedBy: reviewerEmail,
            verifiedAt: now,
            customerNotified: true
          }).where(eq(salesPayments.id, payment.id));

          await db.update(salesOrders).set({
            paymentStatus: 'VERIFIED_PAID',
            orderStatus: order.deliveryMethod === 'DIGITAL_DOWNLOAD' ? 'COMPLETED' : 'PROCESSING',
            updatedAt: now
          }).where(eq(salesOrders.id, order.id));
        } else {
          await db.update(salesPayments).set({
            status: 'REJECTED',
            rejectionReason,
            verifiedBy: reviewerEmail,
            verifiedAt: now,
            customerNotified: true
          }).where(eq(salesPayments.id, payment.id));

          await db.update(salesOrders).set({
            paymentStatus: 'PAYMENT_REJECTED',
            updatedAt: now
          }).where(eq(salesOrders.id, order.id));
        }

        return { payment, order };
      });

      if ('notFound' in verifyResult) {
        return res.status(404).json({ success: false, error: 'Payment submission not found' });
      }

      const { payment, order } = verifyResult;

      if (action === 'APPROVE') {
        // Automatically generate unique licence keys (for licensed products) & update real sales_count
        await issueLicensesAndCountSalesForVerifiedOrder(order.id).catch((e) =>
          console.warn('[VERIFY_PAYMENT_LICENSE_WARN]', e?.message || e)
        );

        // Audit Log
        try {
          await db.insert(auditLogs).values({
            userId: req.dbUser?.uid || 'admin',
            userEmail: reviewerEmail,
            action: 'APPROVE_PAYMENT',
            details: `Approved payment #${payment.id} for order ${order.orderReference} (${payment.amount.toLocaleString()} XAF)`
          });
        } catch (auditErr: any) {
          console.warn('[AUDIT_LOG_WARN]', auditErr.message);
        }

        // Notify customer via email
        try {
          const unlockSubject = `[KRR Group] Payment Verified & Order Unlocked — Ref: ${order.orderReference}`;
          const unlockText = `Dear ${order.customerName},\nYour payment of ${payment.amount.toLocaleString()} XAF (TxID: ${payment.transactionReference}) for order ${order.orderReference} has been verified by our finance team.\nAccess your digital textbooks here: ${process.env.APP_URL || ''}/?tab=order-tracking&order=${order.orderReference}&token=${order.accessToken}`;
          const unlockHtml = `
              <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; color: #1e293b;">
                <h2 style="color: #10b981; border-bottom: 2px solid #10b981; padding-bottom: 8px;">Payment Verified Successfully</h2>
                <p>Dear <strong>${order.customerName}</strong>,</p>
                <p>We are pleased to inform you that your payment of <strong>${payment.amount.toLocaleString()} XAF</strong> (TxID: ${payment.transactionReference}) for order <strong>${order.orderReference}</strong> has been verified by our finance team.</p>
                <div style="background: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 8px; padding: 16px; margin: 16px 0;">
                  <p style="margin: 0; font-size: 16px; font-weight: bold; color: #15803d;">Status: VERIFIED & COMPLETED</p>
                  <p style="margin: 4px 0 0 0; color: #166534;">Your digital products and download credentials are now fully active!</p>
                </div>
                <p style="text-align: center; margin: 24px 0;">
                  <a href="${process.env.APP_URL || ''}/?tab=order-tracking&order=${order.orderReference}&token=${order.accessToken}" 
                     style="background: #10b981; color: #ffffff; padding: 12px 24px; text-decoration: none; font-weight: bold; border-radius: 6px;">
                    Access & Download Your Textbooks Now →
                  </a>
                </p>
                <p style="font-size: 12px; color: #94a3b8;">KRR Group — Yaoundé, Cameroon | Contact: +237 671 063 511</p>
              </div>
            `;
          await sendEmail(order.customerEmail, unlockSubject, unlockText, unlockHtml);
        } catch (emailErr) {
          console.warn('[VERIFICATION_NOTIFY_ERROR]', emailErr);
        }

        return res.json({
          success: true,
          message: `Payment approved and order ${order.orderReference} unlocked.`
        });
      } else {
        try {
          await db.insert(auditLogs).values({
            userId: req.dbUser?.uid || 'admin',
            userEmail: reviewerEmail,
            action: 'REJECT_PAYMENT',
            details: `Rejected payment #${payment.id} for order ${order.orderReference}. Reason: ${rejectionReason}`
          });
        } catch (auditErr: any) {
          console.warn('[AUDIT_LOG_WARN]', auditErr.message);
        }

        // Notify customer of rejection with reason
        try {
          const rejectSubject = `[KRR Group] Payment Verification Notice — Ref: ${order.orderReference}`;
          const rejectText = `Dear ${order.customerName},\nOur finance team reviewed your transaction submission (TxID: ${payment.transactionReference}) for order ${order.orderReference}, but was unable to confirm the funds.\nReason: ${rejectionReason}\nPlease re-submit at: ${process.env.APP_URL || ''}/?tab=order-tracking&order=${order.orderReference}&token=${order.accessToken}`;
          const rejectHtml = `
              <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; color: #1e293b;">
                <h2 style="color: #ef4444; border-bottom: 2px solid #ef4444; padding-bottom: 8px;">Payment Verification Update</h2>
                <p>Dear <strong>${order.customerName}</strong>,</p>
                <p>Our finance team reviewed your transaction submission (TxID: ${payment.transactionReference}) for order <strong>${order.orderReference}</strong>, but was unable to confirm the funds with the following reason:</p>
                <div style="background: #fef2f2; border: 1px solid #fecaca; border-radius: 8px; padding: 16px; margin: 16px 0; color: #991b1b;">
                  <strong>Reason for rejection:</strong><br/>
                  ${rejectionReason}
                </div>
                <p>Please double-check your transaction ID or mobile transfer receipt and re-submit your proof of payment at:</p>
                <p style="text-align: center; margin: 24px 0;">
                  <a href="${process.env.APP_URL || ''}/?tab=order-tracking&order=${order.orderReference}&token=${order.accessToken}" 
                     style="background: #f59e0b; color: #0f172a; padding: 12px 24px; text-decoration: none; font-weight: bold; border-radius: 6px;">
                    Re-Submit Payment Details →
                  </a>
                </p>
                <p style="font-size: 12px; color: #94a3b8;">For immediate assistance, please reach our Yaoundé accounting desk at +237 671 063 511.</p>
              </div>
            `;
          await sendEmail(order.customerEmail, rejectSubject, rejectText, rejectHtml);
        } catch (emailErr) {
          console.warn('[REJECTION_NOTIFY_ERROR]', emailErr);
        }

        return res.json({
          success: true,
          message: `Payment rejected. Customer notified with specified reason.`
        });
      }
    } catch (err: any) {
      console.error('[ADMIN_VERIFY_PAYMENT_ERROR]', err);
      return sendPublishError(res, err);
    }
  });
}
