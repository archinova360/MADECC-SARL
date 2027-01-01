import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  ADMIN_SMTP_USER_EMAIL,
  BUYER_HANDOVER_MANUAL_RECEIPT_NO,
  MANUAL_DOWNLOAD_FEE_XAF,
  OFFICIAL_PAYMENT_CONFIG,
  STANDARD_RECEIPT_FEE_XAF,
  TARGET_OFFICIAL_DOMAIN,
  verifyServerReceiptDownloadAllowed
} from './paymentDomain';

export interface BuyerHandoverOptions {
  buyerName?: string;
  buyerCompany?: string;
  buyerDomain?: string;
  sellerName?: string;
  sellerEmail?: string;
}

export function generateBuyerHandoverManualPdf(options: BuyerHandoverOptions = {}): jsPDF {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4'
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 14;
  const contentWidth = pageWidth - margin * 2;
  const totalPages = 4;

  const darkNavy: [number, number, number] = [15, 23, 42];
  const deepBlue: [number, number, number] = [30, 58, 138];
  const amberGold: [number, number, number] = [217, 119, 6];
  const emeraldGreen: [number, number, number] = [5, 150, 105];
  const lightBg: [number, number, number] = [248, 250, 252];
  const borderGray: [number, number, number] = [203, 213, 225];

  const buyerNameLabel = options.buyerName?.trim() || '[Authorized Buyer Name]';
  const buyerCompanyLabel = options.buyerCompany?.trim() || '[New Owner Brand / Company Name]';
  const buyerDomainLabel = options.buyerDomain?.trim() || '[https://your-new-brand.com]';
  const sellerNameLabel = options.sellerName?.trim() || 'Eric Kreboya';
  const sellerEmailLabel = options.sellerEmail?.trim() || ADMIN_SMTP_USER_EMAIL;
  const mtnNumbers = (OFFICIAL_PAYMENT_CONFIG?.mtnMomoNumbers || ['671063511', '683316486']).join(', ');
  const omNumbers = (OFFICIAL_PAYMENT_CONFIG?.orangeMoneyNumbers || ['689115595', '640194505']).join(', ');
  const issuedDate = new Date().toLocaleDateString('en-GB', {
    year: 'numeric',
    month: 'long',
    day: 'numeric'
  });

  const drawHeaderFooter = (pageDoc: jsPDF, pageNum: number) => {
    pageDoc.setFillColor(...deepBlue);
    pageDoc.rect(0, 0, pageWidth, 5, 'F');

    pageDoc.setFillColor(...amberGold);
    pageDoc.rect(0, 5, pageWidth, 1.5, 'F');

    pageDoc.setDrawColor(...borderGray);
    pageDoc.setLineWidth(0.4);
    pageDoc.line(margin, pageHeight - 13, pageWidth - margin, pageHeight - 13);

    pageDoc.setFont('helvetica', 'normal');
    pageDoc.setFontSize(8.2);
    pageDoc.setTextColor(71, 85, 105);
    pageDoc.text(
      `BUYER BRAND HANDOVER MANUAL (A4 PDF) — v4.1 | ${MANUAL_DOWNLOAD_FEE_XAF} XAF Edition`,
      margin,
      pageHeight - 7.5
    );
    pageDoc.text(
      `Handover Desk: ${sellerEmailLabel} | Page ${pageNum} of ${totalPages}`,
      pageWidth - margin,
      pageHeight - 7.5,
      { align: 'right' }
    );
  };

  // =========================================================================
  // PAGE 1: HANDOVER OVERVIEW & NO-CODE REBRANDING
  // =========================================================================
  drawHeaderFooter(doc, 1);

  doc.setFillColor(...darkNavy);
  doc.roundedRect(margin, 12, contentWidth, 40, 3, 3, 'F');

  doc.setFillColor(...emeraldGreen);
  doc.rect(margin + 2, 14, 2.2, 36, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15.2);
  doc.setTextColor(255, 255, 255);
  doc.text('BUYER BRAND HANDOVER MANUAL (A4 PDF)', margin + 8, 22);

  doc.setFontSize(9.5);
  doc.setTextColor(251, 191, 36);
  doc.text('VERSION 4.1 | REBRANDING, NEON AUTH, DEPLOYMENT & FRESHNESS CUTOVER', margin + 8, 29);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.3);
  doc.setTextColor(226, 232, 240);
  doc.text(
    `Prepared for: ${buyerNameLabel} (${buyerCompanyLabel}) | Target Domain: ${buyerDomainLabel}`,
    margin + 8,
    36
  );
  doc.text(
    `Ref: ${BUYER_HANDOVER_MANUAL_RECEIPT_NO} | React + TypeScript + Express + Neon PostgreSQL | Issued: ${issuedDate}`,
    margin + 8,
    42.5
  );

  let y = 57;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.5);
  doc.setTextColor(...darkNavy);
  doc.text('1. Executive Handover Scope (v4.1 Production Architecture)', margin, y);
  y += 4.5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.4);
  doc.setTextColor(30, 41, 59);
  const introText =
    `This v4.1 handover manual provides ${buyerCompanyLabel} with accurate, verified steps to transfer brand identity, ` +
    'Mobile Money / Orange Money settlement accounts, SMTP mail, Neon PostgreSQL (with Argon2id credentials and one-time Super Admin claim), ' +
    'Vercel/Netlify/Express serverless deployments, PWA anti-stale build freshness, WordPress packages, AdSense verification without ' +
    'placeholder ad boxes, and accessible navigation (A / A+ / A++ text sizing and responsive mobile drawer).';
  const splitIntro = doc.splitTextToSize(introText, contentWidth);
  doc.text(splitIntro, margin, y);
  y += splitIntro.length * 4.2 + 3.5;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.5);
  doc.setTextColor(...darkNavy);
  doc.text('2. No-Code Rebranding in the 11-Category Admin Dashboard (#admin)', margin, y);
  y += 3;

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    theme: 'grid',
    headStyles: {
      fillColor: deepBlue,
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 8.2
    },
    bodyStyles: {
      fontSize: 7.7,
      cellPadding: 2,
      textColor: [15, 23, 42]
    },
    columnStyles: {
      0: { cellWidth: 42, fontStyle: 'bold' },
      1: { cellWidth: 53 },
      2: { cellWidth: 'auto' }
    },
    head: [['Brand & Platform Element', 'Admin Dashboard Path', 'What Buyer Updates (No Code)']],
    body: [
      ['Site Name, Logo, Colors & Legal', '08. Website CMS > Global Site Branding & Settings', 'Update Company Name, Tagline, RCCM/NIU Tax ID, Logo/Favicon URLs, brand colors, office address, and phones.'],
      ['Hero, Pages & SEO Meta', '08. Website CMS > Page Builder / Home Hero Sliders', 'Replace homepage headlines, video/image reels, SEO meta tags, and page section blocks using staging & revisions.'],
      ['Services, FAQ & Legal Policies', '02. Corporate + 08. Website CMS > Services / Legal Pages', 'Edit services, Privacy Policy, Terms, Cookie Policy, Disclaimer, Data Deletion & FAQ entries.'],
      ['Projects, Tenders & Bookstore', '03. ERP + 05. Commerce > Projects / Tenders / KRR Bookstore', 'Publish buyer projects, site photos/videos (up to 10 GB), contractor tenders, and digital manuals/books.'],
      ['AdSense Publisher Settings', '08. Website CMS > Analytics & AdSense', 'Replace ca-pub ID and public/ads.txt entry. Public pages intentionally ship with zero blank placeholder boxes.'],
      ['Staff Roles & Client Portal', '10. People, HR + 03. ERP > Staff Access / Client Portal', 'Rotate administrator credentials, revoke seller access, and onboard buyer staff and clients.'],
      ['Maintenance & Manuals Hub', '07. Documents > Manuals Hub + 11. Platform > Maintenance', 'Manage non-intrusive maintenance notices and personalize/issue updated 999 XAF handover PDFs.']
    ]
  });

  y = (doc as any).lastAutoTable.finalY + 6;

  doc.setFillColor(240, 253, 244);
  doc.setDrawColor(...emeraldGreen);
  doc.setLineWidth(0.5);
  doc.roundedRect(margin, y, contentWidth, 21, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.8);
  doc.setTextColor(6, 95, 70);
  doc.text('MULTI-TENANT WORKSPACE SUPPORT (11. PLATFORM > SAAS CONTROL PLANE)', margin + 4, y + 5.8);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.9);
  doc.setTextColor(20, 83, 45);
  doc.text(
    doc.splitTextToSize(
      'The platform supports isolated tenant workspaces so the buyer can operate either a single flagship brand or white-label sub-brands with separate logos, plans, and billing records.',
      contentWidth - 8
    ),
    margin + 4,
    y + 11
  );

  // =========================================================================
  // PAGE 2: PAYMENT DOMAIN CONSTANTS & REAL FILE HANDOVER MAP
  // =========================================================================
  doc.addPage();
  drawHeaderFooter(doc, 2);

  y = 14;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(...darkNavy);
  doc.text('3. Transferring Payment Numbers, Pricing & Domain (src/utils/paymentDomain.ts)', margin, y);
  y += 4.5;

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    theme: 'striped',
    headStyles: {
      fillColor: darkNavy,
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 8.2
    },
    bodyStyles: {
      fontSize: 7.7,
      cellPadding: 2,
      textColor: [15, 23, 42]
    },
    columnStyles: {
      0: { cellWidth: 50, fontStyle: 'bold' },
      1: { cellWidth: 42 },
      2: { cellWidth: 'auto' }
    },
    head: [['Constant / Key', 'Current Value', 'Buyer Cutover Action']],
    body: [
      ['TARGET_OFFICIAL_DOMAIN', TARGET_OFFICIAL_DOMAIN, `Switch to ${buyerDomainLabel} for QR verification URLs and canonicals.`],
      ['MANUAL_DOWNLOAD_FEE_XAF', `${MANUAL_DOWNLOAD_FEE_XAF} XAF`, 'Controls fee for Navigation Manual & Buyer Handover Manual PDFs.'],
      ['STANDARD_RECEIPT_FEE_XAF', `${STANDARD_RECEIPT_FEE_XAF} XAF`, 'Controls fee for Certified Receipts, BOQs, Cost Guides & Contracts.'],
      ['ADMIN_SMTP_USER_EMAIL', sellerEmailLabel, 'Replace with buyer primary admin notification email.'],
      ['OFFICIAL_PAYMENT_CONFIG.mtnMomoNumbers', `[${mtnNumbers}]`, 'Replace with buyer MTN Mobile Money receiver lines.'],
      ['OFFICIAL_PAYMENT_CONFIG.orangeMoneyNumbers', `[${omNumbers}]`, 'Replace with buyer Orange Money receiver lines.'],
      ['OFFICIAL_PAYMENT_CONFIG.bank', 'UBA / Afriland IBAN', 'Update corporate bankName, accountName, and ibanRib.']
    ]
  });

  y = (doc as any).lastAutoTable.finalY + 7;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(...darkNavy);
  doc.text('4. Key Repository File Map (Current Production Build)', margin, y);
  y += 3.5;

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    theme: 'grid',
    headStyles: {
      fillColor: deepBlue,
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 8.2
    },
    bodyStyles: {
      fontSize: 7.5,
      cellPadding: 1.9,
      textColor: [15, 23, 42]
    },
    columnStyles: {
      0: { cellWidth: 64, fontStyle: 'bold' },
      1: { cellWidth: 'auto' }
    },
    head: [['Repository Path', 'Responsibility']],
    body: [
      ['api/index.js & api/_server.cjs', 'Vercel ESM serverless entrypoint bundling Express routes (legacy api/index.cjs removed).'],
      ['netlify/functions/api.ts & netlify.toml', 'Netlify Functions v2 handler plus anti-stale Cache-Control headers.'],
      ['server.ts & src/server/app.ts', 'Express server, GET /api/version, /ads.txt handler, and no-cache HTML delivery.'],
      ['src/db/ensureEnterpriseAuthTables.ts', 'Idempotent Neon PostgreSQL schema creation & safe self-healing for users/credentials/roles.'],
      ['src/server/enterprise/enterpriseAuthRoutes.ts', 'Argon2id authentication, allowlist-gated Super Admin claim & OTP email verification.'],
      ['vite.config.ts, public/sw-extra.js & src/main.tsx', 'Build-time dist/version.json, Workbox NetworkOnly/NetworkFirst rules & auto-reload on new deploy.'],
      ['src/lib/ThemeContext.tsx & src/index.css', 'Light/Dark mode plus local A / A+ / A++ text size (data-text-size) and overflow-x: clip layout.'],
      ['src/components/Navbar.tsx & MobileNavDrawer.tsx', 'Responsive header, scrollable dropdowns, deduplicated mobile drawer, manuals & policy links.'],
      ['src/utils/navigationGuidePdf.ts & buyerHandoverPdf.ts', 'Generators for the two 999 XAF A4 PDF manuals (server-verified download gate).'],
      ['wordpress/packages/*.zip', 'WordPress theme & core sync plugin with filemtime() cache-busting and REST no-cache headers.'],
      ['index.html & public/ads.txt', 'HTML meta tags, Google AdSense verification tag, public-only script loader & ads.txt.']
    ]
  });

  // =========================================================================
  // PAGE 3: INFRASTRUCTURE, NEON AUTH, ENV VARS & ANTI-STALE FRESHNESS
  // =========================================================================
  doc.addPage();
  drawHeaderFooter(doc, 3);

  y = 14;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(...darkNavy);
  doc.text('5. Environment Variables & Infrastructure Cutover', margin, y);
  y += 4;

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    theme: 'grid',
    headStyles: {
      fillColor: darkNavy,
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 8.2
    },
    bodyStyles: {
      fontSize: 7.7,
      cellPadding: 2,
      textColor: [15, 23, 42]
    },
    columnStyles: {
      0: { cellWidth: 56, fontStyle: 'bold' },
      1: { cellWidth: 'auto' }
    },
    head: [['Environment Variable', 'Provider & Handover Action (Never Commit Secrets)']],
    body: [
      ['DATABASE_URL', 'Neon Serverless PostgreSQL connection string. Schema self-heals on boot & claim; run Drizzle sync for full updates.'],
      ['SUPER_ADMIN_TEMP_PASSWORD', 'One-time server-side bootstrap secret for Claim Super Admin Portal. Remove or rotate after claiming.'],
      ['SMTP_HOST / SMTP_PORT / SMTP_USER / SMTP_PASS', 'Transactional SMTP credentials for OTP verification, payment OK alerts, and maintenance notices.'],
      ['JWT_SECRET / SESSION_SECRET', 'Generate fresh cryptographic signing keys in Vercel/Netlify/Cloud Run environment settings.'],
      ['CLOUDINARY_CLOUD_NAME / API_KEY / API_SECRET', 'Buyer Cloudinary account powering signed direct chunked media uploads and optimized delivery.'],
      ['SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY', 'Buyer Supabase Storage bucket supporting TUS resumable transfers up to 10 GB.'],
      ['VITE_FIREBASE_* (Optional Client Auth)', 'Update if using Firebase Auth alongside Neon PostgreSQL enterprise credentials.']
    ]
  });

  y = (doc as any).lastAutoTable.finalY + 7;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(...darkNavy);
  doc.text('6. Deployment Freshness & AdSense Readiness Verification', margin, y);
  y += 4;

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    theme: 'plain',
    bodyStyles: {
      fontSize: 8,
      cellPadding: 2,
      textColor: [15, 23, 42]
    },
    columnStyles: {
      0: { cellWidth: 52, fontStyle: 'bold', textColor: deepBlue },
      1: { cellWidth: 'auto' }
    },
    body: [
      ['Verify Live Build Version:', 'Open GET /version.json and GET /api/version after every deploy; confirm both return the newest buildId.'],
      ['Vercel / Netlify Headers:', 'Confirm vercel.json & netlify.toml keep no-store headers on index.html, version.json, sw.js & /api/*.'],
      ['AdSense Policy Check:', 'Confirm /ads.txt returns HTTP 200 plain text, public pages show zero blank ad placeholder boxes, and private routes (/admin, /login, /portal, /verify) load zero ad scripts.'],
      ['Accessibility Spot Check:', 'Test A / A+ / A++ text sizing, light/dark contrast, and 320px–1440px viewports with zero horizontal overflow.'],
      ['Manuals & Payments Desk:', `MTN MoMo: ${mtnNumbers} | Orange Money: ${omNumbers} | Admin: ${sellerEmailLabel}`]
    ]
  });

  // =========================================================================
  // PAGE 4: 15-MINUTE LAUNCH CHECKLIST & OWNERSHIP TRANSFER CERTIFICATE
  // =========================================================================
  doc.addPage();
  drawHeaderFooter(doc, 4);

  y = 14;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(...darkNavy);
  doc.text('7. Post-Handover Launch Checklist', margin, y);
  y += 4.5;

  const checklistItems = [
    '[  ] Step 1 — Brand Identity: Open #admin > 08. Website CMS > Global Site Branding and update Name, Logo, Colors, RCCM/NIU, Offices & Phones.',
    '[  ] Step 2 — Payment & Domain: Update src/utils/paymentDomain.ts (MTN MoMo, Orange Money, Bank IBAN, Domain & ADMIN_SMTP_USER_EMAIL).',
    '[  ] Step 3 — Neon & Secrets: Set buyer DATABASE_URL, SUPER_ADMIN_TEMP_PASSWORD, SMTP_*, Cloudinary, Supabase & JWT secrets in host env.',
    '[  ] Step 4 — Claim Super Admin & Verify API: Complete one-time Claim Super Admin Portal and verify GET /api/enterprise-auth/status & /api/version.',
    '[  ] Step 5 — AdSense & Accessibility: Update public/ads.txt & publisher ID if applicable; verify zero placeholder ad boxes & A/A+/A++ sizing.',
    '[  ] Step 6 — DNS, WordPress & PWA: Point custom domain HTTPS, upload updated wordpress/packages/*.zip if using WP, and confirm live buildId matches.'
  ];

  doc.setFillColor(...lightBg);
  doc.setDrawColor(...borderGray);
  doc.roundedRect(margin, y, contentWidth, 51, 2, 2, 'FD');

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.9);
  doc.setTextColor(15, 23, 42);
  let cy = y + 6.5;
  checklistItems.forEach((item) => {
    const wrapped = doc.splitTextToSize(item, contentWidth - 8);
    doc.text(wrapped, margin + 4, cy);
    cy += wrapped.length * 4.2 + 1.8;
  });

  y += 58;

  // Official Ownership Transfer Certificate Box
  doc.setFillColor(254, 243, 199);
  doc.setDrawColor(...amberGold);
  doc.setLineWidth(0.7);
  doc.roundedRect(margin, y, contentWidth, 68, 2.5, 2.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(146, 64, 14);
  doc.text('WEBSITE OWNERSHIP TRANSFER & BRAND HANDOVER CERTIFICATE', margin + 5, y + 8.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.4);
  doc.setTextColor(120, 53, 15);
  const certBody =
    'This certificate records the technical transfer of the web application frontend, serverless Express/Vercel/Netlify API handlers, ' +
    'Neon PostgreSQL authentication & schema modules, 11-category Admin Dashboard, PWA freshness pipeline, WordPress sync packages, ' +
    'and direct media upload integrations to the authorized buyer listed below.';
  doc.text(doc.splitTextToSize(certBody, contentWidth - 10), margin + 5, y + 15);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.3);
  doc.text(`Transferring Administrator: ${sellerNameLabel} (${sellerEmailLabel} | +237 671 063 511)`, margin + 5, y + 32);
  doc.text(`Authorized Buyer: ${buyerNameLabel}`, margin + 5, y + 38.5);
  doc.text(`Buyer Company / Brand: ${buyerCompanyLabel}`, margin + 5, y + 45);
  doc.text(`Target Production Domain: ${buyerDomainLabel}`, margin + 5, y + 51.5);

  doc.setFont('helvetica', 'normal');
  doc.text('Seller Signature: _____________________________      Buyer Signature: _____________________________', margin + 5, y + 61.5);

  return doc;
}

export function forceDownloadBuyerHandoverManualPdf(options: BuyerHandoverOptions = {}): void {
  const doc = generateBuyerHandoverManualPdf(options);
  doc.save('Website_Buyer_Brand_Customization_Handover_Manual_A4.pdf');
}

export async function downloadBuyerHandoverManualPdf(options: BuyerHandoverOptions = {}): Promise<void> {
  const verification = await verifyServerReceiptDownloadAllowed(BUYER_HANDOVER_MANUAL_RECEIPT_NO);
  if (verification.allowed) {
    forceDownloadBuyerHandoverManualPdf(options);
    return;
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('madecc:open-manual-payment-gate', {
        detail: {
          manualType: 'buyer_handover_manual',
          options
        }
      })
    );
  }
}
