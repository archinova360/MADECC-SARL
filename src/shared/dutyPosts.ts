export type DutyCadence = 'DAILY' | 'WEEKLY' | 'MONTHLY';

export interface DutyModuleLink {
  label: string;
  description: string;
  route: string; // e.g. '/admin?section=erp-inventory' or '/enterprise-control' or '/tenders'
  requiresAdminStudio?: boolean;
}

export interface DutyPostDefinition {
  slug: string;
  label: string;
  shortLabel: string;
  path: string;
  requiredPermission: string;
  department: string;
  reportingTo: string;
  description: string;
  mission: string;
  dutyTypes: { code: string; label: string }[];
  dailyDuties: string[];
  weeklyDuties: string[];
  monthlyDuties: string[];
  moduleLinks: DutyModuleLink[];
  recordSources: string;
}

export const DUTY_POSTS: DutyPostDefinition[] = [
  {
    slug: 'admin',
    label: 'Super Admin & Control Center',
    shortLabel: 'Super Admin',
    path: '/enterprise-control',
    requiredPermission: 'platform:manage',
    department: 'Executive',
    reportingTo: 'Board / Platform Owner',
    description: 'Ownership, identity, RBAC, domains, security, and platform settings.',
    mission:
      'Maintain ultimate governance, identity security, RBAC assignments, multi-domain routing, and operational supervision across all 13 MADECC GROUP duty posts.',
    dutyTypes: [
      { code: 'GOVERNANCE', label: 'Governance Action' },
      { code: 'SECURITY_REVIEW', label: 'Security Review' },
      { code: 'ACCESS_APPROVAL', label: 'Access Approval' },
      { code: 'TASK', label: 'Executive Task' },
    ],
    dailyDuties: [
      'Review active sessions and failed login events in the Audit & Sessions tab.',
      'Monitor open escalated tasks across all 13 departmental duty posts.',
      'Approve or triage pending client payments and high-priority executive requests.',
    ],
    weeklyDuties: [
      'Audit staff account status, pending invitations, and role permission changes.',
      'Verify domain DNS/SSL health and review live publishing deployment status.',
      'Review departmental daily checklist completion rates with unit leads.',
    ],
    monthlyDuties: [
      'Confirm authorized Super Admin allowlist accuracy and rotate any stale sessions.',
      'Reconcile executive KPIs across HR, Finance, Projects, and Real Estate.',
      'Review security monitoring logs, database backups, and handover documentation.',
    ],
    moduleLinks: [
      {
        label: 'Enterprise Control Center',
        description: 'Ownership, staff provisioning, RBAC roles, domains, and live audit logs.',
        route: '/enterprise-control',
      },
      {
        label: 'Command Center Overview',
        description: 'Executive summary across projects, inquiries, orders, and publishing.',
        route: '/admin?section=command-center',
        requiresAdminStudio: true,
      },
      {
        label: 'Executive Analytics & KPIs',
        description: 'Platform-wide analytics, revenue indicators, and operational trends.',
        route: '/admin?section=analytics',
        requiresAdminStudio: true,
      },
      {
        label: 'Security & Threat Monitoring',
        description: 'Threat rules, login protections, and platform security diagnostics.',
        route: '/admin?section=security-monitoring',
        requiresAdminStudio: true,
      },
    ],
    recordSources: 'users, roles, domain_settings, auth_sessions, login_audit_logs',
  },
  {
    slug: 'hr',
    label: 'Human Resources Portal',
    shortLabel: 'HR Portal',
    path: '/portal/hr',
    requiredPermission: 'hr:access',
    department: 'Human Resources',
    reportingTo: 'Super Admin & General Manager',
    description: 'Staff records, recruitment, attendance, leave, and performance.',
    mission:
      'Keep every staff record accurate, manage onboarding invitations, oversee workforce attendance, track leave and recruitment, and publish internal HR notices.',
    dutyTypes: [
      { code: 'LEAVE', label: 'Leave Request' },
      { code: 'RECRUITMENT', label: 'Recruitment' },
      { code: 'ATTENDANCE', label: 'Attendance Follow-up' },
      { code: 'PERFORMANCE', label: 'Performance Review' },
      { code: 'ONBOARDING', label: 'Staff Onboarding' },
      { code: 'TASK', label: 'HR Task' },
    ],
    dailyDuties: [
      'Review worker attendance logs and flag unexcused absences or overtime variances.',
      'Follow up on pending staff account activation invitations.',
      'Process incoming leave requests, sick notices, and staffing inquiries.',
    ],
    weeklyDuties: [
      'Update recruitment pipeline entries and schedule candidate interviews.',
      'Verify department assignments and job descriptions for active staff profiles.',
      'Publish relevant team announcements and workplace safety reminders.',
    ],
    monthlyDuties: [
      'Compile monthly attendance and roster summary for Finance payroll verification.',
      'Conduct scheduled probation and performance review check-ins.',
      'Audit active vs. suspended staff accounts with Super Admin.',
    ],
    moduleLinks: [
      {
        label: 'Site Workforce & Roster',
        description: 'Manage worker roster, trades, daily rates, and attendance records.',
        route: '/admin?section=erp-workforce',
        requiresAdminStudio: true,
      },
      {
        label: 'Staff Access & Role Permissions',
        description: 'Manage staff role mappings and access controls.',
        route: '/admin?section=staff-access',
        requiresAdminStudio: true,
      },
      {
        label: 'Leadership & Team Directory',
        description: 'Maintain public leadership profiles and team directory entries.',
        route: '/admin?section=team',
        requiresAdminStudio: true,
      },
      {
        label: 'Staff Provisioning (Control Center)',
        description: 'Invite new staff accounts and manage account status (if authorized).',
        route: '/enterprise-control',
      },
    ],
    recordSources: 'staff_profiles, worker_roster, worker_attendance, staff_announcements',
  },
  {
    slug: 'finance',
    label: 'Finance & Accounting Portal',
    shortLabel: 'Finance Portal',
    path: '/portal/finance',
    requiredPermission: 'finance:access',
    department: 'Finance',
    reportingTo: 'Super Admin & General Manager',
    description: 'Expenses, invoices, receipts, budgets, and financial reports.',
    mission:
      'Maintain accurate financial ledgers, verify client and store payments (including 999 XAF manual orders), issue official receipts and invoices, and track budgets.',
    dutyTypes: [
      { code: 'APPROVAL', label: 'Expense / Payment Approval' },
      { code: 'INVOICE_REVIEW', label: 'Invoice Review' },
      { code: 'RECONCILIATION', label: 'Reconciliation' },
      { code: 'BUDGET', label: 'Budget Item' },
      { code: 'TASK', label: 'Finance Task' },
    ],
    dailyDuties: [
      'Verify pending payment confirmations for bookstore/manuals and client invoices.',
      'Issue signed official receipts for cleared payments and record references.',
      'Log daily cash, bank, and Mobile Money expense approvals.',
    ],
    weeklyDuties: [
      'Reconcile project invoice balances and follow up on overdue accounts.',
      'Review procurement purchase requests against active project budgets.',
      'Audit signed contracts and receipt ledger sequence integrity.',
    ],
    monthlyDuties: [
      'Close monthly accounting pack and verify OHADA-compliant financial statements.',
      'Cross-check workforce attendance costs with payroll disbursements.',
      'Deliver executive revenue, receivable, and cash-flow summary to Super Admin.',
    ],
    moduleLinks: [
      {
        label: 'Payment Confirmations Queue',
        description: 'Verify incoming manual and digital payments (999 / 2,199 XAF).',
        route: '/admin?section=payment-confirmations',
        requiresAdminStudio: true,
      },
      {
        label: 'Client Project Invoices',
        description: 'Create, issue, and track client project invoices and balances.',
        route: '/admin?section=erp-invoices',
        requiresAdminStudio: true,
      },
      {
        label: 'Official Receipt Generator',
        description: 'Generate verified official receipts with receipt numbering.',
        route: '/admin?section=receipts',
        requiresAdminStudio: true,
      },
      {
        label: 'Receipt & Contract Ledger',
        description: 'Audit signed receipts and contract document history.',
        route: '/admin?section=doc-history',
        requiresAdminStudio: true,
      },
      {
        label: 'ERP Financial Statements',
        description: 'Review broader ERP financial summaries and statements.',
        route: '/admin?section=enterprise-erp',
        requiresAdminStudio: true,
      },
    ],
    recordSources: 'signed_receipts, signed_contracts, sales_orders, project_invoices',
  },
  {
    slug: 'projects',
    label: 'Project Management Portal',
    shortLabel: 'Projects Portal',
    path: '/portal/projects',
    requiredPermission: 'projects:access',
    department: 'Engineering',
    reportingTo: 'Super Admin & Operations Manager',
    description: 'Project tracking, assignments, schedules, and documentation.',
    mission:
      'Deliver projects on schedule and within budget by coordinating milestones, BOQs, quotes, client updates, and technical documentation across teams.',
    dutyTypes: [
      { code: 'MILESTONE', label: 'Milestone Tracking' },
      { code: 'SCHEDULE', label: 'Schedule Update' },
      { code: 'ASSIGNMENT', label: 'Team Assignment' },
      { code: 'DOCUMENTATION', label: 'Project Document' },
      { code: 'TASK', label: 'Project Task' },
    ],
    dailyDuties: [
      'Review active project statuses, quote requests, and blocked tasks.',
      'Check incoming BOQ/costing requests and assign engineering owners.',
      'Post clear progress updates for client-visible active projects.',
    ],
    weeklyDuties: [
      'Review milestone progress vs. master schedule and document any variance.',
      'Coordinate material and crew needs with Construction and Procurement.',
      'Audit client portal documents and ensure approved deliverables are synced.',
    ],
    monthlyDuties: [
      'Update project completion percentages, budgets, and risk logs.',
      'Compile monthly portfolio progress brief for Executive review.',
      'Archive completed project records and handover packs.',
    ],
    moduleLinks: [
      {
        label: 'Manage Projects Portfolio',
        description: 'Create and update active engineering and construction projects.',
        route: '/admin?section=projects',
        requiresAdminStudio: true,
      },
      {
        label: 'Project Milestones & Stages',
        description: 'Track milestone deliverables and stage approvals.',
        route: '/admin?section=erp-milestones',
        requiresAdminStudio: true,
      },
      {
        label: 'Quote Requests Pipeline',
        description: 'Review and assign incoming client project quote requests.',
        route: '/admin?section=quote-requests',
        requiresAdminStudio: true,
      },
      {
        label: 'Enterprise QS & BOQ Studio',
        description: 'Prepare quantities, BOQ schedules, and cost estimates.',
        route: '/admin?section=boq-studio',
        requiresAdminStudio: true,
      },
      {
        label: 'Public Projects Showcase',
        description: 'Preview published projects visible to clients and visitors.',
        route: '/projects',
      },
    ],
    recordSources: 'projects, quote_requests, boqs, project_updates',
  },
  {
    slug: 'construction',
    label: 'Construction Management Portal',
    shortLabel: 'Construction Portal',
    path: '/portal/construction',
    requiredPermission: 'construction:access',
    department: 'Construction',
    reportingTo: 'Super Admin & Operations Manager',
    description: 'Site activities, inspections, schedules, and field reports.',
    mission:
      'Execute safe, high-quality field construction through daily site logs, structural QA/QC inspections, workforce supervision, and timely progress media.',
    dutyTypes: [
      { code: 'INSPECTION', label: 'QA/QC Inspection' },
      { code: 'SAFETY_CHECK', label: 'HSE Safety Check' },
      { code: 'SITE_REPORT', label: 'Daily Site Report' },
      { code: 'DEFECT', label: 'Snag / Defect Item' },
      { code: 'TASK', label: 'Site Task' },
    ],
    dailyDuties: [
      'Log daily site activities, weather conditions, and on-site workforce count.',
      'Complete pre-work safety checks and verify PPE compliance on active sites.',
      'Upload progress photos or short field clips for client verification.',
    ],
    weeklyDuties: [
      'Perform structural/civil QA/QC inspections and document sign-offs.',
      'Verify subcontractor output against assigned weekly work packages.',
      'Submit upcoming concrete, rebar, and aggregate needs to Procurement.',
    ],
    monthlyDuties: [
      'Audit equipment condition on active sites with Inventory & Logistics.',
      'Review incident/near-miss logs and reinforce toolbox safety topics.',
      'Compile monthly site progress and variance report for Project Management.',
    ],
    moduleLinks: [
      {
        label: 'Site Progress Tracking',
        description: 'Publish live site updates synced directly to the Client Portal.',
        route: '/admin?section=erp-progress',
        requiresAdminStudio: true,
      },
      {
        label: 'Site Progress Photos & Videos',
        description: 'Upload and organize client-visible construction site media.',
        route: '/admin?section=erp-media',
        requiresAdminStudio: true,
      },
      {
        label: 'Subcontractor Management',
        description: 'Track approved site subcontractors, ratings, and work packages.',
        route: '/admin?section=erp-subcontractors',
        requiresAdminStudio: true,
      },
      {
        label: 'Site Workforce & Roster',
        description: 'Record site attendance, trade allocations, and daily sign-offs.',
        route: '/admin?section=erp-workforce',
        requiresAdminStudio: true,
      },
    ],
    recordSources: 'project_updates, projects, worker_attendance, subcontractors',
  },
  {
    slug: 'procurement',
    label: 'Procurement Portal',
    shortLabel: 'Procurement Portal',
    path: '/portal/procurement',
    requiredPermission: 'procurement:access',
    department: 'Procurement',
    reportingTo: 'Super Admin & Finance Manager',
    description: 'Suppliers, purchase requests, orders, and deliveries.',
    mission:
      'Source reliable materials and subcontractors at verified value by vetting suppliers, managing tenders, tracking purchase requests, and confirming deliveries.',
    dutyTypes: [
      { code: 'PURCHASE_REQUEST', label: 'Purchase Request' },
      { code: 'SUPPLIER_VETTING', label: 'Supplier Vetting' },
      { code: 'PURCHASE_ORDER', label: 'Purchase Order' },
      { code: 'DELIVERY', label: 'Delivery Tracking' },
      { code: 'TASK', label: 'Procurement Task' },
    ],
    dailyDuties: [
      'Review new supplier and subcontractor applications for completeness.',
      'Process urgent site material purchase requests and gather quotes.',
      'Track scheduled deliveries and notify Inventory & Site teams of ETAs.',
    ],
    weeklyDuties: [
      'Update open tenders, bid deadlines, and vendor clarifications.',
      'Verify supplier RCCM/tax compliance documents before approval.',
      'Compare unit prices across vendors and coordinate budget sign-off with Finance.',
    ],
    monthlyDuties: [
      'Evaluate supplier on-time delivery and quality performance scores.',
      'Reconcile purchase orders against goods-received notes from Inventory.',
      'Report cost savings and vendor pipeline risks to Super Admin.',
    ],
    moduleLinks: [
      {
        label: 'Tenders & Opportunities CMS',
        description: 'Publish and manage active tenders and bid opportunities.',
        route: '/admin?section=tenders-cms',
        requiresAdminStudio: true,
      },
      {
        label: 'Suppliers & Vendors CMS',
        description: 'Vet, approve, and manage registered supplier applications.',
        route: '/admin?section=suppliers-cms',
        requiresAdminStudio: true,
      },
      {
        label: 'Subcontractor Management',
        description: 'Review approved subcontractors and contract totals.',
        route: '/admin?section=erp-subcontractors',
        requiresAdminStudio: true,
      },
      {
        label: 'Public Tenders Page',
        description: 'Preview live published tenders visible to vendors.',
        route: '/tenders',
      },
    ],
    recordSources: 'supplier_applications, subcontractor_applications, tenders, subcontractors',
  },
  {
    slug: 'inventory',
    label: 'Inventory & Logistics Portal',
    shortLabel: 'Inventory Portal',
    path: '/portal/inventory',
    requiredPermission: 'inventory:access',
    department: 'Logistics',
    reportingTo: 'Super Admin & Operations Manager',
    description: 'Warehouse stock, equipment, and material deliveries.',
    mission:
      'Safeguard warehouse stock accuracy, verify material movements in and out, keep fleet equipment maintained, and dispatch supplies smoothly to sites.',
    dutyTypes: [
      { code: 'STOCK_MOVE', label: 'Stock Movement' },
      { code: 'EQUIPMENT_SERVICE', label: 'Equipment Maintenance' },
      { code: 'DISPATCH', label: 'Material Dispatch' },
      { code: 'STOCK_COUNT', label: 'Cycle Count' },
      { code: 'TASK', label: 'Logistics Task' },
    ],
    dailyDuties: [
      'Log every warehouse material issue and goods-received movement with references.',
      'Confirm equipment check-out/return status and assigned operators.',
      'Flag low-stock critical materials to Procurement before run-out.',
    ],
    weeklyDuties: [
      'Verify scheduled preventative maintenance dates for fleet equipment.',
      'Perform spot cycle counts on cement, steel, electrical, and finishing items.',
      'Reconcile delivery notes with active site supervisors.',
    ],
    monthlyDuties: [
      'Complete full physical warehouse stocktake and investigate variances.',
      'Submit equipment utilization and maintenance cost report to Finance.',
      'Audit asset tags and storage location records.',
    ],
    moduleLinks: [
      {
        label: 'Materials & Stock Inventory',
        description: 'Record stock movements, quantities, units, and site dispatches.',
        route: '/admin?section=erp-inventory',
        requiresAdminStudio: true,
      },
      {
        label: 'Equipment & Fleet Management',
        description: 'Track machinery, asset tags, operators, and maintenance schedules.',
        route: '/admin?section=erp-equipment',
        requiresAdminStudio: true,
      },
      {
        label: 'ERP Operations Analytics',
        description: 'Review inventory, equipment, and site logistics metrics.',
        route: '/admin?section=erp-reports',
        requiresAdminStudio: true,
      },
    ],
    recordSources: 'inventory_movements, equipment, equipment_maintenance',
  },
  {
    slug: 'real-estate',
    label: 'Real Estate Portal',
    shortLabel: 'Real Estate Portal',
    path: '/portal/real-estate',
    requiredPermission: 'real_estate:access',
    department: 'Real Estate',
    reportingTo: 'Super Admin & General Manager',
    description: 'Properties, listings, inquiries, and transactions.',
    mission:
      'Manage property developments, verified listings, investor and buyer inquiries, legal documentation readiness, and transparent real estate transactions.',
    dutyTypes: [
      { code: 'LISTING', label: 'Listing Update' },
      { code: 'BUYER_INQUIRY', label: 'Buyer / Tenant Inquiry' },
      { code: 'VIEWING', label: 'Site Viewing' },
      { code: 'TRANSACTION', label: 'Transaction Milestone' },
      { code: 'TASK', label: 'Real Estate Task' },
    ],
    dailyDuties: [
      'Respond promptly to buyer, landlord, and investor inquiries.',
      'Confirm scheduled property viewings and follow up with prospects.',
      'Update property availability and development stage statuses.',
    ],
    weeklyDuties: [
      'Review active listing copy, pricing, photos, and location accuracy.',
      'Coordinate land/title verification tasks with Legal and Engineering.',
      'Track pending offers and reservation deposits with Finance.',
    ],
    monthlyDuties: [
      'Audit portfolio pipeline by development stage and target yield.',
      'Update investor partnership opportunities and project briefings.',
      'Deliver monthly occupancy, sales, and inquiry report to Super Admin.',
    ],
    moduleLinks: [
      {
        label: 'Real Estate Projects Hub',
        description: 'Manage property developments, stages, locations, and details.',
        route: '/admin?section=corporate-real-estate',
        requiresAdminStudio: true,
      },
      {
        label: 'Investors & Partnerships',
        description: 'Coordinate investment inquiries and partnership documentation.',
        route: '/admin?section=corporate-investors',
        requiresAdminStudio: true,
      },
      {
        label: 'Client Inquiries & Messages',
        description: 'Review incoming property and general inquiries.',
        route: '/admin?section=contacts',
        requiresAdminStudio: true,
      },
      {
        label: 'Public Real Estate Showcase',
        description: 'Preview published real estate listings on the website.',
        route: '/projects',
      },
    ],
    recordSources: 'real_estate_projects, quote_requests, contact_messages',
  },
  {
    slug: 'marketing',
    label: 'Marketing & Content Portal',
    shortLabel: 'Marketing Portal',
    path: '/portal/marketing',
    requiredPermission: 'marketing:access',
    department: 'Marketing',
    reportingTo: 'Super Admin & General Manager',
    description: 'Campaigns, blog/CMS content, social links, and analytics.',
    mission:
      'Grow trusted brand visibility through authentic, AdSense-ready technical articles, clear public pages, verified client reviews, and honest performance tracking.',
    dutyTypes: [
      { code: 'CONTENT', label: 'Article / CMS Content' },
      { code: 'CAMPAIGN', label: 'Campaign Task' },
      { code: 'REVIEW_MOD', label: 'Review Moderation' },
      { code: 'SEO_CHECK', label: 'SEO / Accessibility Check' },
      { code: 'TASK', label: 'Marketing Task' },
    ],
    dailyDuties: [
      'Moderate newly submitted client reviews and comments before publishing.',
      'Monitor scheduled blog articles and social media posts for accuracy.',
      'Check public pages for broken links, clear readability, and zero ad clutter.',
    ],
    weeklyDuties: [
      'Draft or refresh helpful engineering, construction, or buyer-guide articles.',
      'Review newsletter subscriber growth and campaign click-through summaries.',
      'Verify SEO titles, meta descriptions, and sitemap freshness.',
    ],
    monthlyDuties: [
      'Audit content quality for AdSense readiness and accessible font contrast.',
      'Update hero banners, portfolio visuals, and service descriptions.',
      'Share monthly traffic, subscriber, and lead-source summary with Super Admin.',
    ],
    moduleLinks: [
      {
        label: 'Insights & Blog Posts',
        description: 'Write, edit, and publish technical articles and guides.',
        route: '/admin?section=blogs',
        requiresAdminStudio: true,
      },
      {
        label: 'SEO & Social Media Publisher',
        description: 'Coordinate social distribution and metadata.',
        route: '/admin?section=social-studio',
        requiresAdminStudio: true,
      },
      {
        label: 'Client Reviews Moderation',
        description: 'Approve genuine customer testimonials for public display.',
        route: '/admin?section=reviews',
        requiresAdminStudio: true,
      },
      {
        label: 'Technical SEO Manager',
        description: 'Maintain page metadata, canonical tags, and indexing rules.',
        route: '/admin?section=cms-seo',
        requiresAdminStudio: true,
      },
      {
        label: 'Pages & Sections Studio',
        description: 'Edit live public page content safely.',
        route: '/admin?section=cms-pages',
        requiresAdminStudio: true,
      },
    ],
    recordSources: 'blog_posts, newsletter_subscribers, reviews',
  },
  {
    slug: 'support',
    label: 'Customer Support Portal',
    shortLabel: 'Support Portal',
    path: '/portal/support',
    requiredPermission: 'support:access',
    department: 'Support',
    reportingTo: 'Super Admin & General Manager',
    description: 'Customer inquiries, appointments, tickets, and resolutions.',
    mission:
      'Deliver respectful, timely, clear assistance to every visitor, senior citizen, client, and partner — resolving inquiries, appointments, and escalations cleanly.',
    dutyTypes: [
      { code: 'TICKET', label: 'Support Ticket' },
      { code: 'CALLBACK', label: 'Client Callback' },
      { code: 'APPOINTMENT', label: 'Consultation Follow-up' },
      { code: 'ESCALATION', label: 'Escalation' },
      { code: 'TASK', label: 'Support Task' },
    ],
    dailyDuties: [
      'Triage and reply to unread customer contact messages within business hours.',
      'Confirm upcoming consultations and resend directions or call details.',
      'Log unresolved technical or billing issues into the action queue with owners.',
    ],
    weeklyDuties: [
      'Review open tickets older than 48 hours and escalate blockers to unit leads.',
      'Identify repeated visitor questions and suggest clearer FAQ entries.',
      'Verify manual purchase & download support requests are fully closed.',
    ],
    monthlyDuties: [
      'Update Help Centre & FAQ answers to keep public guidance accurate.',
      'Report top inquiry categories and resolution speed to Super Admin.',
      'Verify public contact phone numbers, WhatsApp, and email routing.',
    ],
    moduleLinks: [
      {
        label: 'Client Inquiries & Messages',
        description: 'Read and respond to incoming website contact form messages.',
        route: '/admin?section=contacts',
        requiresAdminStudio: true,
      },
      {
        label: 'Consultations Queue',
        description: 'Manage booked consultations, dates, and confirmations.',
        route: '/admin?section=appointments',
        requiresAdminStudio: true,
      },
      {
        label: 'FAQ & Help Centre CMS',
        description: 'Publish clear answers to common customer questions.',
        route: '/admin?section=faq-cms',
        requiresAdminStudio: true,
      },
      {
        label: 'Quote Requests Pipeline',
        description: 'Coordinate customer estimate requests with Projects.',
        route: '/admin?section=quote-requests',
        requiresAdminStudio: true,
      },
    ],
    recordSources: 'contact_messages, appointments, faqs',
  },
  {
    slug: 'it',
    label: 'IT & Infrastructure Portal',
    shortLabel: 'IT Portal',
    path: '/portal/it',
    requiredPermission: 'it:manage',
    department: 'IT',
    reportingTo: 'Super Admin',
    description: 'Database health, encryption, integrations, and domain status.',
    mission:
      'Keep Neon PostgreSQL, multi-host deployments (Vercel, Netlify, Node), SMTP mail, media storage, domains, and authentication safeguards reliable and up to date.',
    dutyTypes: [
      { code: 'INCIDENT', label: 'System Incident' },
      { code: 'SECURITY_CHECK', label: 'Security Check' },
      { code: 'DEPLOYMENT', label: 'Deployment / Cache Check' },
      { code: 'INTEGRATION', label: 'Integration Task' },
      { code: 'TASK', label: 'IT Task' },
    ],
    dailyDuties: [
      'Verify live Neon PostgreSQL connectivity, /api/version build ID, and health flags.',
      'Inspect recent failed login events and revoke any suspicious active sessions.',
      'Check SMTP, Cloudinary, and hosting deployment notifications.',
    ],
    weeklyDuties: [
      'Confirm Vercel, Netlify, WordPress proxy, and PWA serve the latest build ID.',
      'Verify DNS TXT ownership and SSL status on all connected domains.',
      'Review integration errors, webhook retries, and API rate-limit status.',
    ],
    monthlyDuties: [
      'Verify Neon PostgreSQL backup restore readiness and schema integrity.',
      'Audit environment variable coverage across hosting platforms (without logging values).',
      'Review dependency security notices and maintenance windows with Super Admin.',
    ],
    moduleLinks: [
      {
        label: 'Domains & SEO (Control Center)',
        description: 'Manage connected domains, DNS TXT verification, and active sessions.',
        route: '/enterprise-control',
      },
      {
        label: 'Publishing & Deploy Hub',
        description: 'Inspect deployment hooks, cache verification, and build status.',
        route: '/admin?section=publishing-control-center',
        requiresAdminStudio: true,
      },
      {
        label: 'Security & Threat Monitoring',
        description: 'Inspect security logs, gate rules, and threat events.',
        route: '/admin?section=security-monitoring',
        requiresAdminStudio: true,
      },
      {
        label: 'Universal Integrations',
        description: 'Check connected third-party services and health.',
        route: '/admin?section=universal-integrations',
        requiresAdminStudio: true,
      },
      {
        label: 'Database & API Docs',
        description: 'Reference schema tables and API endpoints.',
        route: '/admin?section=db-architecture',
        requiresAdminStudio: true,
      },
    ],
    recordSources: 'domain_settings, auth_sessions, login_audit_logs',
  },
  {
    slug: 'staff',
    label: 'Staff Workspace',
    shortLabel: 'Staff Workspace',
    path: '/portal/staff',
    requiredPermission: 'staff:self',
    department: 'General',
    reportingTo: 'Department Lead / HR',
    description: 'Profile, announcements, notifications, and assigned tasks.',
    mission:
      'Give every team member one calm, simple place to read company announcements, check their daily duties, update assigned tasks, and submit self-service requests.',
    dutyTypes: [
      { code: 'TASK', label: 'Assigned Task' },
      { code: 'REQUEST', label: 'Internal Request' },
      { code: 'LEAVE_NOTE', label: 'Leave / Time-Off Note' },
      { code: 'ISSUE', label: 'Report an Issue' },
    ],
    dailyDuties: [
      'Read new company announcements and safety updates at start of shift.',
      'Check assigned tasks in the Action Queue and update progress honestly.',
      'Report blockers, safety issues, or equipment problems immediately.',
    ],
    weeklyDuties: [
      'Close completed tasks with clear handover notes before Friday close.',
      'Submit any leave, supply, or IT support requests via the Action Queue.',
    ],
    monthlyDuties: [
      'Confirm your contact details and role assignment stay up to date.',
      'Review monthly department targets and team feedback notes.',
    ],
    moduleLinks: [
      {
        label: 'Public Home Page',
        description: 'Return to the main MADECC GROUP website.',
        route: '/',
      },
      {
        label: 'Navigation Manual (999 XAF)',
        description: 'View the plain-language platform navigation guide.',
        route: '/navigation-manual',
      },
      {
        label: 'Projects Showcase',
        description: 'View published MADECC GROUP projects.',
        route: '/projects',
      },
    ],
    recordSources: 'staff_announcements, portal_duty_items (assigned/own)',
  },
  {
    slug: 'client-portal',
    label: 'Client Portal',
    shortLabel: 'Client Portal',
    path: '/client-portal',
    requiredPermission: 'client:portal',
    department: 'Clients',
    reportingTo: 'Project Management & Support',
    description: 'Client project progress, documents, and invoices.',
    mission:
      'Provide external clients transparent access to their assigned project progress updates, site media, verified documents, and invoices.',
    dutyTypes: [
      { code: 'CLIENT_FOLLOWUP', label: 'Client Follow-up' },
      { code: 'ACCESS_SETUP', label: 'Portal Access Setup' },
      { code: 'DOCUMENT_SYNC', label: 'Document Sync' },
      { code: 'INVOICE_SYNC', label: 'Invoice Sync' },
      { code: 'TASK', label: 'Client Portal Task' },
    ],
    dailyDuties: [
      'Ensure newly invited clients can sign in and see their assigned project.',
      'Verify latest site progress photos and summaries are client-visible.',
      'Respond to client questions regarding invoices or deliverables.',
    ],
    weeklyDuties: [
      'Audit client invoice statuses and payment references after Finance sign-off.',
      'Confirm project milestone percentages match engineering site logs.',
    ],
    monthlyDuties: [
      'Archive completed client accounts or adjust access levels as needed.',
      'Deliver monthly client satisfaction and engagement check to Super Admin.',
    ],
    moduleLinks: [
      {
        label: 'Open Client Portal',
        description: 'Launch the external client-facing project progress portal.',
        route: '/client-portal',
      },
      {
        label: 'Client Directory & Accounts',
        description: 'Manage registered client accounts and assignments.',
        route: '/admin?section=erp-clients',
        requiresAdminStudio: true,
      },
      {
        label: 'Client Portal Access Control',
        description: 'Assign projects and visibility permissions for clients.',
        route: '/admin?section=erp-portal',
        requiresAdminStudio: true,
      },
      {
        label: 'Client Project Invoices',
        description: 'Verify invoices visible inside the Client Portal.',
        route: '/admin?section=erp-invoices',
        requiresAdminStudio: true,
      },
    ],
    recordSources: 'clients, client_projects, project_updates, project_invoices',
  },
];

export const DUTY_POST_BY_SLUG = new Map<string, DutyPostDefinition>(
  DUTY_POSTS.map((p) => [p.slug, p])
);

export function getDutyPost(slug: string): DutyPostDefinition | undefined {
  return DUTY_POST_BY_SLUG.get(String(slug || '').toLowerCase().trim());
}

export function getCurrentPeriodKey(cadence: DutyCadence, now = new Date()): string {
  const year = now.getUTCFullYear();
  const month = String(now.getUTCMonth() + 1).padStart(2, '0');
  const day = String(now.getUTCDate()).padStart(2, '0');
  if (cadence === 'DAILY') return `${year}-${month}-${day}`;
  if (cadence === 'MONTHLY') return `${year}-${month}`;
  // ISO week number
  const target = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const dayNr = (target.getUTCDay() + 6) % 7;
  target.setUTCDate(target.getUTCDate() - dayNr + 3);
  const firstThursday = new Date(Date.UTC(target.getUTCFullYear(), 0, 4));
  const weekDiff = target.getTime() - firstThursday.getTime();
  const weekNo = 1 + Math.round(weekDiff / (7 * 86400000));
  return `${target.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}
