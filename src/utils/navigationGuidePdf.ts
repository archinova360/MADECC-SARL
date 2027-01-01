import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  ADMIN_SMTP_USER_EMAIL,
  BUYER_HANDOVER_MANUAL_RECEIPT_NO,
  MANUAL_DOWNLOAD_FEE_XAF,
  NAVIGATION_MANUAL_RECEIPT_NO,
  OFFICIAL_PAYMENT_CONFIG,
  STANDARD_RECEIPT_FEE_XAF,
  TARGET_OFFICIAL_DOMAIN,
  verifyServerReceiptDownloadAllowed
} from './paymentDomain';

export interface NavigationGuideOptions {
  includeMetaReviewerProtocol?: boolean;
  generatedBy?: string;
}

export function generateWebsiteNavigationGuidePdf(options: NavigationGuideOptions = {}): jsPDF {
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
  const lightBg: [number, number, number] = [248, 250, 252];
  const borderGray: [number, number, number] = [203, 213, 225];
  const emeraldGreen: [number, number, number] = [5, 150, 105];

  const mtnNumbers = (OFFICIAL_PAYMENT_CONFIG?.mtnMomoNumbers || ['671063511', '683316486']).join(' / ');
  const omNumbers = (OFFICIAL_PAYMENT_CONFIG?.orangeMoneyNumbers || ['689115595', '640194505']).join(' / ');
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
      `MADECC GROUP — Navigation Manual (A4 PDF) v4.1 | ${MANUAL_DOWNLOAD_FEE_XAF} XAF Edition`,
      margin,
      pageHeight - 7.5
    );
    pageDoc.text(
      `Support: ${ADMIN_SMTP_USER_EMAIL} | Page ${pageNum} of ${totalPages}`,
      pageWidth - margin,
      pageHeight - 7.5,
      { align: 'right' }
    );
  };

  // =========================================================================
  // PAGE 1: COVER OVERVIEW, ACCESSIBILITY & PUBLIC DIRECTORY
  // =========================================================================
  drawHeaderFooter(doc, 1);

  doc.setFillColor(...darkNavy);
  doc.roundedRect(margin, 12, contentWidth, 38, 3, 3, 'F');

  doc.setFillColor(...amberGold);
  doc.rect(margin + 2, 14, 2.2, 34, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(255, 255, 255);
  doc.text('MADECC GROUP — NAVIGATION MANUAL (A4 PDF)', margin + 8, 22);

  doc.setFontSize(9.8);
  doc.setTextColor(251, 191, 36);
  doc.text('VERSION 4.1 | SIMPLIFIED PUBLIC NAVIGATION, ACCESSIBILITY & ADMIN GUIDE', margin + 8, 29);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(226, 232, 240);
  doc.text(
    `Domain: ${TARGET_OFFICIAL_DOMAIN} | Manual Fee: ${MANUAL_DOWNLOAD_FEE_XAF} XAF | Certified Receipts: ${STANDARD_RECEIPT_FEE_XAF.toLocaleString()} XAF`,
    margin + 8,
    36
  );
  doc.text(
    `Ref: ${NAVIGATION_MANUAL_RECEIPT_NO} | Issued: ${issuedDate}${options.generatedBy ? ` | Prepared by: ${options.generatedBy}` : ''}`,
    margin + 8,
    42.5
  );

  let y = 55;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.5);
  doc.setTextColor(...darkNavy);
  doc.text('1. Reader-Friendly Design, AdSense Readiness & Accessibility (New in v4.1)', margin, y);
  y += 4.5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.6);
  doc.setTextColor(30, 41, 59);
  const introText =
    `Welcome to the official MADECC GROUP website (${TARGET_OFFICIAL_DOMAIN}). Version 4.1 simplifies navigation for all devices ` +
    'and older visitors: base typography starts at 16px with a built-in Text Size switcher (A = 16px, A+ = 18px, A++ = 20px) in both ' +
    'the top header and mobile drawer, tap targets meet 44–50px height, and duplicate mobile links have been removed. All public pages ' +
    'are completely free of blank advertisement placeholder boxes while preserving publisher verification (/ads.txt, meta tag, and policy links).';
  const splitIntro = doc.splitTextToSize(introText, contentWidth);
  doc.text(splitIntro, margin, y);
  y += splitIntro.length * 4.3 + 3.5;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.5);
  doc.setTextColor(...darkNavy);
  doc.text('2. Public Website Directory & Policy Routes', margin, y);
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
      cellPadding: 1.9,
      textColor: [15, 23, 42]
    },
    columnStyles: {
      0: { cellWidth: 39, fontStyle: 'bold' },
      1: { cellWidth: 38 },
      2: { cellWidth: 'auto' },
      3: { cellWidth: 23 }
    },
    head: [['Portal / Page', 'Route / Tab Key', 'What Visitors Can Do', 'Access']],
    body: [
      ['Home & Overview', '#home', 'Company overview, services summary, and quick navigation links', 'Public'],
      ['Engineering Services', '#services', 'Construction, structural design, civil works & related services', 'Public'],
      ['Projects Portfolio', '#projects', 'Browse completed and active project details and specifications', 'Public'],
      ['Budget Calculator', '#budget-calculator', 'Quick estimate wizard and detailed cost breakdowns by region', 'Public'],
      ['Cost Guide 2026', '#construction-cost-guide', 'Reference prices for cement, rebar, aggregates & skilled labour', 'Public'],
      ['Request a Quote', '#request-a-quote', 'Submit project details and plans for a tailored estimate', 'Public'],
      ['Schedule Consultation', '#schedule-consultation', 'Book an office (Yaoundé HQ) or online engineering consultation', 'Public'],
      ['KRR Bookstore & Store', '#store', 'Browse and order textbooks, BOQ guides & digital manuals in XAF', 'Public'],
      ['Order Tracking', '#order-tracking', 'Check Mobile Money order status and access unlocked downloads', 'Public'],
      ['Tenders & Bidding', '#tenders', 'View open procurement notices and submit contractor proposals', 'Public'],
      ['Website Development', '#website-development', 'Corporate sites, client portals, MoMo stores & technical SEO', 'Public'],
      ['Client Portal', '#client-portal', 'Client login to track project progress, photos, milestones & invoices', 'Client Login'],
      ['Verify Document', '#verify', 'Validate receipt numbers (RCP-...) and contract tokens (CNT-...)', 'Public'],
      ['Engineering Insights', '#blog', 'Practical construction & regulatory articles (no blank ad boxes)', 'Public'],
      ['Developer APIs & SaaS', '#developers / #saas-cloud', 'REST API documentation, keys & multi-tenant workspace portal', 'Public / Key'],
      ['Walkthrough & Site Map', '#walkthrough-guide / #sitemap', 'Step-by-step tour, FAQ help hub, and full page index', 'Public'],
      ['Policies & Privacy', '#privacy / #terms / #cookies', 'Privacy Policy, Terms, Cookie Policy, Disclaimer & Data Deletion', 'Public'],
      ['Navigation Manual', '#navigation-manual', 'This interactive A4 manual and downloadable PDF edition', `${MANUAL_DOWNLOAD_FEE_XAF} XAF`],
      ['Buyer Handover Manual', '#buyer-handover-manual', 'Brand transfer, hosting cutover & certificate PDF edition', `${MANUAL_DOWNLOAD_FEE_XAF} XAF`]
    ]
  });

  // =========================================================================
  // PAGE 2: ADMINISTRATIVE DASHBOARD (11 CATEGORIES) & SUPER ADMIN ACCESS
  // =========================================================================
  doc.addPage();
  drawHeaderFooter(doc, 2);

  y = 14;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12.2);
  doc.setTextColor(...darkNavy);
  doc.text('3. Administrative Dashboard Architecture (11 Functional Categories)', margin, y);
  y += 4.5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.4);
  doc.setTextColor(51, 65, 85);
  doc.text(
    'Every Admin module is grouped into 11 non-overlapping categories with sidebar search filtering and keyboard quick jump (Cmd/Ctrl+K).',
    margin,
    y
  );
  y += 3.5;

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
      fontSize: 7.6,
      cellPadding: 2,
      textColor: [15, 23, 42]
    },
    columnStyles: {
      0: { cellWidth: 49, fontStyle: 'bold' },
      1: { cellWidth: 'auto' },
      2: { cellWidth: 33 }
    },
    head: [['Category', 'Included Modules & Tools', 'Main Focus']],
    body: [
      ['01. Overview & Intelligence', 'Command Center Overview, Analytics & KPIs, Construction Intelligence', 'Daily Overview'],
      ['02. Corporate & Governance', 'Business Profile & Legal Info, Divisions, Real Estate Hub, Compliance, Audit Trail', 'Governance'],
      ['03. Construction ERP & Ops', 'Projects, Client Directory, Client Portal Access, Site Progress, Media, Milestones, Materials, Fleet, Subcontractors, Workforce', 'Site Delivery'],
      ['04. Engineering & QS', 'QS & BOQ Studio, Quantity Take-Off (CAD), Structural Loads, Labour Calculator, ERP Estimator, BOQ Manager', 'Technical Estimates'],
      ['05. Commerce, CRM & Leads', 'KRR Bookstore Orders, Quote Requests, Consultations, Client Inquiries, Tenders CMS, Suppliers CMS', 'Sales & Leads'],
      ['06. Finance & Payments', 'Payment Confirmations (999 / 2,199 XAF Queue), Invoices, Receipt Generator, Receipt & Contract Ledger', 'Billing & OK Queue'],
      ['07. Documents & Manuals', 'Document Studio, Proposals, OHADA Contracts, Policies, Manuals Hub (999 XAF PDFs), CV & Letters', 'Official Documents'],
      ['08. Website CMS & SEO', 'Page Builder, Section Editor, Staging/Review, Revisions, Media & Video Libraries, Services/FAQ/Blog CMS, Legal Pages, SEO, Site Branding', 'No-Code CMS'],
      ['09. Marketing & Social', 'SEO & Social Media Publisher (role-isolated for social_media_reviewer accounts)', 'Social Publishing'],
      ['10. People, HR & Education', 'Staff Access & Roles, Team Directory, MINESEC Lesson Prep, Syllabus Manager', 'Team & Training'],
      ['11. Platform & Security', 'SaaS Control Plane, API Platform, Developer Portal CMS, Maintenance & Handover, TWA/cPanel, Security & Audit Logs', 'Cloud & Security']
    ]
  });

  y = (doc as any).lastAutoTable.finalY + 7;

  doc.setFillColor(...lightBg);
  doc.setDrawColor(...deepBlue);
  doc.setLineWidth(0.5);
  doc.roundedRect(margin, y, contentWidth, 31, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(...deepBlue);
  doc.text('4. Secure Super Admin Claim & Neon PostgreSQL Authentication', margin + 4, y + 6.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(30, 41, 59);
  const authText =
    'Administrative accounts are stored directly in Neon Serverless PostgreSQL (tables: users, user_credentials, user_roles, platform_ownership) ' +
    'with Argon2id password hashing. First-time ownership uses the one-time allowlist-gated Claim Super Admin Portal via either the server-side ' +
    'SUPER_ADMIN_TEMP_PASSWORD or an email verification code (OTP). Automatic schema self-healing runs safely on boot and during claim retries ' +
    'to keep legacy and current PostgreSQL schemas aligned without losing existing data.';
  doc.text(doc.splitTextToSize(authText, contentWidth - 8), margin + 4, y + 12.5);

  // =========================================================================
  // PAGE 3: PAYMENT UNLOCK FLOW, FRESHNESS CHECKS & MEDIA PIPELINE
  // =========================================================================
  doc.addPage();
  drawHeaderFooter(doc, 3);

  y = 14;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(...darkNavy);
  doc.text('5. Payment & PDF Download Unlock Workflow (999 XAF & 2,199 XAF)', margin, y);
  y += 4.5;

  const paymentSteps = [
    {
      title: `Step 1 — Choose Manual (${MANUAL_DOWNLOAD_FEE_XAF} XAF) or Certified Document (${STANDARD_RECEIPT_FEE_XAF.toLocaleString()} XAF)`,
      body: `Platform Manuals (${NAVIGATION_MANUAL_RECEIPT_NO} and ${BUYER_HANDOVER_MANUAL_RECEIPT_NO}) require ${MANUAL_DOWNLOAD_FEE_XAF} XAF. Certified Receipts, BOQs, Cost Guides, and Contracts require ${STANDARD_RECEIPT_FEE_XAF.toLocaleString()} XAF before download unlocks.`
    },
    {
      title: 'Step 2 — Transfer via MTN Mobile Money or Orange Money',
      body: `Send the exact amount to MTN MoMo (${mtnNumbers}) or Orange Money (${omNumbers}), then submit your sender number and transaction reference inside the payment modal.`
    },
    {
      title: 'Step 3 — Administrator Verification & SMTP Dispatch',
      body: `Your request enters PENDING_ADMIN_CONFIRMATION. The administrator checks funds inside Admin > 06. Finance & Payments > Payment Confirmations and clicks Confirm & Press OK, triggering email confirmation via ${ADMIN_SMTP_USER_EMAIL}.`
    },
    {
      title: 'Step 4 — Instant Download Unlock & Public Verification',
      body: 'Once Neon PostgreSQL confirms ADMIN_CONFIRMED with a positive payment amount, the PDF download button unlocks immediately. Receipts can be verified anytime on #verify.'
    }
  ];

  paymentSteps.forEach((step) => {
    doc.setFillColor(...lightBg);
    doc.setDrawColor(...borderGray);
    doc.roundedRect(margin, y, contentWidth, 20, 1.5, 1.5, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(...deepBlue);
    doc.text(step.title, margin + 3.5, y + 5.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.9);
    doc.setTextColor(30, 41, 59);
    doc.text(doc.splitTextToSize(step.body, contentWidth - 7), margin + 3.5, y + 10.5);

    y += 22.5;
  });

  y += 4;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(...darkNavy);
  doc.text('6. Live Build Freshness, PWA Updates & Direct Media Uploads', margin, y);
  y += 4;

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
      0: { cellWidth: 48, fontStyle: 'bold' },
      1: { cellWidth: 'auto' }
    },
    head: [['Platform Capability', 'How It Works in Production']],
    body: [
      ['Always-Fresh Deployments', 'Every build writes dist/version.json and exposes GET /api/version. HTML pages, manifest, and API routes return no-store/no-cache headers across Vercel, Netlify, and Express.'],
      ['PWA Auto-Update', 'Service worker uses NetworkOnly for /api/* and /version.json, NetworkFirst for HTML navigations, clears stale caches on activate, and reloads automatically when a new build ID is published.'],
      ['WordPress Theme & Plugin', 'WordPress packages append filemtime() asset versions and send no-cache REST headers so connected WordPress pages stay in sync with the latest release.'],
      ['Large File Uploads (Up to 10 GB)', 'Signed direct Cloudinary chunked uploads and Supabase Storage TUS resumable transfers bypass serverless request size limits.'],
      ['Accessible Text Sizing', 'Visitors can switch between Normal (16px), Large (18px), and Larger (20px) text using A / A+ / A++ in the header or mobile menu; preference saves locally in the browser.'],
      ['Clean Public Reading Layout', 'All public pages contain zero blank advertisement placeholder boxes. Only legitimate publisher verification metadata, /ads.txt, and privacy disclosures remain active.']
    ]
  });

  // =========================================================================
  // PAGE 4: MOBILE & DESKTOP CHECKLIST, SECURITY & OFFICIAL CONTACTS
  // =========================================================================
  doc.addPage();
  drawHeaderFooter(doc, 4);

  y = 14;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(...deepBlue);
  doc.text('7. Quick Navigation Guide for Mobile, Tablet & Desktop Visitors', margin, y);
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
      fontSize: 7.8,
      cellPadding: 2,
      textColor: [15, 23, 42]
    },
    columnStyles: {
      0: { cellWidth: 42, fontStyle: 'bold' },
      1: { cellWidth: 'auto' }
    },
    head: [['Device / Screen Size', 'Where to Find Menus, Manuals, Text Size & Policies']],
    body: [
      ['Phones (320px–639px)', 'Tap the top-right A+ button to enlarge text, Moon/Sun for Dark or Light mode, or the Menu button (48px target) for Main Menu, Tools, PDF Manuals, Policies & Language (EN/FR).'],
      ['Tablets (640px–1279px)', 'Uses the spacious slide-out navigation drawer so top bar labels never wrap or crowd. Every button and policy link provides at least 44px touch height.'],
      ['Desktops (1280px+)', 'Direct top links for core pages plus scrollable Tools and Company dropdown menus, Client Portal button, A/A+/A++ text size toggle, Theme toggle, and EN/FR switch.'],
      ['Footer on All Devices', 'Clear Quick Links including both 999 XAF PDF manuals, full phone/email contacts, simplified newsletter verification (2 + 3), and direct Privacy, Cookie, Terms, Disclaimer, FAQ & Data Deletion links.']
    ]
  });

  y = (doc as any).lastAutoTable.finalY + 7;

  // Security Notice Box
  doc.setFillColor(254, 243, 199);
  doc.setDrawColor(217, 119, 6);
  doc.setLineWidth(0.5);
  doc.roundedRect(margin, y, contentWidth, 23, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.2);
  doc.setTextColor(146, 64, 14);
  doc.text('SECURITY & PRIVACY NOTICE', margin + 4, y + 6);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(120, 53, 15);
  const secText =
    'Passwords, API keys, database URLs, and temporary admin passwords are never included in frontend code or downloadable PDFs. ' +
    `Authorized reviewers and staff request access securely via ${ADMIN_SMTP_USER_EMAIL} or the official phone desk below.`;
  doc.text(doc.splitTextToSize(secText, contentWidth - 8), margin + 4, y + 11.5);

  y += 29;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.5);
  doc.setTextColor(...darkNavy);
  doc.text('8. Official Support, Payment & Corporate Contacts', margin, y);
  y += 4;

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    theme: 'plain',
    bodyStyles: {
      fontSize: 8.2,
      cellPadding: 2,
      textColor: [15, 23, 42]
    },
    columnStyles: {
      0: { cellWidth: 52, fontStyle: 'bold', textColor: deepBlue },
      1: { cellWidth: 'auto' }
    },
    body: [
      ['Official Email & SMTP Desk:', ADMIN_SMTP_USER_EMAIL],
      ['MTN Mobile Money (MoMo):', `${mtnNumbers} (Manuals: ${MANUAL_DOWNLOAD_FEE_XAF} XAF | Receipts: ${STANDARD_RECEIPT_FEE_XAF.toLocaleString()} XAF)`],
      ['Orange Money (OM):', `${omNumbers} (Unlocks after Admin confirmation)`],
      ['Phone & WhatsApp Desk:', '+237 671 063 511 / +237 683 316 486 / +237 640 194 505'],
      ['Website & Office Location:', `${TARGET_OFFICIAL_DOMAIN} | Mbankolo, Yaoundé, Cameroon`]
    ]
  });

  y = (doc as any).lastAutoTable.finalY + 8;

  doc.setFillColor(...lightBg);
  doc.setDrawColor(...emeraldGreen);
  doc.roundedRect(margin, y, contentWidth, 16, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.6);
  doc.setTextColor(...emeraldGreen);
  doc.text(`EDITION SUMMARY: NAVIGATION MANUAL (A4 PDF) — VERSION 4.1 | ${issuedDate}`, margin + 4, y + 6);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(51, 65, 85);
  doc.text(
    `© ${new Date().getFullYear()} MADECC GROUP. All rights reserved. Issued via verified platform download gate (${NAVIGATION_MANUAL_RECEIPT_NO}).`,
    margin + 4,
    y + 11.5
  );

  return doc;
}

export function forceDownloadWebsiteNavigationGuidePdf(options: NavigationGuideOptions = {}): void {
  const doc = generateWebsiteNavigationGuidePdf(options);
  doc.save('MADECC_Group_Website_Navigation_Manual_A4.pdf');
}

export async function downloadWebsiteNavigationGuidePdf(options: NavigationGuideOptions = {}): Promise<void> {
  const verification = await verifyServerReceiptDownloadAllowed(NAVIGATION_MANUAL_RECEIPT_NO);
  if (verification.allowed) {
    forceDownloadWebsiteNavigationGuidePdf(options);
    return;
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('madecc:open-manual-payment-gate', {
        detail: {
          manualType: 'navigation_manual',
          options
        }
      })
    );
  }
}
