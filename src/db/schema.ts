import { pgTable, serial, text, timestamp, integer, bigint, boolean, numeric, doublePrecision, json, jsonb } from 'drizzle-orm/pg-core';
import { relations } from 'drizzle-orm';

// 1. Users table (Admin, Staff, Clients)
export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(), // Firebase Auth UID
  email: text('email').notNull().unique(),
  name: text('name').notNull(),
  role: text('role').notNull().default('client'), // admin, staff, client
  adminRole: text('admin_role').default('STANDARD'), // SUPER_ADMIN, BUSINESS_ADMIN, LEGAL_REVIEWER, CONTENT_ADMIN, STANDARD
  corporatePermissions: json('corporate_permissions'),
  theme: text('theme').notNull().default('dark'), // dark, light
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 2. Categories table
export const categories = pgTable('categories', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
});

// 3. Projects table
export const projects = pgTable('projects', {
  id: serial('id').primaryKey(),
  title: text('title').notNull(),
  description: text('description').notNull(),
  budget: numeric('budget'),
  location: text('location').notNull(),
  startDate: timestamp('start_date'),
  endDate: timestamp('end_date'),
  status: text('status').notNull().default('planning'), // planning, in-progress, completed, on-hold
  categoryId: integer('category_id').references(() => categories.id, { onDelete: 'cascade' }),
  image: text('image').notNull(),
  imageAlt: text('image_alt'),
  galleryImages: json('gallery_images').$type<string[]>(),
  publishStatus: text('publish_status').default('PUBLISHED').notNull(), // DRAFT, PUBLISHED, UNPUBLISHED, ARCHIVED
  videoUrl: text('video_url'), // Optional SEO Video Url
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 4. ProjectProgress table (milestones)
export const projectProgress = pgTable('project_progress', {
  id: serial('id').primaryKey(),
  projectId: integer('project_id').references(() => projects.id, { onDelete: 'cascade' }).notNull(),
  milestoneName: text('milestone_name').notNull(),
  percentage: integer('percentage').notNull().default(0),
  date: timestamp('date').notNull().defaultNow(),
  description: text('description').notNull(),
  status: text('status').notNull().default('pending'), // pending, active, completed
});

// 5. BlogPosts table
export const blogPosts = pgTable('blog_posts', {
  id: serial('id').primaryKey(),
  title: text('title').notNull(),
  content: text('content').notNull(),
  authorId: integer('author_id').references(() => users.id, { onDelete: 'set null' }),
  publishedAt: timestamp('published_at').defaultNow().notNull(),
  image: text('image').notNull(),
  imageAlt: text('image_alt'),
  videoUrl: text('video_url'), // Optional SEO Video Url
  summary: text('summary').notNull(),
  category: text('category').notNull(),
  status: text('status').default('PUBLISHED').notNull(), // DRAFT, PUBLISHED, UNPUBLISHED, ARCHIVED
});

// 6. Reviews table (with approval system)
export const reviews = pgTable('reviews', {
  id: serial('id').primaryKey(),
  authorName: text('author_name').notNull(),
  rating: integer('rating').notNull(),
  text: text('text').notNull(),
  approved: boolean('approved').notNull().default(false),
  approvedAt: timestamp('approved_at'),
  projectName: text('project_name'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 7. Appointments table
export const appointments = pgTable('appointments', {
  id: serial('id').primaryKey(),
  clientName: text('client_name').notNull(),
  clientEmail: text('client_email').notNull(),
  serviceName: text('service_name').notNull(),
  appointmentDate: timestamp('appointment_date').notNull(),
  status: text('status').notNull().default('pending'), // pending, confirmed, cancelled, completed
  notes: text('notes'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 8. ContactMessages table
export const contactMessages = pgTable('contact_messages', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull(),
  subject: text('subject').notNull(),
  message: text('message').notNull(),
  status: text('status').notNull().default('new'), // new, read, replied
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 9. NewsletterSubscribers table
export const newsletterSubscribers = pgTable('newsletter_subscribers', {
  id: serial('id').primaryKey(),
  email: text('email').notNull().unique(),
  status: text('status').notNull().default('subscribed'), // subscribed, unsubscribed
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 9b. Data Deletion / GDPR / Meta Privacy Requests
export const dataDeletionRequests = pgTable('data_deletion_requests', {
  id: serial('id').primaryKey(),
  trackingCode: text('tracking_code').notNull(),
  email: text('email').notNull(),
  fullName: text('full_name').notNull(),
  requestType: text('request_type').notNull().default('all'),
  details: text('details'),
  status: text('status').default('pending').notNull(), // pending, in_progress, completed, rejected
  complianceNotes: text('compliance_notes'),
  processedAt: timestamp('processed_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 10. Services table
export const services = pgTable('services', {
  id: serial('id').primaryKey(),
  slug: text('slug'),
  name: text('name').notNull(),
  serviceCode: text('service_code'),
  shortDescription: text('short_description'),
  description: text('description').notNull(),
  fullDescription: text('full_description'),
  category: text('category').default('Construction & Execution'),
  status: text('status').default('DRAFT').notNull(), // DRAFT, PUBLISHED, ARCHIVED
  featured: boolean('featured').default(false),
  displayOrder: integer('display_order').default(1),
  priceRange: text('price_range'),
  icon: text('icon').notNull(),
  coverImage: text('cover_image'),
  gallery: json('gallery'),
  supportingDocuments: json('supporting_documents'),
  seoTitle: text('seo_title'),
  metaDescription: text('meta_description'),
  keywords: text('keywords'),
  canonicalSlug: text('canonical_slug'),
  socialTitle: text('social_title'),
  socialDescription: text('social_description'),
  socialImage: text('social_image'),
  overview: text('overview'),
  whatWeDeliver: json('what_we_deliver'),
  deliverables: json('deliverables'),
  processSteps: json('process_steps'),
  typicalProjects: json('typical_projects'),
  industriesServed: json('industries_served'),
  faqs: json('faqs'),
  relatedProjects: json('related_projects'),
  relatedInsights: json('related_insights'),
  sections: json('sections'),
  ctaText: text('cta_text'),
  ctaDestination: text('cta_destination'),
  details: text('details'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 11. GalleryItems table
export const galleryItems = pgTable('gallery_items', {
  id: serial('id').primaryKey(),
  title: text('title').notNull(),
  imageUrl: text('image_url').notNull(),
  videoUrl: text('video_url'), // Optional 150MB SEO Video Url
  category: text('category').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 12. HeroBanners table
export const heroBanners = pgTable('hero_banners', {
  id: serial('id').primaryKey(),
  title: text('title').notNull(),
  subtitle: text('subtitle'),
  imageUrl: text('image_url').notNull(),
  videoUrl: text('video_url'),
  displayOrder: integer('display_order').notNull().default(0),
  active: boolean('active').notNull().default(true),
});

// 13. CompanyDocuments table
export const companyDocuments = pgTable('company_documents', {
  id: serial('id').primaryKey(),
  title: text('title').notNull(),
  fileUrl: text('file_url').notNull(),
  docType: text('doc_type').notNull(), // safety_policy, certification, quote_template, general
  version: text('version').notNull().default('1.0'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 14. AuditLogs table
export const auditLogs = pgTable('audit_logs', {
  id: serial('id').primaryKey(),
  userId: text('user_id'), // Firebase Auth UID
  userEmail: text('user_email'),
  action: text('action').notNull(), // e.g., 'CREATE_PROJECT', 'APPROVE_REVIEW'
  details: text('details').notNull(),
  timestamp: timestamp('timestamp').defaultNow().notNull(),
});

// 15. TeamMembers table
export const teamMembers = pgTable('team_members', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  role: text('role').notNull(), // e.g., "Director", "Lead Architect", "Project Coordinator"
  specialization: text('specialization').notNull(), // e.g., "Civil Engineering", "Geotechnical Analysis"
  image: text('image'), // Photo URL
  email: text('email'), // Contact email
  createdAt: timestamp('created_at').defaultNow().notNull(),
});


// Relationships definitions
export const usersRelations = relations(users, ({ many }) => ({
  blogPosts: many(blogPosts),
}));

export const categoriesRelations = relations(categories, ({ many }) => ({
  projects: many(projects),
}));

export const projectsRelations = relations(projects, ({ one, many }) => ({
  category: one(categories, {
    fields: [projects.categoryId],
    references: [categories.id],
  }),
  progress: many(projectProgress),
}));

export const projectProgressRelations = relations(projectProgress, ({ one }) => ({
  project: one(projects, {
    fields: [projectProgress.projectId],
    references: [projects.id],
  }),
}));

export const blogPostsRelations = relations(blogPosts, ({ one }) => ({
  author: one(users, {
    fields: [blogPosts.authorId],
    references: [users.id],
  }),
}));

// 16. Signed Contracts table for QR verification
export const signedContracts = pgTable('signed_contracts', {
  id: serial('id').primaryKey(),
  contractNo: text('contract_no').notNull().unique(),
  clientName: text('client_name').notNull(),
  clientNiu: text('client_niu'),
  clientEmail: text('client_email'),
  clientAddress: text('client_address'),
  clientCity: text('client_city'),
  contractProject: text('contract_project').notNull(),
  contractProjectLocation: text('contract_project_location'),
  contractValue: text('contract_value').notNull(),
  contractDuration: text('contract_duration'),
  contractScope: text('contract_scope'),
  contractDate: text('contract_date'),
  contractAgreedBalance: text('contract_agreed_balance'),
  contractAdvancePayment: text('contract_advance_payment'),
  representativeName: text('representative_name'),
  representativeTitle: text('representative_title'),
  signatoryTitle: text('signatory_title'),
  typedClientSignature: text('typed_client_signature').notNull(),
  drawnClientSignature: text('drawn_client_signature'),
  verificationToken: text('verification_token').notNull().unique(),
  signedAt: timestamp('signed_at').defaultNow().notNull(),
});

// 17. Signed Receipts table for QR and BAR code verification
export const signedReceipts = pgTable('signed_receipts', {
  id: serial('id').primaryKey(),
  receiptNo: text('receipt_no').notNull().unique(),
  clientName: text('client_name').notNull(),
  clientNiu: text('client_niu'),
  clientEmail: text('client_email'),
  receiptProject: text('receipt_project').notNull(),
  invoiceTotalAmount: text('invoice_total_amount'),
  receiptAmount: text('receipt_amount').notNull(),
  remainingBalance: text('remaining_balance'),
  receiptTaxRate: text('receipt_tax_rate'),
  currency: text('currency').default('XAF'),
  receiptMethod: text('receipt_method').notNull(),
  receiptMemo: text('receipt_memo'),
  receiptSignatory: text('receipt_signatory').notNull(),
  receiptTypedSign: text('receipt_typed_sign').notNull(),
  drawnCfoSignature: text('drawn_cfo_signature'),
  verificationToken: text('verification_token').notNull().unique(),
  version: integer('version').default(1).notNull(),
  status: text('status').default('ISSUED').notNull(),
  signedAt: timestamp('signed_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 17b. Document Export Audit Trail Logs
export const exportHistoryLogs = pgTable('export_history_logs', {
  id: serial('id').primaryKey(),
  userEmail: text('user_email').notNull(),
  moduleType: text('module_type').notNull(),
  recordId: text('record_id').notNull(),
  documentTitle: text('document_title').notNull(),
  version: text('version').default('1.0').notNull(),
  format: text('format').notNull(), // 'pdf' | 'docx'
  timestamp: timestamp('timestamp').defaultNow().notNull(),
  status: text('status').notNull(), // 'SUCCESS' | 'FAILED'
  filename: text('filename').notNull(),
  errorMessage: text('error_message'),
  metadata: json('metadata'),
});

// 18. User sync data (replaces localStorage persistence for themes, proposals, cvs, Cover letters, compliance ledger overrides, kyc etc.)
export const userSyncData = pgTable('user_sync_data', {
  id: serial('id').primaryKey(),
  userId: text('user_id').notNull(), // Firebase Auth UID
  key: text('key').notNull(), // 'theme', 'madecc_career_cvs', 'madecc_career_letters', 'madecc_aoa_statuses', 'madecc_shareholders_directors', 'madecc_proposals_db'
  value: text('value').notNull(), // JSON payload string
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 19. Cameroon Technical School Lesson Plans table
export const lessonPlans = pgTable('lesson_plans', {
  id: serial('id').primaryKey(),
  lessonId: text('lesson_id').notNull().unique(),
  subjectId: text('subject_id'),
  teacherId: text('teacher_id'),
  departmentId: text('department_id'),
  academicYear: text('academic_year'),
  term: text('term'),
  sequence: text('sequence'),
  week: text('week'),
  lessonDuration: text('lesson_duration'),
  gradeLevel: text('grade_level'),
  topic: text('topic').notNull(),
  keywords: text('keywords'),
  competency: text('competency'),
  learningOutcomes: text('learning_outcomes'),
  versionNumber: text('version_number').default('1.0.0').notNull(),
  status: text('status').default('Draft').notNull(), // 'Draft' | 'Review' | 'Published'
  content: text('content').notNull(), // Full Markdown or rich JSON content representing Parts 1-13
  presentation: text('presentation'), // JSON string representing Part 14 PPT
  worksheet: text('worksheet'), // JSON or Markdown representing Part 15 Student Worksheet
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 20. Syllabus Documents table for metadata storage and automatic alignment
export const syllabusDocuments = pgTable('syllabus_documents', {
  id: serial('id').primaryKey(),
  filename: text('filename').notNull(),
  fileType: text('file_type').notNull(), // 'pdf', 'docx', 'doc', 'txt'
  extractedText: text('extracted_text').notNull(),
  learningObjectives: text('learning_objectives'),
  curriculumStandards: text('curriculum_standards'),
  keyTopics: text('key_topics'),
  subject: text('subject'),
  gradeLevel: text('grade_level'),
  academicYear: text('academic_year'),
  category: text('category'),
  versionNumber: text('version_number').default('1.0.0'),
  status: text('status').default('processed').notNull(), // 'processing' | 'processed' | 'error' | 'archived' | 'published'
  uploadedAt: timestamp('uploaded_at').defaultNow().notNull(),
});

// 21. BOQs table
export const boqs = pgTable('boqs', {
  id: serial('id').primaryKey(),
  boqReference: text('boq_reference').notNull().unique(),
  projectId: integer('project_id').references(() => projects.id, { onDelete: 'set null' }),
  projectName: text('project_name').notNull(),
  clientId: integer('client_id').references(() => users.id, { onDelete: 'set null' }),
  clientName: text('client_name').notNull(),
  clientEmail: text('client_email'),
  clientNiu: text('client_niu'),
  clientAddress: text('client_address'),
  location: text('location').notNull(),
  description: text('description'),
  datePrepared: timestamp('date_prepared').defaultNow().notNull(),
  preparedBy: text('prepared_by').notNull(),
  createdBy: text('created_by'),
  updatedBy: text('updated_by'),
  revisionNumber: text('revision_number').default('REV-00').notNull(),
  currency: text('currency').default('XAF').notNull(),
  status: text('status').default('DRAFT').notNull(), // DRAFT, PENDING_REVIEW, APPROVED, REJECTED, ARCHIVED, COMPLETED
  overheadPercent: numeric('overhead_percent').default('0').notNull(),
  contingencyPercent: numeric('contingency_percent').default('0').notNull(),
  profitPercent: numeric('profit_percent').default('0').notNull(),
  taxPercent: numeric('tax_percent').default('0').notNull(),
  discountPercent: numeric('discount_percent').default('0'),
  subtotal: numeric('subtotal').default('0').notNull(),
  overheadAmount: numeric('overhead_amount').default('0').notNull(),
  contingencyAmount: numeric('contingency_amount').default('0').notNull(),
  profitAmount: numeric('profit_amount').default('0').notNull(),
  discountAmount: numeric('discount_amount').default('0'),
  transportAmount: numeric('transport_amount').default('0'),
  supervisionAmount: numeric('supervision_amount').default('0'),
  taxAmount: numeric('tax_amount').default('0').notNull(),
  grandTotal: numeric('grand_total').default('0').notNull(),
  notes: text('notes'),
  attachments: json('attachments'),
  aiResults: json('ai_results'),
  metadata: json('metadata'),
  pdfUrl: text('pdf_url'),
  approvedBy: text('approved_by'),
  approvedAt: timestamp('approved_at'),
  sentToClientAt: timestamp('sent_to_client_at'),
  sentToClientBy: text('sent_to_client_by'),
  consultantName: text('consultant_name'),
  consultantEmail: text('consultant_email'),
  contractType: text('contract_type').default('UNIT_RATE'), // 'LUMP_SUM', 'UNIT_RATE', 'COST_PLUS', 'DESIGN_BUILD', 'FIDIC_RED'
  tenderReference: text('tender_reference'),
  tenderDate: text('tender_date'),
  submissionDeadline: text('submission_deadline'),
  constructionCategory: text('construction_category').default('Commercial'), // 'Residential', 'Commercial', 'High-Rise', 'Infrastructure', 'Industrial'
  tenderMode: text('tender_mode').default('CLIENT_TENDER'), // 'INTERNAL_ESTIMATE', 'CLIENT_TENDER'
  approvalStage: text('approval_stage').default('DRAFT'), // 'DRAFT', 'QS_REVIEW', 'COMMERCIAL_REVIEW', 'TECHNICAL_REVIEW', 'DIRECTOR_APPROVAL', 'SUBMITTED', 'CONTRACT_AWARDED'
  approvalHistory: json('approval_history'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 21.5 Managed Units of Measurement Library
export const boqUnits = pgTable('boq_units', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  category: text('category').notNull(), // 'Length', 'Area', 'Volume', 'Weight', 'Time', 'Count', 'Masonry', 'Concrete', 'Steel', 'Roofing', 'Doors & Windows', 'Electrical', 'Plumbing', 'External Works'
  description: text('description'),
  isDefault: boolean('is_default').default(false).notNull(),
  isDisabled: boolean('is_disabled').default(false).notNull(),
  isFavourite: boolean('is_favourite').default(false).notNull(),
  displayOrder: integer('display_order').default(0).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 22. BOQ Sections table
export const boqSections = pgTable('boq_sections', {
  id: serial('id').primaryKey(),
  boqId: integer('boq_id').references(() => boqs.id, { onDelete: 'cascade' }).notNull(),
  sectionCode: text('section_code').notNull(),
  title: text('title').notNull(),
  displayOrder: integer('display_order').default(0).notNull(),
  subtotal: numeric('subtotal').default('0').notNull(),
});

// 23. BOQ Line Items table
export const boqItems = pgTable('boq_items', {
  id: serial('id').primaryKey(),
  sectionId: integer('section_id').references(() => boqSections.id, { onDelete: 'cascade' }).notNull(),
  boqId: integer('boq_id').references(() => boqs.id, { onDelete: 'cascade' }).notNull(),
  itemNumber: text('item_number').notNull(),
  description: text('description').notNull(),
  unit: text('unit').notNull(),
  quantity: numeric('quantity').default('0').notNull(),
  unitRate: numeric('unit_rate').default('0').notNull(),
  amount: numeric('amount').default('0').notNull(),
  notes: text('notes'),
  measurementBasis: text('measurement_basis'),
  internalMaterialCost: numeric('internal_material_cost').default('0').notNull(),
  internalLabourCost: numeric('internal_labour_cost').default('0').notNull(),
  internalPlantCost: numeric('internal_plant_cost').default('0').notNull(),
  internalOtherCost: numeric('internal_other_cost').default('0').notNull(),
  rateBreakdown: json('rate_breakdown'),
  dimensionSheet: json('dimension_sheet'),
  progressExecutedQty: numeric('progress_executed_qty').default('0'),
  progressExecutedPercent: numeric('progress_executed_percent').default('0'),
  displayOrder: integer('display_order').default(0).notNull(),
});

// 24. BOQ Revisions table
export const boqRevisions = pgTable('boq_revisions', {
  id: serial('id').primaryKey(),
  boqId: integer('boq_id').references(() => boqs.id, { onDelete: 'cascade' }).notNull(),
  revisionNumber: text('revision_number').notNull(),
  snapshotData: text('snapshot_data').notNull(),
  approvedBy: text('approved_by'),
  approvedAt: timestamp('approved_at').defaultNow().notNull(),
  pdfUrl: text('pdf_url'),
  notes: text('notes'),
});

// 25. BOQ Audit Logs table
export const boqAuditLogs = pgTable('boq_audit_logs', {
  id: serial('id').primaryKey(),
  boqId: integer('boq_id').references(() => boqs.id, { onDelete: 'cascade' }).notNull(),
  userId: text('user_id'),
  userEmail: text('user_email'),
  action: text('action').notNull(),
  details: text('details').notNull(),
  timestamp: timestamp('timestamp').defaultNow().notNull(),
});

// Additional Relations
export const structuralProjects = pgTable('structural_projects', {
  id: serial('id').primaryKey(),
  projectCode: text('project_code').notNull(),
  projectName: text('project_name').notNull(),
  clientName: text('client_name').notNull(),
  clientEmail: text('client_email'),
  location: text('location').notNull(),
  preparedBy: text('prepared_by').notNull(),
  status: text('status').default('DRAFT').notNull(),
  designInputs: json('design_inputs'),
  drawings: json('drawings'),
  detectedElements: json('detected_elements'),
  calculationsResult: json('calculations_result'),
  revisionNumber: text('revision_number').default('REV-01').notNull(),
  notes: text('notes'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const boqsRelations = relations(boqs, ({ one, many }) => ({
  project: one(projects, {
    fields: [boqs.projectId],
    references: [projects.id],
  }),
  client: one(users, {
    fields: [boqs.clientId],
    references: [users.id],
  }),
  sections: many(boqSections),
  items: many(boqItems),
  revisions: many(boqRevisions),
  auditLogs: many(boqAuditLogs),
}));

export const boqSectionsRelations = relations(boqSections, ({ one, many }) => ({
  boq: one(boqs, {
    fields: [boqSections.boqId],
    references: [boqs.id],
  }),
  items: many(boqItems),
}));

export const boqItemsRelations = relations(boqItems, ({ one }) => ({
  section: one(boqSections, {
    fields: [boqItems.sectionId],
    references: [boqSections.id],
  }),
  boq: one(boqs, {
    fields: [boqItems.boqId],
    references: [boqs.id],
  }),
}));

// Labour Calculator Table
export const labourCalculations = pgTable('labour_calculations', {
  id: serial('id').primaryKey(),
  quotationRef: text('quotation_ref').notNull(),
  projectName: text('project_name').notNull(),
  clientName: text('client_name').notNull(),
  clientEmail: text('client_email'),
  location: text('location').notNull(),
  projectType: text('project_type').notNull(),
  buildingFloors: integer('building_floors').default(1).notNull(),
  date: text('date').notNull(),
  preparedBy: text('prepared_by').notNull(),
  approvedBy: text('approved_by'),
  status: text('status').default('DRAFT').notNull(), // DRAFT, PENDING, FINAL, APPROVED, ARCHIVED, TRASH
  currency: text('currency').default('XAF').notNull(),
  overheadPercent: numeric('overhead_percent').default('10.00'),
  contingencyPercent: numeric('contingency_percent').default('5.00'),
  profitPercent: numeric('profit_percent').default('15.00'),
  discountPercent: numeric('discount_percent').default('0.00'),
  taxPercent: numeric('tax_percent').default('19.25'),
  baseSubtotal: numeric('base_subtotal').default('0.00'),
  overheadAmount: numeric('overhead_amount').default('0.00'),
  contingencyAmount: numeric('contingency_amount').default('0.00'),
  profitAmount: numeric('profit_amount').default('0.00'),
  discountAmount: numeric('discount_amount').default('0.00'),
  taxableNet: numeric('taxable_net').default('0.00'),
  taxAmount: numeric('tax_amount').default('0.00'),
  grandTotal: numeric('grand_total').default('0.00'),
  paidAmount: numeric('paid_amount').default('0.00'),
  balanceDue: numeric('balance_due').default('0.00'),
  revisionNumber: text('revision_number').default('REV-01').notNull(),
  sectionsData: json('sections_data').notNull(), // JSON list of sections & items
  revisionsHistory: json('revisions_history'), // List of past revisions
  auditLogsData: json('audit_logs_data'), // List of audit log actions
  notes: text('notes'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// AI Drawing Upload, Processing, Analysis & Quantity Takeoff Table
export const drawingTakeoffs = pgTable('drawing_takeoffs', {
  id: serial('id').primaryKey(),
  takeoffRef: text('takeoff_ref').notNull(),
  projectName: text('project_name').notNull(),
  clientName: text('client_name').notNull(),
  clientEmail: text('client_email'),
  location: text('location').notNull(),
  drawingName: text('drawing_name').notNull(),
  fileType: text('file_type').notNull(),
  fileSize: integer('file_size').default(0),
  fileUrl: text('file_url'),
  mimeType: text('mime_type'),
  metadata: json('metadata'), // pageCount, paperSize, scale, resolution, orientation, hash, softwareOrigin, revision, etc.
  analysisStage: text('analysis_stage').default('Validation').notNull(),
  pipelineLog: json('pipeline_log'), // Array of logs for all 12 stages & recovery attempts
  detectedElements: json('detected_elements').notNull(), // walls, columns, footings, beams, slabs, doors, windows, etc.
  quantitiesData: json('quantities_data').notNull(), // Block count, Concrete m3, Steel kg, Excavation m3, Formwork m2, etc.
  labourEstimateData: json('labour_estimate_data'), // Bronze, Silver, Gold, Platinum package totals and item breakdown
  status: text('status').default('DRAFT').notNull(), // DRAFT, IN_REVIEW, APPROVED, ARCHIVED, SOFT_DELETED
  aiVerified: boolean('ai_verified').default(false).notNull(),
  preparedBy: text('prepared_by').notNull(),
  approvedBy: text('approved_by'),
  approvalNotes: text('approval_notes'),
  revisionNumber: text('revision_number').default('REV-01').notNull(),
  revisionsHistory: json('revisions_history'),
  auditLogsData: json('audit_logs_data'),
  notes: text('notes'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// ==========================================
// MADECC AI CONSTRUCTION INTELLIGENCE TABLES
// ==========================================

// 26. Construction Projects Table
export const constructionProjects = pgTable('construction_projects', {
  id: serial('id').primaryKey(),
  projectId: text('project_id').notNull().unique(),
  projectName: text('project_name').notNull(),
  client: text('client').notNull(),
  contractor: text('contractor'),
  consultant: text('consultant'),
  location: text('location').notNull(),
  gpsCoordinates: text('gps_coordinates'),
  buildingType: text('building_type').notNull().default('Residential'),
  numberOfFloors: integer('number_of_floors').default(1),
  currency: text('currency').notNull().default('XAF'),
  contractSum: numeric('contract_sum').default('0'),
  startDate: text('start_date'),
  completionDate: text('completion_date'),
  projectStatus: text('project_status').notNull().default('Planning'), // Planning, Active, Completed, On-Hold, Archived
  createdBy: text('created_by'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 27. Construction Drawings Table
export const constructionDrawings = pgTable('construction_drawings', {
  id: serial('id').primaryKey(),
  projectId: text('project_id').notNull(),
  title: text('title').notNull(),
  fileName: text('file_name').notNull(),
  fileUrl: text('file_url').notNull(),
  fileType: text('file_type').notNull(), // PDF, DWG, DXF, IFC, PNG, JPG
  fileSizeMb: numeric('file_size_mb'),
  category: text('category').notNull().default('Architectural'), // Architectural, Structural, MEP, Civil
  version: text('version').notNull().default('v1.0'),
  uploadedBy: text('uploaded_by'),
  uploadedAt: timestamp('uploaded_at').defaultNow().notNull(),
});

// 28. Drawing Analysis Output Table
export const drawingAnalysis = pgTable('drawing_analysis', {
  id: serial('id').primaryKey(),
  drawingId: integer('drawing_id'),
  projectId: text('project_id').notNull(),
  detectedElements: json('detected_elements').notNull(), // Rooms, Dimensions, Columns, Beams, Foundations, etc.
  confidenceScore: numeric('confidence_score').default('95.0'),
  engineerStatus: text('engineer_status').default('Pending Review'), // Pending Review, Approved, Rejected
  reviewedBy: text('reviewed_by'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 29. Quantities Take-Off Table
export const quantitiesTakeoff = pgTable('quantities_takeoff', {
  id: serial('id').primaryKey(),
  projectId: text('project_id').notNull(),
  item: text('item').notNull(),
  category: text('category').notNull(), // Earthworks, Foundation, Structure, Architectural, Openings
  description: text('description').notNull(),
  source: text('source'),
  formula: text('formula'),
  quantity: numeric('quantity').notNull().default('0'),
  unit: text('unit').notNull(),
  confidenceLevel: numeric('confidence_level').default('95.0'),
  approved: boolean('approved').default(false),
  approvedBy: text('approved_by'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 30. Construction Programmes (Schedules & Gantt) Table
export const constructionProgrammes = pgTable('construction_programmes', {
  id: serial('id').primaryKey(),
  projectId: text('project_id').notNull(),
  programmeName: text('programme_name').notNull(),
  activitiesData: json('activities_data').notNull(), // List of activities, start, duration, dependencies, critical path, % complete
  completionPercentage: numeric('completion_percentage').default('0'),
  status: text('status').default('Draft'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 31. Procurement Orders & Material Tracking
export const procurementOrders = pgTable('procurement_orders', {
  id: serial('id').primaryKey(),
  projectId: text('project_id').notNull(),
  materialName: text('material_name').notNull(),
  quantity: numeric('quantity').notNull().default('0'),
  unit: text('unit').notNull(),
  requiredDate: text('required_date'),
  supplier: text('supplier'),
  purchaseStatus: text('purchase_status').default('Draft'), // Draft, Ordered, Shipped, Delivered, Cancelled
  cost: numeric('cost').default('0'),
  deliveryStatus: text('delivery_status').default('Pending'),
  stockBalance: numeric('stock_balance').default('0'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 32. Reinforcement Bar Bending Schedules Table
export const reinforcementSchedules = pgTable('reinforcement_schedules', {
  id: serial('id').primaryKey(),
  projectId: text('project_id').notNull(),
  member: text('member').notNull(), // Beam, Column, Slab, Footing
  barMark: text('bar_mark').notNull(),
  shapeCode: text('shape_code').notNull(),
  diameterMm: integer('diameter_mm').notNull(),
  cutLengthM: numeric('cut_length_m').notNull(),
  totalBars: integer('total_bars').notNull(),
  totalWeightKg: numeric('total_weight_kg').notNull(),
  cuttingList: json('cutting_list'),
  approved: boolean('approved').default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 33. Cashflow Forecasts Table
export const cashflowForecasts = pgTable('cashflow_forecasts', {
  id: serial('id').primaryKey(),
  projectId: text('project_id').notNull(),
  periodName: text('period_name').notNull(), // e.g. Month 1, Week 1
  forecastData: json('forecast_data').notNull(), // Income, Materials, Labour, Equipment, Expenses, Profit, Balance
  sCurveData: json('s_curve_data'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 34. Structural Engineering Assistant Calculations Table
export const structuralCalculations = pgTable('structural_calculations', {
  id: serial('id').primaryKey(),
  projectId: text('project_id').notNull(),
  elementName: text('element_name').notNull(), // Beam, Column, Slab, Foundation
  designCode: text('design_code').default('EN 1992 Eurocode 2').notNull(),
  inputsData: json('inputs_data').notNull(),
  stepsData: json('steps_data').notNull(),
  resultsData: json('results_data').notNull(),
  approvedByEngineer: boolean('approved_by_engineer').default(false),
  engineerName: text('engineer_name'),
  disclaimerNotice: text('disclaimer_notice').default('AI-generated engineering outputs are design assistance drafts. Final responsibility, verification and approval remain with qualified engineers.'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 35. Module Versions & Audits Table
export const moduleVersions = pgTable('module_versions', {
  id: serial('id').primaryKey(),
  projectId: text('project_id').notNull(),
  moduleName: text('module_name').notNull(),
  versionNumber: text('version_number').notNull(),
  userEmail: text('user_email').notNull(),
  changeDescription: text('change_description').notNull(),
  snapshotData: json('snapshot_data').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 36. Enterprise Master Cost Library Table
export const costLibraryItems = pgTable('cost_library_items', {
  id: serial('id').primaryKey(),
  itemCode: text('item_code').notNull(),
  category: text('category').notNull(), // Material, Labour, Plant, Fuel, Transport, Subcontractor
  name: text('name').notNull(),
  unit: text('unit').notNull(),
  basePriceXaf: numeric('base_price_xaf').notNull().default('0'),
  doualaPrice: numeric('douala_price').default('0'),
  yaoundePrice: numeric('yaounde_price').default('0'),
  garouaPrice: numeric('garoua_price').default('0'),
  supplierName: text('supplier_name'),
  brand: text('brand'),
  specifications: text('specifications'),
  lastUpdated: timestamp('last_updated').defaultNow().notNull(),
  updatedBy: text('updated_by'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 37. Change Orders / Variation Orders (VO) Table
export const boqChangeOrders = pgTable('boq_change_orders', {
  id: serial('id').primaryKey(),
  boqId: integer('boq_id').notNull(),
  projectId: text('project_id').notNull(),
  variationNumber: text('variation_number').notNull(), // VO-001
  title: text('title').notNull(),
  reason: text('reason').notNull(),
  costDifference: numeric('cost_difference').notNull().default('0'),
  timeExtensionDays: integer('time_extension_days').default(0),
  status: text('status').default('DRAFT'), // DRAFT, SUBMITTED, ENGINEER_APPROVED, CLIENT_APPROVED, REJECTED
  requestedBy: text('requested_by'),
  approvedBy: text('approved_by'),
  itemsData: json('items_data'), // List of added/modified/deleted items
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 38. Enterprise Inventory & Warehouses Table
export const inventoryItems = pgTable('inventory_items', {
  id: serial('id').primaryKey(),
  warehouseName: text('warehouse_name').notNull().default('Main Douala Yard'),
  materialCode: text('material_code').notNull(),
  materialName: text('material_name').notNull(),
  unit: text('unit').notNull(),
  quantityInStock: numeric('quantity_in_stock').notNull().default('0'),
  minStock: numeric('min_stock').default('100'),
  maxStock: numeric('max_stock').default('5000'),
  wastagePercent: numeric('wastage_percent').default('3.5'),
  qrCodeToken: text('qr_code_token'),
  lastRestockedAt: timestamp('last_restocked_at').defaultNow(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 39. Interim Payment Certificates (IPC) Table
export const paymentCertificates = pgTable('payment_certificates', {
  id: serial('id').primaryKey(),
  projectId: text('project_id').notNull(),
  boqId: integer('boq_id').notNull(),
  ipcNumber: text('ipc_number').notNull(), // IPC-001
  periodName: text('period_name').notNull(), // Month 1, Progress Claim #1
  grossWorkDone: numeric('gross_work_done').notNull().default('0'),
  previousClaimed: numeric('previous_claimed').default('0'),
  currentClaimed: numeric('current_claimed').notNull().default('0'),
  retentionDeduction: numeric('retention_deduction').default('0'),
  advanceRepayment: numeric('advance_repayment').default('0'),
  netAmountPayable: numeric('net_amount_payable').notNull().default('0'),
  status: text('status').default('DRAFT'), // DRAFT, QS_VERIFIED, ENGINEER_CERTIFIED, CLIENT_APPROVED, PAID
  certifiedDate: text('certified_date'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 40. Subcontracts & Trade Packages Table
export const subcontractPackages = pgTable('subcontract_packages', {
  id: serial('id').primaryKey(),
  projectId: text('project_id').notNull(),
  subcontractorName: text('subcontractor_name').notNull(),
  tradePackage: text('trade_package').notNull(), // Steel Fabrication, Plumbing, Electrical
  contractSum: numeric('contract_sum').notNull().default('0'),
  progressPercentage: numeric('progress_percentage').default('0'),
  totalPaid: numeric('total_paid').default('0'),
  retentionHeld: numeric('retention_held').default('0'),
  status: text('status').default('ACTIVE'), // ACTIVE, COMPLETED, TERMINATED
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 41. Daily Site Logs & Inspection Records Table
export const siteDailyLogs = pgTable('site_daily_logs', {
  id: serial('id').primaryKey(),
  projectId: text('project_id').notNull(),
  logDate: text('log_date').notNull(),
  weatherCondition: text('weather_condition').default('Sunny / Clear'),
  workforceCount: integer('workforce_count').default(0),
  workDoneSummary: text('work_done_summary').notNull(),
  concreteCubeTests: json('concrete_cube_tests'), // List of slump tests, 7-day, 28-day strength
  sitePhotos: json('site_photos'), // Cloudinary/storage URLs
  siteInstructions: text('site_instructions'),
  rfisAndIssues: text('rfis_and_issues'),
  recordedBy: text('recorded_by').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 42. Staff Access & Login Keys Table (Admin-Controlled Provisioning)
export const staffAccessKeys = pgTable('staff_access_keys', {
  id: serial('id').primaryKey(),
  employeeNumber: text('employee_number').notNull().unique(), // EMP-2026-001
  loginKey: text('login_key').notNull().unique(), // MDCC-ENG-8F4K29
  tempPassword: text('temp_password').notNull(),
  email: text('email').notNull(),
  username: text('username').notNull(),
  fullName: text('full_name').notNull(),
  department: text('department').notNull().default('Engineering'),
  position: text('position').notNull().default('Project Engineer'),
  assignedProjects: json('assigned_projects'), // ["PROJECT-001", "Douala Bridge Phase 2"]
  assignedPermissions: json('assigned_permissions'), // ["boq_read", "boq_write", "takeoff_view", "site_logs"]
  status: text('status').notNull().default('PENDING'), // PENDING, ACTIVATED, SUSPENDED, DISABLED, EXPIRED
  createdBy: text('created_by').notNull().default('Adminmadeccgroup'),
  activatedAt: timestamp('activated_at'),
  expiresAt: timestamp('expires_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 43. Employee HR Profiles Table
export const employeeProfiles = pgTable('employee_profiles', {
  id: serial('id').primaryKey(),
  employeeNumber: text('employee_number').notNull().unique(),
  email: text('email').notNull().unique(),
  fullName: text('full_name').notNull(),
  gender: text('gender').default('Male'),
  dob: text('dob'),
  nationality: text('nationality').default('Cameroonian'),
  nationalId: text('national_id'),
  passportNumber: text('passport_number'),
  taxNumber: text('tax_number'),
  socialSecurityNumber: text('social_security_number'), // CNPS
  phone: text('phone'),
  address: text('address'),
  emergencyContact: text('emergency_contact'),
  department: text('department').notNull(),
  position: text('position').notNull(),
  reportingManager: text('reporting_manager').default('Adminmadeccgroup'),
  employmentDate: text('employment_date'),
  employmentType: text('employment_type').default('FULL_TIME'), // FULL_TIME, CONTRACT, CONSULTANT
  salaryXaf: numeric('salary_xaf').default('0'),
  allowancesXaf: numeric('allowances_xaf').default('0'),
  bankDetails: text('bank_details'),
  skills: json('skills'), // ["Quantity Surveying", "Eurocode 2", "Civil 3D", "AutoCAD"]
  certifications: json('certifications'), // ["COBAC Registered Engineer", "PMP", "RICS Fellow"]
  engineeringRegistration: text('engineering_registration'), // ONIGC Registration No.
  leaveBalanceDays: integer('leave_balance_days').default(24),
  status: text('status').default('ACTIVE'), // ACTIVE, ON_LEAVE, SUSPENDED, TERMINATED
  digitalSignatureUrl: text('digital_signature_url'),
  passportPhotoUrl: text('passport_photo_url'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 44. Immutable Staff Security & Action Audit Logs Table
export const staffAuditLogs = pgTable('staff_audit_logs', {
  id: serial('id').primaryKey(),
  adminUser: text('admin_user').notNull(), // Adminmadeccgroup or acting user
  targetEmployee: text('target_employee'),
  action: text('action').notNull(), // GENERATE_LOGIN_KEY, ACTIVATE_ACCOUNT, RESET_PASSWORD, SUSPEND_USER, UPDATE_PERMISSIONS, LOGIN_FAILED, LOGIN_SUCCESS
  details: text('details').notNull(),
  ipAddress: text('ip_address').default('127.0.0.1'),
  deviceInfo: text('device_info').default('Enterprise Web Client'),
  module: text('module').default('STAFF_MANAGEMENT'),
  previousValue: text('previous_value'),
  newValue: text('new_value'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 45. Staff & Department Announcements Table
export const staffAnnouncements = pgTable('staff_announcements', {
  id: serial('id').primaryKey(),
  title: text('title').notNull(),
  content: text('content').notNull(),
  department: text('department').default('ALL'),
  author: text('author').default('Adminmadeccgroup'),
  priority: text('priority').default('NORMAL'), // URGENT, NORMAL, LOW
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 46. Staff RBAC Roles & Template Permissions Table
export const staffRoles = pgTable('staff_roles', {
  id: serial('id').primaryKey(),
  roleName: text('role_name').notNull().unique(), // Managing Director, Lead QS, Site Engineer, Safety Inspector, Auditor
  description: text('description'),
  department: text('department').default('Engineering'),
  permissions: json('permissions'), // Matrix of allowed module actions
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 47. Staff Notifications Feed Table
export const staffNotifications = pgTable('staff_notifications', {
  id: serial('id').primaryKey(),
  employeeNumber: text('employee_number').notNull(), // Target employee or ALL
  title: text('title').notNull(),
  message: text('message').notNull(),
  category: text('category').default('SYSTEM'), // ASSIGNMENT, APPROVAL, SECURITY, DEADLINE, ANNOUNCEMENT
  isRead: integer('is_read').default(0),
  actionUrl: text('action_url'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 48. Staff Security & Authentication History Table
export const staffLoginHistory = pgTable('staff_login_history', {
  id: serial('id').primaryKey(),
  employeeNumber: text('employee_number').notNull(),
  loginKeyUsed: text('login_key_used'),
  ipAddress: text('ip_address').default('127.0.0.1'),
  deviceInfo: text('device_info').default('Enterprise Web Client'),
  status: text('status').notNull(), // SUCCESS, FAILED_KEY, FAILED_PASSWORD, ACCOUNT_SUSPENDED
  failureReason: text('failure_reason'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 49. Staff Performance & KPI Review Table
export const staffPerformanceReviews = pgTable('staff_performance_reviews', {
  id: serial('id').primaryKey(),
  employeeNumber: text('employee_number').notNull(),
  reviewerName: text('reviewer_name').default('Adminmadeccgroup'),
  reviewPeriod: text('review_period').notNull(), // e.g. "Q1 2026", "Annual 2025"
  kpiScore: numeric('kpi_score').default('85.0'), // 0 - 100
  qualityRating: numeric('quality_rating').default('90.0'),
  safetyRating: numeric('safety_rating').default('95.0'),
  completedTasksCount: integer('completed_tasks_count').default(12),
  comments: text('comments'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 50. Staff Training & Certification Records Table
export const staffTrainingRecords = pgTable('staff_training_records', {
  id: serial('id').primaryKey(),
  employeeNumber: text('employee_number').notNull(),
  courseTitle: text('course_title').notNull(),
  institution: text('institution').default('ONIGC / Eurocode Academy'),
  completionDate: text('completion_date'),
  expiryDate: text('expiry_date'),
  certificateUrl: text('certificate_url'),
  status: text('status').default('COMPLETED'), // COMPLETED, IN_PROGRESS, EXPIRED
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 51. Social Media Channels Table
export const socialMediaChannels = pgTable('social_media_channels', {
  id: serial('id').primaryKey(),
  platform: text('platform').notNull(), // youtube, facebook, instagram, whatsapp, tiktok, linkedin, twitter, custom
  channelName: text('channel_name').notNull(), // e.g. "MADECC GROUP Official YouTube", "MADECC Cameroon FB"
  accountHandle: text('account_handle'), // @madeccgroup_cm
  accountId: text('account_id'), // Provider account or page ID
  profileImageUrl: text('profile_image_url'),
  status: text('status').notNull().default('CONNECTED'), // NOT_CONNECTED, CONNECTING, CONNECTED, TOKEN_EXPIRING, TOKEN_EXPIRED, REAUTH_REQUIRED, ERROR, DISCONNECTED
  healthStatus: text('health_status').default('HEALTHY'), // HEALTHY, WARNING, EXPIRED, ERROR
  approvalStatus: text('approval_status').default('APPROVED'), // PENDING, APPROVED, REJECTED
  apiKeyOrToken: text('api_key_or_token'),
  accessTokenEncrypted: text('access_token_encrypted'),
  refreshTokenEncrypted: text('refresh_token_encrypted'),
  tokenExpiresAt: timestamp('token_expires_at'),
  scopes: json('scopes'),
  webhookUrl: text('webhook_url'),
  isCustom: boolean('is_custom').default(false),
  connectedBy: text('connected_by'),
  connectedAt: timestamp('connected_at'),
  lastSuccessfulApiCheck: timestamp('last_successful_api_check'),
  lastErrorCode: text('last_error_code'),
  lastErrorMessage: text('last_error_message'),
  metadata: json('metadata'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 53. Social Media Posts & SEO Content Table
export const socialMediaPosts = pgTable('social_media_posts', {
  id: serial('id').primaryKey(),
  title: text('title').notNull(),
  seoTopic: text('seo_topic'),
  targetPlatforms: json('target_platforms'), // Array of strings e.g. ["youtube", "facebook", "instagram", "whatsapp", "tiktok"]
  caption: text('caption').notNull(),
  hashtags: text('hashtags'),
  ctaText: text('cta_text'),
  mediaUrl: text('media_url'), // Image or video file link
  mediaType: text('media_type').default('image'), // image, video, document, gallery
  status: text('status').notNull().default('DRAFT'), // DRAFT, SCHEDULED, PUBLISHED, FAILED
  scheduledAt: timestamp('scheduled_at'),
  publishedAt: timestamp('published_at'),
  reachEstimate: integer('reach_estimate').default(0),
  engagementCount: integer('engagement_count').default(0),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 54. Public Project Budget Estimates Table
export const projectBudgetEstimates = pgTable('project_budget_estimates', {
  id: serial('id').primaryKey(),
  estimateReference: text('estimate_reference').notNull().unique(), // MADECC-EST-2026-000245
  clientName: text('client_name'),
  clientEmail: text('client_email'),
  clientPhone: text('client_phone'),
  preferredContactMethod: text('preferred_contact_method').default('WhatsApp'),
  projectTimeline: text('project_timeline'),
  projectType: text('project_type').notNull(),
  customProjectType: text('custom_project_type'),
  location: text('location').notNull(),
  region: text('region'),
  totalFloorAreaM2: numeric('total_floor_area_m2').notNull(),
  numberOfFloors: integer('number_of_floors').default(1),
  constructionStandard: text('construction_standard').notNull().default('Standard'),
  buildingConfiguration: json('building_configuration'), // basement, roofType, foundationType, structuralSystem, wallConstruction, floorsBreakdown
  selectedScopes: json('selected_scopes'), // array of included scopes
  selectedFinishes: json('selected_finishes'), // flooring, doors, windows, kitchen, bathroom, painting
  mode: text('mode').default('quick'), // 'quick' | 'detailed'
  estimatedBudgetMin: numeric('estimated_budget_min').notNull(),
  estimatedBudgetMax: numeric('estimated_budget_max').notNull(),
  estimatedBudgetExpected: numeric('estimated_budget_expected').notNull(),
  costPerM2: numeric('cost_per_m2'),
  rateVersion: text('rate_version').default('MADECC-RATES-2026-08').notNull(),
  rateSnapshot: json('rate_snapshot'), // snapshot of rates used during calculation
  lineItemsBreakdown: json('line_items_breakdown'), // category breakdown
  status: text('status').default('CALCULATED').notNull(), // DRAFT, CALCULATED, SAVED, CONTACT_REQUESTED, REVIEW_REQUIRED, CONVERTED_TO_LEAD, CONVERTED_TO_PROJECT, EXPIRED, ARCHIVED
  leadStatus: text('lead_status').default('NEW'), // NEW, CONTACTED, BOQ_REQUESTED, QUALIFIED, CLOSED
  convertedProjectId: integer('converted_project_id'),
  convertedBoqId: integer('converted_boq_id'),
  notes: text('notes'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 55. Quote Requests Table (Multi-step project intake system)
export const quoteRequests = pgTable('quote_requests', {
  id: serial('id').primaryKey(),
  referenceNumber: text('reference_number').notNull().unique(), // e.g. MADECC-REQ-2026-0001
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  clientName: text('client_name').notNull(),
  clientCompany: text('client_company'),
  clientEmail: text('client_email').notNull(),
  clientPhone: text('client_phone').notNull(),
  whatsappNumber: text('whatsapp_number'),
  preferredContactMethod: text('preferred_contact_method').default('WhatsApp'),
  preferredContactTime: text('preferred_contact_time').default('Any time'),
  projectType: text('project_type').notNull(), // Residential, Commercial, Industrial, Institutional, Infrastructure, Renovation, Extension, Other
  servicesRequested: json('services_requested').notNull(), // Array of service strings
  region: text('region').notNull(), // Centre, Littoral, South, etc.
  division: text('division'),
  subdivision: text('subdivision'),
  city: text('city'),
  neighborhood: text('neighborhood'),
  siteAddress: text('site_address'),
  latitude: numeric('latitude'),
  longitude: numeric('longitude'),
  projectName: text('project_name').notNull(),
  projectDescription: text('project_description'),
  buildingType: text('building_type'), // Bungalow, Duplex, Apartment, Villa, Office, Hotel, Warehouse, School, Hospital, Shop, Factory, Other
  storeys: integer('storeys').default(1),
  floorArea: numeric('floor_area'),
  floorAreaUnit: text('floor_area_unit').default('m²'),
  siteStatus: text('site_status'), // Land acquired, Land being acquired, Existing building, Construction started, Existing structure requiring renovation
  projectStage: text('project_stage'), // Idea / Concept, Land acquired, Architectural design available, Structural design available, BOQ available, Ready for tender, Contractor selection, Construction started, Renovation required, Other
  budgetCurrency: text('budget_currency').default('XAF'),
  budgetMin: numeric('budget_min'),
  budgetMax: numeric('budget_max'),
  budgetRangeText: text('budget_range_text'),
  desiredStartDate: timestamp('desired_start_date'),
  expectedCompletionDate: timestamp('expected_completion_date'),
  urgency: text('urgency').default('Standard'), // Low, Standard, High, Urgent
  additionalNotes: text('additional_notes'),
  source: text('source').default('Website Direct'), // Budget Calculator, Cost Guide, Services Page, Project Page, Insights, Direct
  sourceMetadata: json('source_metadata'),
  status: text('status').default('NEW').notNull(), // NEW, UNDER_REVIEW, NEEDS_INFORMATION, SITE_ASSESSMENT, ESTIMATING, QUOTATION_PREPARATION, QUOTATION_SENT, NEGOTIATION, WON, LOST, ARCHIVED
  priority: text('priority').default('NORMAL').notNull(), // LOW, NORMAL, HIGH, URGENT
  assignedTo: integer('assigned_to').references(() => users.id, { onDelete: 'set null' }),
  internalNotes: text('internal_notes'),
  activityTimeline: json('activity_timeline'), // Array of timeline event objects
  convertedProjectId: integer('converted_project_id'),
  convertedBoqId: integer('converted_boq_id'),
  convertedEstimateId: integer('converted_estimate_id'),
  adminNotificationStatus: text('admin_notification_status').default('PENDING'), // PENDING, SENT, FAILED
  clientConfirmationStatus: text('client_confirmation_status').default('PENDING'), // PENDING, SENT, FAILED
  adminNotificationSentAt: timestamp('admin_notification_sent_at'),
  clientConfirmationSentAt: timestamp('client_confirmation_sent_at'),
  emailError: text('email_error'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 56. Quote Request Documents Table
export const quoteRequestDocuments = pgTable('quote_request_documents', {
  id: serial('id').primaryKey(),
  quoteRequestId: integer('quote_request_id').references(() => quoteRequests.id, { onDelete: 'cascade' }).notNull(),
  fileName: text('file_name').notNull(),
  fileUrl: text('file_url').notNull(),
  fileType: text('file_type'),
  fileSize: integer('file_size'),
  uploadedAt: timestamp('uploaded_at').defaultNow().notNull(),
});

// =========================================================================
// 57. SUSTAINABILITY & SOCIAL IMPACT TABLES
// =========================================================================
export const sustainabilityContent = pgTable('sustainability_content', {
  id: serial('id').primaryKey(),
  title: text('title').notNull().default('Sustainability & Social Impact'),
  eyebrow: text('eyebrow').default('ESG & Environmental Responsibility'),
  heroSubtitle: text('hero_subtitle').notNull().default('Building responsibly. Creating lasting value.'),
  heroImage: text('hero_image'),
  introduction: text('introduction').notNull(),
  environmentalPolicy: text('environmental_policy'),
  safetyPolicy: text('safety_policy'),
  localEconomicCommitment: text('local_economic_commitment'),
  documents: json('documents'), // [{ title, fileUrl, docType, version }]
  ctaTitle: text('cta_title'),
  ctaSubtitle: text('cta_subtitle'),
  ctaButtonLabel: text('cta_button_label'),
  ctaButtonTarget: text('cta_button_target').default('request-a-quote'),
  sectionVisibility: jsonb('section_visibility'),
  seoConfig: jsonb('seo_config'),
  draftPayload: jsonb('draft_payload'),
  status: text('status').notNull().default('PUBLISHED'), // PUBLISHED, UNPUBLISHED, SCHEDULED
  version: integer('version').notNull().default(1),
  scheduledPublishAt: timestamp('scheduled_publish_at'),
  publishedAt: timestamp('published_at'),
  publishedBy: text('published_by'),
  updatedBy: text('updated_by'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const sustainabilityInitiatives = pgTable('sustainability_initiatives', {
  id: serial('id').primaryKey(),
  title: text('title').notNull(),
  category: text('category').notNull().default('Sustainable Construction'), // Sustainable Construction, Environmental Responsibility, Resource Efficiency, Safety & Health
  description: text('description').notNull(),
  impactSummary: text('impact_summary'),
  image: text('image'),
  documents: json('documents'),
  displayOrder: integer('display_order').default(1).notNull(),
  status: text('status').default('PUBLISHED').notNull(), // DRAFT, PENDING_REVIEW, APPROVED, PUBLISHED, UNPUBLISHED, ARCHIVED
  featured: boolean('featured').default(false).notNull(),
  createdBy: text('created_by'),
  updatedBy: text('updated_by'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const socialImpactProjects = pgTable('social_impact_projects', {
  id: serial('id').primaryKey(),
  title: text('title').notNull(),
  category: text('category').notNull().default('Community Participation'), // Local Employment, Skills Development, Technical Training, Community Participation, Health & Safety
  location: text('location').notNull(),
  dateCompleted: text('date_completed'),
  description: text('description').notNull(),
  impactMetricsText: text('impact_metrics_text'), // e.g. "120 Local Youth Trained; 15 Subcontractors engaged"
  image: text('image'),
  gallery: json('gallery'),
  documents: json('documents'),
  displayOrder: integer('display_order').default(1).notNull(),
  status: text('status').default('PUBLISHED').notNull(), // DRAFT, PENDING_REVIEW, APPROVED, PUBLISHED, UNPUBLISHED, ARCHIVED
  featured: boolean('featured').default(false).notNull(),
  createdBy: text('created_by'),
  updatedBy: text('updated_by'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const impactMetrics = pgTable('impact_metrics', {
  id: serial('id').primaryKey(),
  label: text('label').notNull(), // e.g. "People Trained", "Local Workers Engaged", "Local Suppliers Supported"
  value: text('value').notNull(), // e.g. "2,500+", "85%"
  category: text('category').notNull().default('Social Impact'), // Employment, Training, Safety, Environment, Community
  icon: text('icon').default('Users'),
  displayOrder: integer('display_order').default(1).notNull(),
  status: text('status').default('PUBLISHED').notNull(),
  updatedBy: text('updated_by'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const sustainabilityRevisions = pgTable('sustainability_revisions', {
  id: serial('id').primaryKey(),
  version: integer('version').notNull(),
  snapshotJson: jsonb('snapshot_json').notNull(),
  action: text('action').notNull().default('PUBLISH'),
  changeSummary: text('change_summary'),
  createdBy: text('created_by'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// =========================================================================
// 58. FAQ / HELP CENTRE TABLES
// =========================================================================
export const faqCategories = pgTable('faq_categories', {
  id: serial('id').primaryKey(),
  name: text('name').notNull().unique(), // General, Construction, Engineering, Quantity Surveying, BOQ & Estimation, Budget & Costs, Project Management, Request a Quote, Drawings & Documents, Payments, Site Assessment, Suppliers, Tenders, Careers
  slug: text('slug').notNull().unique(),
  description: text('description'),
  icon: text('icon').default('HelpCircle'),
  displayOrder: integer('display_order').default(1).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const faqs = pgTable('faqs', {
  id: serial('id').primaryKey(),
  question: text('question').notNull(),
  answer: text('answer').notNull(),
  categoryId: integer('category_id').references(() => faqCategories.id, { onDelete: 'cascade' }),
  categoryName: text('category_name').notNull().default('General'),
  tags: json('tags'), // string[] e.g. ["quote", "payment", "estimation"]
  featured: boolean('featured').default(false).notNull(),
  displayOrder: integer('display_order').default(1).notNull(),
  status: text('status').default('PUBLISHED').notNull(), // DRAFT, PENDING_REVIEW, APPROVED, PUBLISHED, UNPUBLISHED, ARCHIVED
  author: text('author').default('MADECC Editorial Team'),
  reviewer: text('reviewer'),
  publishedAt: timestamp('published_at').defaultNow(),
  seoTitle: text('seo_title'),
  seoDescription: text('seo_description'),
  relatedService: text('related_service'),
  relatedPage: text('related_page'),
  createdBy: text('created_by'),
  updatedBy: text('updated_by'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// =========================================================================
// 59. SUPPLIERS & SUBCONTRACTORS TABLES
// =========================================================================
export const supplierSubcontractorCategories = pgTable('supplier_subcontractor_categories', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(), // Cement, Steel, Masonry, Plumbing, Electrical, HVAC, etc.
  type: text('type').notNull().default('supplier'), // 'supplier' | 'subcontractor'
  description: text('description'),
  displayOrder: integer('display_order').default(1).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const supplierApplications = pgTable('supplier_applications', {
  id: serial('id').primaryKey(),
  applicationNumber: text('application_number').notNull().unique(), // MADECC-SUP-2026-0001
  companyName: text('company_name').notNull(),
  registrationNumber: text('registration_number').notNull(),
  companyType: text('company_type').notNull().default('SARL'), // SARL, SA, ETS, Multinational
  country: text('country').notNull().default('Cameroon'),
  region: text('region').notNull(),
  division: text('division'),
  city: text('city').notNull(),
  address: text('address').notNull(),
  website: text('website'),
  contactPerson: text('contact_person').notNull(),
  position: text('position').notNull(),
  email: text('email').notNull(),
  phone: text('phone').notNull(),
  whatsapp: text('whatsapp'),
  supplierCategory: text('supplier_category').notNull(),
  products: text('products').notNull(),
  yearsInBusiness: integer('years_in_business').default(1),
  serviceRegions: json('service_regions'), // string[]
  capacity: text('capacity'),
  previousProjects: text('previous_projects'),
  majorClients: text('major_clients'),
  complianceDocuments: json('compliance_documents'), // [{ title, docType, fileUrl, uploadedAt }]
  declarationAccepted: boolean('declaration_accepted').default(true).notNull(),
  status: text('status').default('SUBMITTED').notNull(), // SUBMITTED, UNDER_REVIEW, DOCUMENT_VERIFICATION, APPROVED, REJECTED, NEEDS_INFORMATION, SUSPENDED, ARCHIVED
  reviewerNotes: text('reviewer_notes'), // Confidential internal notes
  assignedReviewer: text('assigned_reviewer'),
  assignedReviewerId: integer('assigned_reviewer_id').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const subcontractorApplications = pgTable('subcontractor_applications', {
  id: serial('id').primaryKey(),
  applicationNumber: text('application_number').notNull().unique(), // MADECC-SUB-2026-0001
  companyName: text('company_name').notNull(),
  trade: text('trade').notNull(), // Masonry, Carpentry, Steel fixing, Roofing, Plumbing, Electrical, Tiling, HVAC, Civil, Earthworks, etc.
  yearsInBusiness: integer('years_in_business').default(1),
  workforceSize: integer('workforce_size').default(5),
  equipmentOwned: text('equipment_owned'),
  previousProjects: text('previous_projects'),
  geographicCoverage: text('geographic_coverage'),
  safetyRecord: text('safety_record'),
  certifications: text('certifications'),
  referencesList: text('references_list'),
  country: text('country').notNull().default('Cameroon'),
  region: text('region').notNull(),
  city: text('city').notNull(),
  address: text('address').notNull(),
  contactPerson: text('contact_person').notNull(),
  position: text('position').notNull(),
  email: text('email').notNull(),
  phone: text('phone').notNull(),
  whatsapp: text('whatsapp'),
  complianceDocuments: json('compliance_documents'), // [{ title, docType, fileUrl }]
  declarationAccepted: boolean('declaration_accepted').default(true).notNull(),
  status: text('status').default('SUBMITTED').notNull(), // SUBMITTED, UNDER_REVIEW, DOCUMENT_VERIFICATION, APPROVED, REJECTED, NEEDS_INFORMATION, SUSPENDED, ARCHIVED
  reviewerNotes: text('reviewer_notes'), // Confidential internal notes
  assignedReviewer: text('assigned_reviewer'),
  assignedReviewerId: integer('assigned_reviewer_id').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// =========================================================================
// 60. TENDERS & OPPORTUNITIES TABLES
// =========================================================================
export const tenderCategories = pgTable('tender_categories', {
  id: serial('id').primaryKey(),
  name: text('name').notNull().unique(), // Construction, Civil Works, Engineering, Materials Supply, Equipment, Specialist Works, Subcontracting, Consultancy, Partnerships, Other
  description: text('description'),
  displayOrder: integer('display_order').default(1).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const tenders = pgTable('tenders', {
  id: serial('id').primaryKey(),
  tenderNumber: text('tender_number').notNull().unique(), // e.g. TND-2026-MDCC-001
  title: text('title').notNull(),
  slug: text('slug').notNull().unique(),
  categoryId: integer('category_id').references(() => tenderCategories.id, { onDelete: 'set null' }),
  categoryName: text('category_name').notNull().default('Construction'),
  clientProject: text('client_project').notNull(),
  location: text('location').notNull(),
  description: text('description').notNull(),
  scopeOfWork: text('scope_of_work').notNull(),
  eligibility: text('eligibility').notNull(),
  requiredExperience: text('required_experience'),
  requiredDocuments: text('required_documents'),
  submissionMethod: text('submission_method').notNull().default('Online Submission & Hard Copy at MADECC Douala Head Office'),
  openingDate: timestamp('opening_date').defaultNow().notNull(),
  closingDate: timestamp('closing_date').notNull(),
  status: text('status').default('OPEN').notNull(), // DRAFT, PENDING_REVIEW, APPROVED, OPEN, CLOSING_SOON, CLOSED, AWARDED, CANCELLED, ARCHIVED
  contactInstructions: text('contact_instructions').notNull().default('For tender clarifications, contact procurement@madeccgroup.com or call +237 670 00 00 00.'),
  attachments: json('attachments'), // [{ title, fileUrl, fileType, fileSize }]
  featured: boolean('featured').default(false).notNull(),
  displayOrder: integer('display_order').default(1).notNull(),
  seoTitle: text('seo_title'),
  seoDescription: text('seo_description'),
  createdBy: text('created_by'),
  publishedAt: timestamp('published_at').defaultNow(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const tenderSubmissions = pgTable('tender_submissions', {
  id: serial('id').primaryKey(),
  submissionNumber: text('submission_number').notNull().unique(), // EOI-2026-0001
  tenderId: integer('tender_id').references(() => tenders.id, { onDelete: 'cascade' }).notNull(),
  tenderReference: text('tender_reference').notNull(),
  companyName: text('company_name').notNull(),
  contactPerson: text('contact_person').notNull(),
  email: text('email').notNull(),
  phone: text('phone').notNull(),
  expressionOfInterest: text('expression_of_interest').notNull(),
  supportingDocuments: json('supporting_documents'), // [{ title, fileUrl, fileType }]
  status: text('status').default('SUBMITTED').notNull(), // SUBMITTED, UNDER_REVIEW, SHORTLISTED, ACCEPTED, REJECTED
  internalEvaluationNotes: text('internal_evaluation_notes'), // Private evaluation info
  evaluatedBy: text('evaluated_by'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// =========================================================================
// 61. GLOBAL CMS ACTIVITY LOGS & REVISIONS TABLE
// =========================================================================
export const cmsActivityLogs = pgTable('cms_activity_logs', {
  id: serial('id').primaryKey(),
  module: text('module').notNull(), // 'SUSTAINABILITY' | 'FAQ' | 'SUPPLIERS' | 'TENDERS'
  action: text('action').notNull(), // 'CREATE' | 'EDIT' | 'DUPLICATE' | 'SUBMIT' | 'APPROVE' | 'REJECT' | 'PUBLISH' | 'UNPUBLISH' | 'ARCHIVE' | 'RESTORE' | 'DELETE' | 'EXPORT' | 'REORDER'
  recordId: text('record_id').notNull(),
  recordTitle: text('record_title').notNull(),
  performedBy: text('performed_by').notNull(),
  details: text('details').notNull(),
  timestamp: timestamp('timestamp').defaultNow().notNull(),
});

export const cmsContentRevisions = pgTable('cms_content_revisions', {
  id: serial('id').primaryKey(),
  module: text('module').notNull(),
  recordId: integer('record_id').notNull(),
  versionNumber: integer('version_number').notNull().default(1),
  snapshot: json('snapshot').notNull(),
  createdBy: text('created_by').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// =========================================================================
// 62. CUSTOM BROADCAST OUTLETS & EXTERNAL WEBHOOKS
// =========================================================================
export const customBroadcastOutlets = pgTable('custom_broadcast_outlets', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  description: text('description'),
  endpointUrl: text('endpoint_url').notNull(),
  httpMethod: text('http_method').default('POST').notNull(), // POST, PUT
  authenticationType: text('authentication_type').default('NONE').notNull(), // NONE, BEARER_TOKEN, API_KEY, BASIC_AUTH, CUSTOM_HEADER, HMAC_SIGNATURE
  encryptedCredentials: text('encrypted_credentials'), // AES-256-GCM encrypted
  encryptedHeaders: text('encrypted_headers'), // AES-256-GCM encrypted JSON
  contentFormat: text('content_format').default('JSON').notNull(), // JSON, FORM_URLENCODED, CUSTOM_JSON_TEMPLATE
  customTemplate: text('custom_template'),
  timeoutMs: integer('timeout_ms').default(5000),
  retryPolicy: json('retry_policy'), // { maxRetries: 3, backoffMultiplier: 2 }
  status: text('status').default('CONFIGURED').notNull(), // CONFIGURED, ACTIVE, INACTIVE, ERROR
  enabled: boolean('enabled').default(true).notNull(),
  createdBy: text('created_by').default('MADECC Executive Admin'),
  lastTestedAt: timestamp('last_tested_at'),
  lastSuccessAt: timestamp('last_success_at'),
  lastError: text('last_error'),
  metadata: json('metadata'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// =========================================================================
// 63. CUSTOM BROADCAST DELIVERY HISTORY LOGS
// =========================================================================
export const customBroadcastDeliveryLogs = pgTable('custom_broadcast_delivery_logs', {
  id: serial('id').primaryKey(),
  broadcastId: text('broadcast_id').notNull(), // e.g. BROADCAST-2026-000012
  outletId: integer('outlet_id').references(() => customBroadcastOutlets.id, { onDelete: 'cascade' }),
  outletName: text('outlet_name').notNull(),
  status: text('status').notNull(), // SUCCESS, FAILED, RETRYING
  httpStatus: integer('http_status'),
  attempt: integer('attempt').default(1).notNull(),
  durationMs: integer('duration_ms'),
  payloadExcerpt: json('payload_excerpt'),
  errorDetails: text('error_details'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  completedAt: timestamp('completed_at'),
});

// =========================================================================
// 64. SOCIAL MEDIA MULTI-DESTINATION PUBLISHING JOBS
// =========================================================================
export const socialPublishingJobs = pgTable('social_media_publishing_jobs', {
  id: serial('id').primaryKey(),
  jobId: text('job_id').notNull().unique(), // e.g. JOB-2026-000123
  postId: integer('post_id'),
  campaignName: text('campaign_name'),
  platform: text('platform').notNull(), // facebook, instagram, youtube, tiktok, whatsapp, linkedin, twitter, custom
  destinationName: text('destination_name').notNull(),
  status: text('status').default('PENDING').notNull(), // PENDING, SUCCESS, FAILED, RETRYING
  attempt: integer('attempt').default(1).notNull(),
  externalPostId: text('external_post_id'),
  externalUrl: text('external_url'),
  errorCode: text('error_code'),
  errorMessage: text('error_message'),
  startedAt: timestamp('started_at').defaultNow().notNull(),
  completedAt: timestamp('completed_at'),
});

// Dedicated Non-Firebase Meta Reviewer Credentials Table (Server-Side Neon PostgreSQL)
export const reviewerCredentials = pgTable('reviewer_credentials', {
  id: serial('id').primaryKey(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  displayName: text('display_name').notNull().default('Meta App Review Tester'),
  role: text('role').notNull().default('social_media_reviewer'),
  isActive: boolean('is_active').notNull().default(true),
  lastLoginAt: timestamp('last_login_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// =========================================================================
// 65. GLOBAL SITE SETTINGS & BRANDING (CMS)
// =========================================================================
export const siteSettings = pgTable('site_settings', {
  id: serial('id').primaryKey(),
  siteName: text('site_name').notNull().default('MADECC GROUP'),
  tagline: text('tagline').default('Premier Engineering, Construction & Project Management in Cameroon'),
  developerName: text('developer_name').default('Kasah Rodrick Reboya'),
  phone: text('phone').default('+237 683 31 64 86'),
  phoneSecondary: text('phone_secondary').default('+237 671 063 511'),
  phoneTertiary: text('phone_tertiary').default('+237 640 194 505'),
  emergencyPhone: text('emergency_phone').default('+237 683 31 64 86'),
  email: text('email').default('kreboya603@gmail.com'),
  secondaryEmail: text('secondary_email').default('Infomadeccconstruction@gmail.com'),
  officeAddressYaounde: text('office_address_yaounde').default('Mbankolo, Yaoundé, Centre Region, Cameroon'),
  officeAddressDouala: text('office_address_douala').default('Akwa, Douala, Littoral Region, Cameroon'),
  businessHours: text('business_hours').default('Mon - Fri: 08:00 - 18:00 | Sat: 08:30 - 14:00 (GMT+1)'),
  whatsappNumber: text('whatsapp_number').default('+237 683 31 64 86'),
  whatsappSecondary: text('whatsapp_secondary').default('+237 671 063 511'),
  paymentMtnNumbers: text('payment_mtn_numbers').default('671063511, 683316486, 671289643'),
  paymentOrangeNumbers: text('payment_orange_numbers').default('689115595, 640194505'),
  paymentInstructions: text('payment_instructions').default('Send payment via MTN Mobile Money or Orange Money to any of our official merchant/business accounts. Retain the transaction ID for instant verification.'),
  facebookUrl: text('facebook_url').default('https://facebook.com/madeccgroup'),
  linkedinUrl: text('linkedin_url').default('https://linkedin.com/company/madecc-group'),
  instagramUrl: text('instagram_url').default('https://instagram.com/madeccgroup'),
  youtubeUrl: text('youtube_url').default('https://youtube.com/@madeccgroup'),
  twitterUrl: text('twitter_url').default('https://x.com/madeccgroup'),
  tiktokUrl: text('tiktok_url').default('https://tiktok.com/@madeccgroup'),
  pinterestUrl: text('pinterest_url').default('https://pinterest.com/madeccgroup'),
  shareHeadline: text('share_headline').default('MADECC GROUP — Premier Construction & Engineering'),
  shareDescription: text('share_description').default('Leading Cameroonian construction, civil engineering and project management firm.'),
  logoUrl: text('logo_url'),
  faviconUrl: text('favicon_url'),
  legalStatus: text('legal_status').default('Individual establishment registration pending'),
  rccmNumber: text('rccm_number').default(''),
  niuTaxId: text('niu_tax_id').default('P030217852934P'),
  themeSettings: json('theme_settings'), // { primaryColor, accentColor, fontHeading, fontBody, borderRadius, containerWidth }
  globalSeo: json('global_seo'), // { seoTitle, metaDescription, canonicalBase, ogImage, keywords }
  navigationLinks: json('navigation_links'), // Array of nav items
  footerContent: json('footer_content'), // { aboutText, copyrightText, accreditationBadges }
  emergencyBanner: json('emergency_banner'), // { enabled, message, linkText, linkUrl, badgeType }
  timezone: text('timezone').default('Africa/Douala'),
  developerPortalConfig: json('developer_portal_config'),
  discoveryConfig: json('discovery_config'),
  smtpConfig: json('smtp_config'),
  smtpPasswordEncrypted: text('smtp_password_encrypted'),
  analyticsConfig: json('analytics_config'),
  adsenseConfig: json('adsense_config'),
  updatedBy: text('updated_by').default('MADECC Executive Admin'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// =========================================================================
// 66. CMS PAGE CONTENTS & SECTION BUILDER
// =========================================================================
export const pageContents = pgTable('page_contents', {
  id: serial('id').primaryKey(),
  slug: text('slug').notNull().unique(), // 'home', 'about', 'services', 'projects', 'legal', 'developers', 'sitemap', 'contact', ...
  title: text('title').notNull(),
  pageGroup: text('page_group').default('public'),
  status: text('status').notNull().default('PUBLISHED'), // DRAFT, PENDING_REVIEW, APPROVED, SCHEDULED, PUBLISHED, UNPUBLISHED, ARCHIVED
  reviewStatus: text('review_status').default('NOT_REVIEWED'), // NOT_REVIEWED, REVIEW_REQUIRED, CHANGES_RECOMMENDED, APPROVED_BY_ADMIN
  heroConfig: json('hero_config'), // Full Hero section configuration
  sections: json('sections'), // Ordered page sections
  seo: json('seo'), // SEO title, description, canonical, OG, robots
  draftData: json('draft_data'), // Unpublished draft modifications
  publishedData: json('published_data'), // Active live payload
  version: integer('version').default(1).notNull(),
  lastSavedBy: text('last_saved_by').default('MADECC Executive Admin'),
  approvalNotes: text('approval_notes'),
  approvedBy: text('approved_by'),
  approvedAt: timestamp('approved_at'),
  scheduledPublishAt: timestamp('scheduled_publish_at'),
  expiresAt: timestamp('expires_at'),
  archivedAt: timestamp('archived_at'),
  lastPublishError: text('last_publish_error'),
  publishedAt: timestamp('published_at').defaultNow(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// =========================================================================
// 67. CENTRALIZED MADECC MEDIA LIBRARY
// =========================================================================
export const mediaLibrary = pgTable('media_library', {
  id: serial('id').primaryKey(),
  title: text('title').notNull(),
  filename: text('filename').notNull(),
  fileUrl: text('file_url').notNull(),
  fileType: text('file_type').notNull().default('image'), // image, video, document, audio, logo, icon
  mimeType: text('mime_type'),
  fileSize: bigint('file_size', { mode: 'number' }).default(0), // Bytes (supports >2 GB up to 10 GB+)
  dimensions: text('dimensions'), // e.g. 1920x1080
  altText: text('alt_text'),
  caption: text('caption'),
  description: text('description'),
  creditSource: text('credit_source'),
  folder: text('folder').default('Root'),
  subtitlesUrl: text('subtitles_url'),
  transcript: text('transcript'),
  thumbnailUrl: text('thumbnail_url'),
  durationSeconds: integer('duration_seconds'),
  isPublic: boolean('is_public').default(true),
  category: text('category').default('General').notNull(), // Hero Media, Projects, Services, Logos, Documents, Team, Blog, General
  tags: json('tags'), // Array of strings
  usedIn: json('used_in'), // Array of strings describing usage
  status: text('status').default('ACTIVE').notNull(), // ACTIVE, ARCHIVED
  storageProvider: text('storage_provider').default('cloudinary').notNull(),
  storageTier: text('storage_tier'), // cloudinary, supabase, madecc_library, external_url (additive nullable)
  verifiedBytes: bigint('verified_bytes', { mode: 'number' }), // Verified stored bytes after provider HEAD/stat
  fallbackFrom: text('fallback_from'), // Upstream provider that failed before fallback succeeded
  sizeVerifiedAt: timestamp('size_verified_at'),
  sha256Checksum: text('sha256_checksum'), // Verified SHA-256 digest of stored bytes
  accessLevel: text('access_level'), // public | private
  storageNode: text('storage_node'), // MADECC-owned node hostname/ID
  backupVerifiedAt: timestamp('backup_verified_at'),
  publicId: text('public_id'),
  uploadStatus: text('upload_status').default('COMPLETED').notNull(), // PENDING, VERIFIED, COMPLETED, FAILED
  uploadCompletedAt: timestamp('upload_completed_at'),
  ownerUserId: integer('owner_user_id'),
  fileFingerprint: text('file_fingerprint'),
  uploadedBy: text('uploaded_by').default('MADECC Media Admin'),
  archivedAt: timestamp('archived_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// =========================================================================
// 67B. UPLOAD SESSIONS (RESUMABLE TICKETS, EXPIRATION & VERIFICATION)
// =========================================================================
export const uploadSessions = pgTable('upload_sessions', {
  id: serial('id').primaryKey(),
  sessionToken: text('session_token').notNull().unique(),
  provider: text('provider').notNull(), // cloudinary, supabase
  folder: text('folder').default('madecc/cms_media'),
  filename: text('filename').notNull(),
  mimeType: text('mime_type'),
  fileType: text('file_type'),
  expectedSize: bigint('expected_size', { mode: 'number' }).default(0).notNull(),
  uploadedSize: bigint('uploaded_size', { mode: 'number' }).default(0),
  fileFingerprint: text('file_fingerprint'),
  bucketName: text('bucket_name'),
  objectPath: text('object_path'),
  publicId: text('public_id'),
  resourceType: text('resource_type'),
  fileUrl: text('file_url'),
  status: text('status').default('PENDING').notNull(), // PENDING, VERIFIED, COMPLETED, EXPIRED, FAILED
  ownerUserId: integer('owner_user_id'),
  ownerEmail: text('owner_email'),
  expiresAt: timestamp('expires_at').notNull(),
  completedAt: timestamp('completed_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// =========================================================================
// 67C. MEDIA STORAGE CONFIG (200 GB ALLOCATION & ALERT THRESHOLDS)
// =========================================================================
export const mediaStorageConfig = pgTable('media_storage_config', {
  id: integer('id').primaryKey().default(1),
  libraryName: text('library_name').notNull().default('MADECC Group Media Library'),
  previousQuotaBytes: bigint('previous_quota_bytes', { mode: 'number' }).notNull().default(10737418240),
  allocatedQuotaBytes: bigint('allocated_quota_bytes', { mode: 'number' }).notNull().default(214748364800),
  singleFileMaxBytes: bigint('single_file_max_bytes', { mode: 'number' }).notNull().default(10737418240),
  filesystemOverheadReserveBytes: bigint('filesystem_overhead_reserve_bytes', { mode: 'number' }).notNull().default(16106127360),
  alertThresholdMonitoring: integer('alert_threshold_monitoring').notNull().default(70),
  alertThresholdWarning: integer('alert_threshold_warning').notNull().default(80),
  alertThresholdHigh: integer('alert_threshold_high').notNull().default(90),
  alertThresholdCritical: integer('alert_threshold_critical').notNull().default(95),
  alertThresholdFull: integer('alert_threshold_full').notNull().default(100),
  lastAlertLevel: text('last_alert_level').default('NORMAL'),
  lastAlertPercent: doublePrecision('last_alert_percent').default(0),
  lastAlertNotifiedAt: timestamp('last_alert_notified_at'),
  preferredOrder: jsonb('preferred_order').notNull().default(['cloudinary', 'supabase', 'madecc_library']),
  persistentBackendMode: text('persistent_backend_mode').default('madecc_owned'),
  backupScheduleCron: text('backup_schedule_cron').notNull().default('0 2 * * *'),
  backupRetentionDays: integer('backup_retention_days').notNull().default(30),
  backupEnabled: boolean('backup_enabled').notNull().default(true),
  backupTargetLabel: text('backup_target_label').default('Separate MADECC Backup Volume'),
  updatedBy: text('updated_by').default('MADECC Storage Upgrade'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// =========================================================================
// 67D. MEDIA UPLOAD EVENTS (REAL FAILURES, FALLBACKS & QUOTA REJECTIONS)
// =========================================================================
export const mediaUploadEvents = pgTable('media_upload_events', {
  id: serial('id').primaryKey(),
  filename: text('filename').notNull(),
  mimeType: text('mime_type'),
  fileType: text('file_type').default('image'),
  category: text('category').default('General'),
  fileSize: bigint('file_size', { mode: 'number' }).notNull().default(0),
  attemptedProvider: text('attempted_provider').notNull(),
  resolvedProvider: text('resolved_provider'),
  status: text('status').notNull().default('FAILED'), // FAILED, FALLBACK_SUCCESS, REJECTED_QUOTA, REJECTED_VALIDATION
  errorCode: text('error_code'),
  errorMessage: text('error_message'),
  fallbackChain: jsonb('fallback_chain'),
  performedBy: text('performed_by'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// =========================================================================
// 67E. MEDIA STORAGE ALERTS (70 / 80 / 90 / 95 / 100% AUDIT LOG)
// =========================================================================
export const mediaStorageAlerts = pgTable('media_storage_alerts', {
  id: serial('id').primaryKey(),
  level: text('level').notNull(), // MONITORING, WARNING, HIGH_WARNING, CRITICAL, FULL
  thresholdPercent: integer('threshold_percent').notNull(),
  usagePercent: doublePrecision('usage_percent').notNull(),
  usedBytes: bigint('used_bytes', { mode: 'number' }).notNull().default(0),
  quotaBytes: bigint('quota_bytes', { mode: 'number' }).notNull().default(214748364800),
  message: text('message').notNull(),
  emailNotified: boolean('email_notified').notNull().default(false),
  acknowledged: boolean('acknowledged').notNull().default(false),
  acknowledgedBy: text('acknowledged_by'),
  acknowledgedAt: timestamp('acknowledged_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// =========================================================================
// 67F. MEDIA ACCESS & DELIVERY AUDIT LOGS
// =========================================================================
export const mediaAccessLogs = pgTable('media_access_logs', {
  id: serial('id').primaryKey(),
  mediaId: integer('media_id'),
  filename: text('filename'),
  action: text('action').notNull(), // DELIVER, DOWNLOAD, SIGNED_URL, ACCESS_DENIED, INTEGRITY_CHECK, UPLOAD, DELETE
  accessLevel: text('access_level').default('public'),
  actorEmail: text('actor_email'),
  ipHash: text('ip_hash'),
  statusCode: integer('status_code').notNull().default(200),
  bytesServed: bigint('bytes_served', { mode: 'number' }).notNull().default(0),
  storageProvider: text('storage_provider'),
  userAgent: text('user_agent'),
  reason: text('reason'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// =========================================================================
// 67G. MEDIA BACKUP SNAPSHOTS & RECOVERY TESTS (SEPARATE FROM 200 GB QUOTA)
// =========================================================================
export const mediaBackupRuns = pgTable('media_backup_runs', {
  id: serial('id').primaryKey(),
  snapshotId: text('snapshot_id').notNull().unique(),
  backendMode: text('backend_mode').notNull(),
  backupLocation: text('backup_location').notNull(),
  status: text('status').notNull().default('COMPLETED'),
  filesBackedUp: integer('files_backed_up').notNull().default(0),
  backupBytes: bigint('backup_bytes', { mode: 'number' }).notNull().default(0),
  manifestSha256: text('manifest_sha256'),
  verifiedOk: boolean('verified_ok').notNull().default(false),
  restoreTestedAt: timestamp('restore_tested_at'),
  restoreTestStatus: text('restore_test_status'),
  restoreTestDetails: text('restore_test_details'),
  triggeredBy: text('triggered_by').default('Admin'),
  notes: text('notes'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// =========================================================================
// 68. CMS PAGE CONTENT REVISIONS & AUDIT TRAIL
// =========================================================================
export const pageContentRevisions = pgTable('page_content_revisions', {
  id: serial('id').primaryKey(),
  pageSlug: text('page_slug').notNull(),
  version: integer('version').notNull(),
  title: text('title'),
  snapshotData: json('snapshot_data').notNull(),
  changeSummary: text('change_summary'),
  author: text('author').default('MADECC CMS Admin'),
  status: text('status').default('PUBLISHED'),
  actionType: text('action_type').default('PUBLISH'),
  publishedAt: timestamp('published_at'),
  isPublished: boolean('is_published').default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// =========================================================================
// 70. SAAS TENANTS (COMPANIES & ORGANIZATIONS)
// =========================================================================
export const tenants = pgTable('tenants', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(), // e.g. 'MADECC GROUP'
  slug: text('slug').notNull().unique(), // e.g. 'madecc-group'
  legalName: text('legal_name'),
  logoUrl: text('logo_url'),
  faviconUrl: text('favicon_url'),
  brandCoverUrl: text('brand_cover_url'),
  primaryDomain: text('primary_domain'), // e.g. 'madeccgroup.online'
  customDomain: text('custom_domain'),
  status: text('status').notNull().default('ACTIVE'), // 'ACTIVE', 'SUSPENDED', 'PENDING_APPROVAL', 'CANCELLED'
  publishStatus: text('publish_status').notNull().default('PUBLISHED'), // 'PUBLISHED', 'UNPUBLISHED', 'DRAFT'
  publishedVersion: integer('published_version').default(1).notNull(),
  publishedAt: timestamp('published_at'),
  lastRepublishedAt: timestamp('last_republished_at'),
  planCode: text('plan_code').notNull().default('ENTERPRISE'), // 'STARTER', 'PROFESSIONAL', 'ENTERPRISE'
  currency: text('currency').notNull().default('XAF'), // 'XAF', 'USD', 'EUR', 'NGN', 'GHS', 'GBP'
  timezone: text('timezone').default('Africa/Douala'),
  phone: text('phone'),
  email: text('email'),
  address: text('address'),
  country: text('country').default('Cameroon'),
  settings: json('settings'), // { themeColor, primaryColor, accentColor, font, customCss, socialLinks, companyDetails, seoDefaults }
  aiCreditsBalance: integer('ai_credits_balance').default(10000).notNull(),
  storageUsageBytes: integer('storage_usage_bytes').default(0).notNull(),
  isFlagship: boolean('is_flagship').default(false).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// =========================================================================
// 71. TENANT MEMBERSHIPS & RBAC
// =========================================================================
export const tenantMemberships = pgTable('tenant_memberships', {
  id: serial('id').primaryKey(),
  tenantId: integer('tenant_id').notNull(),
  userId: text('user_id').notNull(), // Links to users.id
  email: text('email').notNull(),
  fullName: text('full_name'),
  role: text('role').notNull().default('MEMBER'), // 'OWNER', 'ADMIN', 'PROJECT_MANAGER', 'ESTIMATOR', 'ENGINEER', 'STAFF', 'VIEWER', 'SUPER_ADMIN'
  permissions: json('permissions'), // Custom permission overrides array
  status: text('status').notNull().default('ACTIVE'), // 'ACTIVE', 'INVITED', 'SUSPENDED'
  invitedBy: text('invited_by'),
  invitedAt: timestamp('invited_at'),
  lastActiveAt: timestamp('last_active_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// =========================================================================
// 72. SAAS SUBSCRIPTION PLANS
// =========================================================================
export const plans = pgTable('plans', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(), // 'STARTER', 'PROFESSIONAL', 'ENTERPRISE'
  name: text('name').notNull(),
  description: text('description'),
  monthlyPrice: integer('monthly_price').notNull(), // In FCFA
  annualPrice: integer('annual_price').notNull(), // In FCFA
  currency: text('currency').notNull().default('XAF'),
  maxUsers: integer('max_users').notNull().default(3), // -1 for unlimited
  maxProjects: integer('max_projects').notNull().default(5), // -1 for unlimited
  maxStorageGb: integer('max_storage_gb').notNull().default(5),
  aiCreditsMonthly: integer('ai_credits_monthly').notNull().default(100),
  features: json('features'), // Array of feature flags & entitlements
  isPopular: boolean('is_popular').default(false),
  status: text('status').notNull().default('ACTIVE'), // 'ACTIVE', 'ARCHIVED', 'UNPUBLISHED'
  publishStatus: text('publish_status').notNull().default('PUBLISHED'), // 'PUBLISHED', 'UNPUBLISHED', 'DRAFT'
  version: integer('version').default(1).notNull(),
  publishedAt: timestamp('published_at'),
  displayOrder: integer('display_order').default(1).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// =========================================================================
// 73. TENANT SUBSCRIPTIONS & DIRECT PAYMENT CONFIRMATION FLOW
// =========================================================================
export const subscriptions = pgTable('subscriptions', {
  id: serial('id').primaryKey(),
  tenantId: integer('tenant_id').notNull(),
  planCode: text('plan_code').notNull(), // 'STARTER', 'PROFESSIONAL', 'ENTERPRISE'
  billingCycle: text('billing_cycle').notNull().default('MONTHLY'), // 'MONTHLY', 'ANNUAL'
  amount: integer('amount').notNull(), // in FCFA
  currency: text('currency').notNull().default('XAF'),
  status: text('status').notNull().default('PENDING_CONFIRMATION'), // 'ACTIVE', 'PENDING_CONFIRMATION', 'PAST_DUE', 'CANCELLED', 'EXPIRED'
  paymentMethod: text('payment_method'), // 'MTN_MOMO', 'ORANGE_MONEY', 'VISA_CARD', 'BANK_WIRE', 'CASH'
  paymentReference: text('payment_reference'), // Transaction TXID / Ref code provided by tenant
  senderPhone: text('sender_phone'), // Phone number or account used to send funds
  proofUrl: text('proof_url'), // Uploaded receipt/proof file URL (Cloudinary/Supabase)
  notes: text('notes'),
  startDate: timestamp('start_date').defaultNow().notNull(),
  renewalDate: timestamp('renewal_date').notNull(),
  confirmedAt: timestamp('confirmed_at'),
  confirmedBy: text('confirmed_by'), // Super Admin email/name who verified the payment
  thankYouShown: boolean('thank_you_shown').default(false).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const saasWorkspaceVersions = pgTable('saas_workspace_versions', {
  id: serial('id').primaryKey(),
  tenantId: integer('tenant_id').notNull(),
  versionNumber: integer('version_number').notNull(),
  versionLabel: text('version_label').notNull(),
  changelog: text('changelog'),
  snapshot: json('snapshot').notNull(),
  publishStatus: text('publish_status').notNull().default('DRAFT'),
  createdBy: text('created_by'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const saasPlanVersions = pgTable('saas_plan_versions', {
  id: serial('id').primaryKey(),
  planId: integer('plan_id').notNull(),
  planCode: text('plan_code').notNull(),
  versionNumber: integer('version_number').notNull(),
  changelog: text('changelog'),
  snapshot: json('snapshot').notNull(),
  createdBy: text('created_by'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// =========================================================================
// 74. CUSTOM DOMAINS REGISTRY & VERIFICATION
// =========================================================================
export const tenantDomains = pgTable('tenant_domains', {
  id: serial('id').primaryKey(),
  tenantId: integer('tenant_id').notNull(),
  domain: text('domain').notNull().unique(), // e.g. 'madeccgroup.online' or 'alpha-civil.com'
  domainType: text('domain_type').notNull().default('CUSTOM'), // 'PRIMARY', 'SUBDOMAIN', 'CUSTOM'
  status: text('status').notNull().default('ACTIVE'), // 'PENDING_DNS', 'ACTIVE', 'SUSPENDED'
  sslStatus: text('ssl_status').default('PROVISIONED'), // 'PENDING', 'PROVISIONED', 'FAILED'
  verificationToken: text('verification_token'),
  verifiedAt: timestamp('verified_at').defaultNow(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// =========================================================================
// 75. AI & PLATFORM USAGE METERING
// =========================================================================
export const usageEvents = pgTable('usage_events', {
  id: serial('id').primaryKey(),
  tenantId: integer('tenant_id').notNull(),
  userId: text('user_id'),
  eventType: text('event_type').notNull(), // 'AI_DRAWING_ANALYSIS', 'AI_QUANTITY_TAKEOFF', 'BOQ_GENERATION', 'DOCUMENT_EXPORT', 'FILE_STORAGE', 'API_REQUEST'
  quantity: integer('quantity').default(1).notNull(),
  unit: text('unit').default('credit').notNull(), // 'credit', 'request', 'bytes', 'page'
  estimatedCost: integer('estimated_cost').default(0), // in micro-FCFA or credits
  metadata: json('metadata'), // Project ID, drawing details, model used
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// =========================================================================
// 76. PLATFORM-LEVEL SUPER ADMIN AUDIT LOGS
// =========================================================================
export const platformAuditLogs = pgTable('platform_audit_logs', {
  id: serial('id').primaryKey(),
  tenantId: integer('tenant_id'), // Optional if platform-level
  userId: text('user_id'),
  userEmail: text('user_email'),
  action: text('action').notNull(), // 'TENANT_CREATED', 'PAYMENT_CONFIRMED', 'TENANT_SUSPENDED', 'PLAN_MODIFIED', 'ROLE_CHANGED'
  resourceType: text('resource_type').notNull(),
  resourceId: text('resource_id'),
  ipAddress: text('ip_address'),
  metadata: json('metadata'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// =========================================================================
// 77. FEATURE FLAGS & DYNAMIC MODULE TOGGLES
// =========================================================================
export const featureFlags = pgTable('feature_flags', {
  id: serial('id').primaryKey(),
  tenantId: integer('tenant_id'), // Nullable for global flags
  key: text('key').notNull(), // e.g. 'AI_QUANTITY_TAKEOFF', 'ADVANCED_BOQ', 'CUSTOM_DOMAIN'
  enabled: boolean('enabled').default(true).notNull(),
  description: text('description'),
  rules: json('rules'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// =========================================================================
// 79. API PRODUCTS CATALOG (PAID API PLATFORM)
// =========================================================================
export const apiProducts = pgTable('api_products', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(), // e.g. 'MADECC Smart BOQ & Quantity Take-Off API'
  slug: text('slug').notNull().unique(), // 'boq-api'
  description: text('description').notNull(),
  category: text('category').notNull().default('Engineering & BOQ'), // 'Engineering & BOQ', 'Cost Intelligence', 'Structural Calculations', 'Eurocode Tools'
  version: text('version').notNull().default('v1'),
  endpoints: json('endpoints'), // Array of { method, path, description, requestBody, responseBody, scopes }
  documentation: text('documentation'), // Markdown documentation
  priceMonthly: integer('price_monthly').default(0).notNull(), // in FCFA (XAF)
  currency: text('currency').default('XAF').notNull(),
  billingModel: text('billing_model').default('MONTHLY').notNull(), // 'MONTHLY', 'PER_REQUEST', 'ANNUAL', 'UNLIMITED'
  rateLimitDefault: integer('rate_limit_default').default(60).notNull(), // requests per minute
  enabled: boolean('enabled').default(true).notNull(),
  requiresApproval: boolean('requires_approval').default(true).notNull(),
  availablePlans: json('available_plans'), // List of plan codes
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// =========================================================================
// 80. API SUBSCRIPTION PLANS & TIERS
// =========================================================================
export const apiPlans = pgTable('api_plans', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(), // 'DEVELOPER_FREE', 'PROFESSIONAL', 'BUSINESS', 'ENTERPRISE_UNLIMITED'
  name: text('name').notNull(), // 'Enterprise Unlimited'
  description: text('description'),
  price: integer('price').notNull().default(0), // in FCFA (XAF)
  currency: text('currency').notNull().default('XAF'),
  billingCycle: text('billing_cycle').notNull().default('MONTHLY'), // 'MONTHLY', 'ANNUAL', 'PAY_AS_YOU_GO'
  rateLimitPerMinute: integer('rate_limit_per_minute').notNull().default(120),
  monthlyQuota: integer('monthly_quota').notNull().default(50000), // -1 for unlimited (fair use)
  maxApiKeys: integer('max_api_keys').notNull().default(5),
  permissions: json('permissions'), // Array of scopes: ['boq:calculate', 'budget:calculate', 'concrete:calculate', 'reinforcement:calculate', 'costs:read', 'eurocode:calculate']
  features: json('features'), // Array of descriptive feature bullet points
  isPopular: boolean('is_popular').default(false).notNull(),
  requiresApproval: boolean('requires_approval').default(true).notNull(),
  active: boolean('active').default(true).notNull(),
  displayOrder: integer('display_order').default(1).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// =========================================================================
// 81. API CUSTOMERS / DEVELOPER PROFILES
// =========================================================================
export const apiCustomers = pgTable('api_customers', {
  id: serial('id').primaryKey(),
  userId: text('user_id').notNull(), // Firebase UID or developer account ID
  developerName: text('developer_name').notNull(),
  companyName: text('company_name').notNull(),
  contactEmail: text('contact_email').notNull().unique(),
  contactPhone: text('contact_phone'),
  websiteUrl: text('website_url'),
  useCaseDescription: text('use_case_description'),
  billingAddress: text('billing_address'),
  country: text('country').default('Cameroon'),
  status: text('status').default('ACTIVE').notNull(), // 'ACTIVE', 'SUSPENDED', 'PENDING_VERIFICATION'
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// =========================================================================
// 82. API ACCESS REQUESTS & APPLICATION ONBOARDING
// =========================================================================
export const apiAccessRequests = pgTable('api_access_requests', {
  id: serial('id').primaryKey(),
  requestId: text('requestId').notNull().unique(), // e.g. REQ-2026-0001
  customerId: integer('customer_id').references(() => apiCustomers.id, { onDelete: 'cascade' }),
  customerEmail: text('customer_email').notNull(),
  customerName: text('customer_name').notNull(),
  companyName: text('company_name').notNull(),
  planCode: text('plan_code').notNull(),
  productSlug: text('product_slug'), // Specific product or 'all-products'
  amount: integer('amount').notNull().default(0), // Price in FCFA
  currency: text('currency').notNull().default('XAF'),
  paymentMethod: text('payment_method').notNull(), // 'MTN_MOMO', 'ORANGE_MONEY', 'VISA_MASTERCARD', 'BANK_TRANSFER'
  transactionReference: text('transaction_reference'), // MoMo/Orange TxID or Gateway Ref
  payerPhone: text('payer_phone'),
  payerName: text('payer_name'),
  paymentReceiptUrl: text('payment_receipt_url'), // Uploaded proof of payment
  status: text('status').default('PENDING').notNull(), // 'PENDING', 'UNDER_REVIEW', 'APPROVED', 'REJECTED', 'CANCELLED'
  adminNotes: text('admin_notes'),
  reviewedBy: text('reviewed_by'),
  reviewedAt: timestamp('reviewed_at'),
  requestedAt: timestamp('requested_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// =========================================================================
// 83. API PAYMENT TRANSACTIONS LEDGER
// =========================================================================
export const apiPaymentTransactions = pgTable('api_payment_transactions', {
  id: serial('id').primaryKey(),
  transactionId: text('transaction_id').notNull().unique(), // e.g. TXN-2026-XXXX
  accessRequestId: integer('access_request_id').references(() => apiAccessRequests.id, { onDelete: 'set null' }),
  customerEmail: text('customer_email').notNull(),
  amount: integer('amount').notNull(),
  currency: text('currency').default('XAF').notNull(),
  paymentMethod: text('payment_method').notNull(), // 'MTN_MOMO', 'ORANGE_MONEY', 'VISA_CARD', 'BANK_WIRE'
  transactionRef: text('transaction_ref').notNull(),
  payerPhone: text('payer_phone'),
  payerName: text('payer_name'),
  receiptUrl: text('receipt_url'),
  status: text('status').default('PENDING').notNull(), // 'PENDING', 'UNDER_REVIEW', 'APPROVED', 'REJECTED', 'REFUNDED'
  verifiedBy: text('verified_by'),
  verifiedAt: timestamp('verified_at'),
  gatewayPayload: json('gateway_payload'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// =========================================================================
// 84. ACTIVE API ENTITLEMENTS (PERMISSIONS & SUBSCRIPTIONS)
// =========================================================================
export const apiEntitlements = pgTable('api_entitlements', {
  id: serial('id').primaryKey(),
  customerId: integer('customer_id').references(() => apiCustomers.id, { onDelete: 'cascade' }),
  tenantId: integer('tenant_id'),
  customerEmail: text('customer_email').notNull(),
  planCode: text('plan_code').notNull(),
  permissions: json('permissions').notNull(), // Array of granted permission scopes
  rateLimitPerMinute: integer('rate_limit_per_minute').default(120).notNull(),
  monthlyQuota: integer('monthly_quota').default(50000).notNull(),
  quotaUsedThisMonth: integer('quota_used_this_month').default(0).notNull(),
  isUnlimited: boolean('is_unlimited').default(false).notNull(),
  status: text('status').default('ACTIVE').notNull(), // 'ACTIVE', 'SUSPENDED', 'EXPIRED'
  startDate: timestamp('start_date').defaultNow().notNull(),
  expiresAt: timestamp('expires_at'),
  approvedBy: text('approved_by').default('MADECC API Administrator'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// =========================================================================
// 85. CRYPTOGRAPHICALLY SECURE API CREDENTIALS (API KEYS & HASHES)
// =========================================================================
export const apiKeys = pgTable('api_keys', {
  id: serial('id').primaryKey(),
  customerId: integer('customer_id').references(() => apiCustomers.id, { onDelete: 'cascade' }),
  tenantId: integer('tenant_id'),
  customerEmail: text('customer_email').notNull(),
  name: text('name').notNull(), // e.g. 'Production Core Server Key'
  keyId: text('key_id').notNull().unique(), // e.g. 'mk_live_9f83a8b2c1d4...'
  secretHash: text('secret_hash').notNull(), // SHA-256 hash of secret
  secretPrefix: text('secret_prefix').notNull(), // e.g. 'sec_live_9f83...' (first 12 chars for verification display)
  environment: text('environment').default('production').notNull(), // 'production', 'sandbox'
  permissions: json('permissions').notNull(), // Array of allowed scopes
  rateLimitPerMinute: integer('rate_limit_per_minute').default(120).notNull(),
  monthlyQuota: integer('monthly_quota').default(50000).notNull(),
  status: text('status').default('ACTIVE').notNull(), // 'ACTIVE', 'REVOKED', 'SUSPENDED', 'EXPIRED'
  lastUsedAt: timestamp('last_used_at'),
  lastUsedIp: text('last_used_ip'),
  expiresAt: timestamp('expires_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// =========================================================================
// 86. API REQUESTS & TELEMETRY LOGS (REAL-TIME USAGE & LATENCY)
// =========================================================================
export const apiRequestsLog = pgTable('api_requests_log', {
  id: serial('id').primaryKey(),
  keyId: text('key_id'),
  tenantId: integer('tenant_id'),
  customerEmail: text('customer_email'),
  endpoint: text('endpoint').notNull(), // e.g. '/api/v1/boq/calculate'
  method: text('method').notNull(), // 'GET', 'POST'
  statusCode: integer('status_code').notNull(), // 200, 400, 401, 429, 500
  latencyMs: integer('latency_ms').default(0).notNull(),
  ipHash: text('ip_hash'),
  userAgent: text('user_agent'),
  requestSize: integer('request_size').default(0).notNull(),
  responseSize: integer('response_size').default(0).notNull(),
  errorMessage: text('error_message'),
  timestamp: timestamp('timestamp').defaultNow().notNull(),
});

// =========================================================================
// 87. API PLATFORM AUDIT LOGS
// =========================================================================
export const apiPlatformAuditLogs = pgTable('api_platform_audit_logs', {
  id: serial('id').primaryKey(),
  adminEmail: text('admin_email').notNull(),
  action: text('action').notNull(), // 'APPROVE_ACCESS', 'REJECT_PAYMENT', 'REVOKE_KEY', 'GENERATE_KEY', 'MODIFY_PLAN'
  targetType: text('target_type').notNull(), // 'REQUEST', 'KEY', 'PLAN', 'CUSTOMER', 'TRANSACTION'
  targetId: text('target_id'),
  details: text('details').notNull(),
  metadata: json('metadata'),
  ipAddress: text('ip_address'),
  timestamp: timestamp('timestamp').defaultNow().notNull(),
});

// =========================================================================
// 88. AUTHENTICATED SESSIONS (Neon Database Live Session Authority)
// =========================================================================
export const authSessions = pgTable('auth_sessions', {
  id: serial('id').primaryKey(),
  sessionToken: text('session_token').notNull().unique(),
  userId: text('user_id').notNull(),
  email: text('email').notNull(),
  role: text('role').notNull().default('admin'),
  isActive: boolean('is_active').notNull().default(true),
  expiresAt: timestamp('expires_at').notNull(),
  revokedAt: timestamp('revoked_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// =========================================================================
// 88b. ADMIN-ASSIGNED AUTHORIZED STAFF LOGIN EMAILS (Managed strictly by kreboya603@gmail.com)
// =========================================================================
export const authorizedLoginEmails = pgTable('authorized_login_emails', {
  id: serial('id').primaryKey(),
  email: text('email').notNull().unique(),
  fullName: text('full_name').notNull(),
  department: text('department').notNull().default(''),
  jobTitle: text('job_title').notNull().default(''),
  role: text('role').notNull().default('staff'), // 'staff' | 'social_media_reviewer'
  adminRole: text('admin_role').notNull().default('CONTENT_ADMIN'), // 'CONTENT_ADMIN' | 'BUSINESS_ADMIN' | 'LEGAL_REVIEWER' | 'STANDARD'
  notes: text('notes').notNull().default(''),
  isActive: boolean('is_active').notNull().default(true),
  expiresAt: timestamp('expires_at'),
  assignedBy: text('assigned_by').notNull().default('kreboya603@gmail.com'),
  lastLoginAt: timestamp('last_login_at'),
  revokedAt: timestamp('revoked_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// =========================================================================
// 89. KRR GROUP SALES & TEXTBOOK PRODUCTS CATALOG
// =========================================================================
export const salesProducts = pgTable('sales_products', {
  id: serial('id').primaryKey(),
  sku: text('sku').notNull().unique(), // e.g. 'KRR-TXT-2026-001'
  title: text('title').notNull(),
  slug: text('slug').notNull().unique(),
  description: text('description').notNull(),
  shortDescription: text('short_description'),
  category: text('category').notNull().default('Civil Engineering Textbooks'), // 'Civil Engineering Textbooks', 'Technical School & TVET', 'Quantity Surveying & BOQ', 'Building Construction', 'Eurocode & Standards', 'Educational Guides'
  yearLevel: text('year_level').default('General'), // 'Form 4 - 5', 'Lower & Upper Sixth', 'University & Polytechnic', 'Professional Practice', 'General'
  subject: text('subject').default('Civil Engineering'), // 'Civil Engineering', 'Building Construction', 'Quantity Surveying', 'Technical Drawing', 'Structural Design'
  format: text('format').notNull().default('DIGITAL'), // 'DIGITAL', 'PHYSICAL', 'BUNDLE'
  price: integer('price').notNull().default(0), // Price in XAF
  compareAtPrice: integer('compare_at_price'), // Original price in XAF
  coverImage: text('cover_image').notNull(),
  previewPdfUrl: text('preview_pdf_url'), // Free sample / TOC preview
  digitalFileUrl: text('digital_file_url'), // Secured private PDF/EPUB file
  digitalFileName: text('digital_file_name'),
  digitalFileSizeMb: numeric('digital_file_size_mb'),
  stockQuantity: integer('stock_quantity').default(100),
  trackInventory: boolean('track_inventory').default(false).notNull(),
  isbn: text('isbn'),
  author: text('author').default('KRR Engineering Editorial Board'),
  publisher: text('publisher').default('KRR Group & MADECC Publishing, Yaoundé'),
  publicationYear: integer('publication_year').default(2026),
  pagesCount: integer('pages_count').default(350),
  language: text('language').default('English & French'),
  status: text('status').notNull().default('PUBLISHED'), // 'DRAFT', 'PUBLISHED', 'ARCHIVED'
  featured: boolean('featured').default(false).notNull(),
  tags: json('tags'), // Array of keywords
  displayOrder: integer('display_order').default(1).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// =========================================================================
// 90. KRR GROUP SALES ORDERS
// =========================================================================
export const salesOrders = pgTable('sales_orders', {
  id: serial('id').primaryKey(),
  orderReference: text('order_reference').notNull().unique(), // e.g. 'KRR-ORD-2026-0042'
  accessToken: text('access_token').notNull().unique(), // Cryptographic token for secure tracking & downloads
  customerName: text('customer_name').notNull(),
  customerEmail: text('customer_email').notNull(),
  customerPhone: text('customer_phone').notNull(),
  customerWhatsapp: text('customer_whatsapp'),
  shippingCity: text('shipping_city').notNull().default('Yaoundé'),
  shippingAddress: text('shipping_address'),
  deliveryMethod: text('delivery_method').default('DIGITAL_DOWNLOAD').notNull(), // 'DIGITAL_DOWNLOAD', 'HOME_DELIVERY', 'AGENCY_PICKUP_YAOUNDE', 'AGENCY_PICKUP_DOUALA'
  subtotal: integer('subtotal').notNull().default(0), // In XAF
  deliveryFee: integer('delivery_fee').default(0).notNull(),
  taxAmount: integer('tax_amount').default(0).notNull(),
  grandTotal: integer('grand_total').notNull().default(0), // In XAF
  currency: text('currency').default('XAF').notNull(),
  orderStatus: text('order_status').default('PENDING').notNull(), // 'PENDING', 'PROCESSING', 'DISPATCHED', 'COMPLETED', 'CANCELLED'
  paymentStatus: text('payment_status').default('UNPAID').notNull(), // 'UNPAID', 'AWAITING_VERIFICATION', 'VERIFIED_PAID', 'PAYMENT_REJECTED', 'REFUNDED'
  paymentMethod: text('payment_method').default('MTN_MOMO').notNull(), // 'MTN_MOMO', 'ORANGE_MONEY', 'BANK_TRANSFER', 'CASH_ON_DELIVERY'
  internalNotes: text('internal_notes'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// =========================================================================
// 91. KRR GROUP SALES ORDER LINE ITEMS
// =========================================================================
export const salesOrderItems = pgTable('sales_order_items', {
  id: serial('id').primaryKey(),
  orderId: integer('order_id').references(() => salesOrders.id, { onDelete: 'cascade' }).notNull(),
  productId: integer('product_id').references(() => salesProducts.id, { onDelete: 'set null' }),
  productTitle: text('product_title').notNull(),
  productSku: text('product_sku'),
  productFormat: text('product_format').notNull().default('DIGITAL'),
  unitPrice: integer('unit_price').notNull(), // In XAF
  quantity: integer('quantity').notNull().default(1),
  totalPrice: integer('total_price').notNull(), // In XAF
  digitalFileUrl: text('digital_file_url'),
  downloadCount: integer('download_count').default(0).notNull(),
  lastDownloadedAt: timestamp('last_downloaded_at'),
});

// =========================================================================
// 92. KRR GROUP SALES PAYMENT SUBMISSIONS & PROOF OF PAYMENT
// =========================================================================
export const salesPayments = pgTable('sales_payments', {
  id: serial('id').primaryKey(),
  orderId: integer('order_id').references(() => salesOrders.id, { onDelete: 'cascade' }).notNull(),
  orderReference: text('order_reference').notNull(),
  amount: integer('amount').notNull(), // In XAF
  currency: text('currency').default('XAF').notNull(),
  paymentMethod: text('payment_method').notNull(), // 'MTN_MOMO', 'ORANGE_MONEY', 'BANK_TRANSFER'
  transactionReference: text('transaction_reference').notNull(), // TXID or bank ref
  payerPhone: text('payer_phone'),
  payerName: text('payer_name'),
  proofImageUrl: text('proof_image_url'), // Screenshot or PDF receipt
  status: text('status').default('AWAITING_VERIFICATION').notNull(), // 'AWAITING_VERIFICATION', 'APPROVED', 'REJECTED'
  rejectionReason: text('rejection_reason'),
  verifiedBy: text('verified_by'), // Staff or admin email
  verifiedAt: timestamp('verified_at'),
  customerNotified: boolean('customer_notified').default(false).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// =========================================================================
// 93. KRR GROUP DIGITAL PRODUCT DOWNLOAD LOGS
// =========================================================================
export const salesDownloadLogs = pgTable('sales_download_logs', {
  id: serial('id').primaryKey(),
  orderId: integer('order_id').notNull(),
  orderReference: text('order_reference').notNull(),
  productId: integer('product_id').notNull(),
  customerEmail: text('customer_email').notNull(),
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
  timestamp: timestamp('timestamp').defaultNow().notNull(),
});

// Relations
export const salesOrdersRelations = relations(salesOrders, ({ many }) => ({
  items: many(salesOrderItems),
  payments: many(salesPayments),
}));

export const salesOrderItemsRelations = relations(salesOrderItems, ({ one }) => ({
  order: one(salesOrders, {
    fields: [salesOrderItems.orderId],
    references: [salesOrders.id],
  }),
  product: one(salesProducts, {
    fields: [salesOrderItems.productId],
    references: [salesProducts.id],
  }),
}));

export const salesPaymentsRelations = relations(salesPayments, ({ one }) => ({
  order: one(salesOrders, {
    fields: [salesPayments.orderId],
    references: [salesOrders.id],
  }),
}));

export const saasPlatformSettings = pgTable('saas_platform_settings', {
  id: serial('id').primaryKey(),
  key: text('key').notNull().unique(),
  value: json('value'),
  category: text('category').notNull().default('saas'),
  description: text('description'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
  updatedBy: text('updated_by'),
});

// =========================================================================
// 72. PROFESSIONAL DOCUMENT STUDIO TABLES
// =========================================================================

export const proDocumentTemplates = pgTable('pro_document_templates', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  category: text('category').notNull(),
  description: text('description'),
  contentJson: json('content_json').notNull(),
  contentHtml: text('content_html').notNull(),
  defaultOrientation: text('default_orientation').notNull().default('portrait'),
  defaultVisibility: text('default_visibility').notNull().default('PRIVATE'),
  defaultHeaderText: text('default_header_text'),
  defaultFooterText: text('default_footer_text'),
  isConfidential: boolean('is_confidential').notNull().default(true),
  isSystem: boolean('is_system').notNull().default(false),
  version: integer('version').notNull().default(1),
  createdBy: text('created_by'),
  updatedBy: text('updated_by'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const proDocuments = pgTable('pro_documents', {
  id: serial('id').primaryKey(),
  title: text('title').notNull(),
  documentNumber: text('document_number').notNull().unique(),
  category: text('category').notNull(),
  description: text('description'),
  contentJson: json('content_json').notNull(),
  contentHtml: text('content_html').notNull(),
  templateId: integer('template_id'),
  status: text('status').notNull().default('DRAFT'),
  visibility: text('visibility').notNull().default('PRIVATE'),
  isConfidential: boolean('is_confidential').notNull().default(true),
  pageSize: text('page_size').notNull().default('A4'),
  orientation: text('orientation').notNull().default('portrait'),
  marginMm: integer('margin_mm').notNull().default(20),
  headerText: text('header_text'),
  footerText: text('footer_text'),
  showPageNumbers: boolean('show_page_numbers').notNull().default(true),
  showConfidentialityFooter: boolean('show_confidentiality_footer').notNull().default(true),
  signatureBlock: json('signature_block'),
  metadata: json('metadata'),
  storedPdfUrl: text('stored_pdf_url'),
  storedDocxUrl: text('stored_docx_url'),
  version: integer('version').notNull().default(1),
  createdBy: text('created_by'),
  updatedBy: text('updated_by'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
  publishedAt: timestamp('published_at'),
  archivedAt: timestamp('archived_at'),
});

export const proDocumentVersions = pgTable('pro_document_versions', {
  id: serial('id').primaryKey(),
  documentId: integer('document_id').notNull(),
  versionNumber: integer('version_number').notNull(),
  title: text('title').notNull(),
  category: text('category').notNull(),
  status: text('status').notNull(),
  contentJson: json('content_json').notNull(),
  contentHtml: text('content_html').notNull(),
  headerText: text('header_text'),
  footerText: text('footer_text'),
  signatureBlock: json('signature_block'),
  metadata: json('metadata'),
  changeSummary: text('change_summary'),
  createdBy: text('created_by'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const proDocumentShares = pgTable('pro_document_shares', {
  id: serial('id').primaryKey(),
  documentId: integer('document_id').notNull(),
  shareTokenHash: text('share_token_hash').notNull().unique(),
  tokenPrefix: text('token_prefix').notNull(),
  accessType: text('access_type').notNull().default('VIEW_ONLY'),
  recipientEmail: text('recipient_email'),
  recipientName: text('recipient_name'),
  expiresAt: timestamp('expires_at'),
  revokedAt: timestamp('revoked_at'),
  revokedBy: text('revoked_by'),
  accessCount: integer('access_count').notNull().default(0),
  lastAccessedAt: timestamp('last_accessed_at'),
  createdBy: text('created_by'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const proDocumentExports = pgTable('pro_document_exports', {
  id: serial('id').primaryKey(),
  documentId: integer('document_id').notNull(),
  format: text('format').notNull(),
  fileName: text('file_name').notNull(),
  fileUrl: text('file_url'),
  storageProvider: text('storage_provider').notNull().default('supabase'),
  storagePath: text('storage_path'),
  fileSizeBytes: integer('file_size_bytes').notNull().default(0),
  orientation: text('orientation').notNull().default('portrait'),
  versionAtExport: integer('version_at_export').notNull().default(1),
  createdBy: text('created_by'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const proDocumentSettings = pgTable('pro_document_settings', {
  id: serial('id').primaryKey(),
  defaultPageSize: text('default_page_size').notNull().default('A4'),
  defaultOrientation: text('default_orientation').notNull().default('portrait'),
  defaultMarginMm: integer('default_margin_mm').notNull().default(20),
  autoSaveIntervalSec: integer('auto_save_interval_sec').notNull().default(15),
  defaultHeaderText: text('default_header_text').notNull().default('MADECC GROUP | Civil Engineering, Construction & Infrastructure'),
  defaultFooterText: text('default_footer_text').notNull().default('CONFIDENTIAL — MADECC GROUP | Non-Binding Proposal Document'),
  confidentialityNotice: text('confidentiality_notice').notNull().default('CONFIDENTIALITY NOTICE: This document contains proprietary commercial, financial, and engineering information prepared exclusively for authorized recipients. Unauthorized reproduction or distribution is strictly prohibited.'),
  requireApprovalBeforePublish: boolean('require_approval_before_publish').notNull().default(true),
  defaultConfidentialSharingPrivate: boolean('default_confidential_sharing_private').notNull().default(true),
  brandPrimaryColor: text('brand_primary_color').notNull().default('#0F172A'),
  brandAccentColor: text('brand_accent_color').notNull().default('#D97706'),
  updatedBy: text('updated_by'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// =========================================================================
// 73. CORPORATE PROFILE, LEGAL REGISTRATION & COMPLIANCE
// =========================================================================
export const businessProfiles = pgTable('business_profiles', {
  id: serial('id').primaryKey(),
  companyName: text('company_name').notNull().default('MADECC Group'),
  tradeName: text('trade_name').notNull().default('MADECC GROUP'),
  legalStructure: text('legal_structure').notNull().default('INDIVIDUAL_ESTABLISHMENT_PLANNED'),
  plannedLegalStructure: text('planned_legal_structure').default('SARL'),
  registrationStatus: text('registration_status').notNull().default('UNREGISTERED'),
  registrationNumber: text('registration_number'),
  taxpayerNumber: text('taxpayer_number').default('P030217852934P'),
  country: text('country').notNull().default('Republic of Cameroon'),
  city: text('city').notNull().default('Yaoundé'),
  streetAddress: text('street_address').default('Mbankolo'),
  founderName: text('founder_name').notNull().default('Kasah Rodrick Reboya'),
  ownershipPercentage: numeric('ownership_percentage').notNull().default('100'),
  motto: text('motto').notNull().default("Building Cameroon's Future"),
  corporateDescription: text('corporate_description'),
  employeeCount: integer('employee_count').notNull().default(0),
  employeeCountNote: text('employee_count_note').default('Founder-led venture; no salaried employees yet'),
  isRegNumberPublic: boolean('is_reg_number_public').notNull().default(false),
  isTaxIdPublic: boolean('is_tax_id_public').notNull().default(true),
  isStreetAddressPublic: boolean('is_street_address_public').notNull().default(false),
  isFounderPublic: boolean('is_founder_public').notNull().default(true),
  isEmployeeCountPublic: boolean('is_employee_count_public').notNull().default(true),
  verificationNotes: text('verification_notes'),
  verifiedBy: text('verified_by'),
  verifiedAt: timestamp('verified_at'),
  publishStatus: text('publish_status').notNull().default('PUBLISHED'),
  version: integer('version').notNull().default(1),
  draftPayload: json('draft_payload'),
  publishedPayload: json('published_payload'),
  scheduledPublishAt: timestamp('scheduled_publish_at'),
  updatedBy: text('updated_by'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const businessLegalEntities = pgTable('business_legal_entities', {
  id: serial('id').primaryKey(),
  profileId: integer('profile_id').notNull(),
  entityName: text('entity_name').notNull(),
  legalForm: text('legal_form').notNull().default('INDIVIDUAL_ESTABLISHMENT_PLANNED'),
  plannedForm: text('planned_form').default('SARL'),
  jurisdiction: text('jurisdiction').notNull().default('Cameroon'),
  registrationNumber: text('registration_number'),
  taxpayerNumber: text('taxpayer_number'),
  status: text('status').notNull().default('PLANNED'),
  effectiveFrom: timestamp('effective_from'),
  effectiveTo: timestamp('effective_to'),
  supersededById: integer('superseded_by_id'),
  transitionNotes: text('transition_notes'),
  isCurrent: boolean('is_current').notNull().default(true),
  createdBy: text('created_by'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const registrationDocuments = pgTable('registration_documents', {
  id: serial('id').primaryKey(),
  profileId: integer('profile_id').notNull(),
  entityId: integer('entity_id'),
  title: text('title').notNull(),
  category: text('category').notNull().default('REGISTRATION'),
  docType: text('doc_type').notNull(),
  issuer: text('issuer'),
  referenceNumber: text('reference_number'),
  issuedAt: timestamp('issued_at'),
  expiresAt: timestamp('expires_at'),
  fileUrl: text('file_url').notNull(),
  storageProvider: text('storage_provider').notNull().default('cloudinary'),
  storagePublicId: text('storage_public_id'),
  storagePath: text('storage_path'),
  fileName: text('file_name').notNull(),
  mimeType: text('mime_type'),
  fileSizeBytes: integer('file_size_bytes').default(0),
  sha256Checksum: text('sha256_checksum'),
  version: integer('version').notNull().default(1),
  status: text('status').notNull().default('UPLOADED'),
  isConfidential: boolean('is_confidential').notNull().default(true),
  reviewNotes: text('review_notes'),
  reviewedBy: text('reviewed_by'),
  reviewedAt: timestamp('reviewed_at'),
  uploadedBy: text('uploaded_by'),
  archivedAt: timestamp('archived_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// =========================================================================
// 74. MULTI-DIVISION BUSINESS ARCHITECTURE & SERVICES
// =========================================================================
export const businessDivisions = pgTable('business_divisions', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  category: text('category').notNull(),
  summary: text('summary').notNull(),
  fullDescription: text('full_description'),
  imageUrl: text('image_url'),
  investmentInfo: text('investment_info'),
  complianceDisclaimer: text('compliance_disclaimer'),
  documentsJson: json('documents_json'),
  operationalStatus: text('operational_status').notNull().default('PROPOSED'),
  publishStatus: text('publish_status').notNull().default('PUBLISHED'),
  country: text('country').notNull().default('Republic of Cameroon'),
  operatingCountries: json('operating_countries'),
  currency: text('currency').notNull().default('XAF'),
  regulatoryBody: text('regulatory_body'),
  licenceRequired: boolean('licence_required').notNull().default(false),
  licenceStatus: text('licence_status').notNull().default('NOT_APPLIED'),
  licenceNumber: text('licence_number'),
  visibilityPublic: boolean('visibility_public').notNull().default(true),
  isFeatured: boolean('is_featured').notNull().default(true),
  displayOrder: integer('display_order').notNull().default(0),
  metadata: json('metadata'),
  version: integer('version').notNull().default(1),
  scheduledPublishAt: timestamp('scheduled_publish_at'),
  archivedAt: timestamp('archived_at'),
  createdBy: text('created_by'),
  updatedBy: text('updated_by'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const divisionServices = pgTable('division_services', {
  id: serial('id').primaryKey(),
  divisionId: integer('division_id').notNull(),
  name: text('name').notNull(),
  slug: text('slug').notNull(),
  categoryGroup: text('category_group'),
  shortDescription: text('short_description').notNull(),
  fullDescription: text('full_description'),
  imageUrl: text('image_url'),
  investmentInfo: text('investment_info'),
  documentsJson: json('documents_json'),
  scopeDeliverables: json('scope_deliverables'),
  pricingModel: text('pricing_model').default('Custom quotation / milestone-based'),
  currency: text('currency').notNull().default('XAF'),
  regulatoryNotes: text('regulatory_notes'),
  operationalStatus: text('operational_status').notNull().default('PROPOSED'),
  publishStatus: text('publish_status').notNull().default('PUBLISHED'),
  visibilityPublic: boolean('visibility_public').notNull().default(true),
  displayOrder: integer('display_order').notNull().default(0),
  version: integer('version').notNull().default(1),
  archivedAt: timestamp('archived_at'),
  createdBy: text('created_by'),
  updatedBy: text('updated_by'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// =========================================================================
// 75. INVESTOR & PARTNERSHIP PIPELINE (GHANA -> CAMEROON & GLOBAL)
// =========================================================================
export const investors = pgTable('investors', {
  id: serial('id').primaryKey(),
  investorName: text('investor_name').notNull(),
  organization: text('organization'),
  investorType: text('investor_type').notNull().default('STRATEGIC_PARTNER'),
  email: text('email'),
  phone: text('phone'),
  investorCountry: text('investor_country').notNull().default('Ghana'),
  targetCountry: text('target_country').notNull().default('Cameroon'),
  registrationJurisdiction: text('registration_jurisdiction').notNull().default('Cameroon'),
  sectorFocus: json('sector_focus'),
  ticketSizeMin: numeric('ticket_size_min'),
  ticketSizeMax: numeric('ticket_size_max'),
  currency: text('currency').notNull().default('USD'),
  stage: text('stage').notNull().default('POTENTIAL_INVESTOR'),
  summary: text('summary'),
  confidentialNotes: text('confidential_notes'),
  publishAsOpportunity: boolean('publish_as_opportunity').notNull().default(false),
  opportunityTitle: text('opportunity_title'),
  opportunityDescription: text('opportunity_description'),
  complianceStatus: text('compliance_status').notNull().default('KYC_PENDING'),
  ownershipImplicationNote: text('ownership_implication_note').notNull().default('No existing shareholding, signed investment agreement, or capital commitment implied.'),
  version: integer('version').notNull().default(1),
  archivedAt: timestamp('archived_at'),
  createdBy: text('created_by'),
  updatedBy: text('updated_by'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const investorInteractions = pgTable('investor_interactions', {
  id: serial('id').primaryKey(),
  investorId: integer('investor_id').notNull(),
  interactionType: text('interaction_type').notNull().default('NOTE'),
  subject: text('subject').notNull(),
  summary: text('summary').notNull(),
  participants: text('participants'),
  nextSteps: text('next_steps'),
  interactionDate: timestamp('interaction_date').defaultNow().notNull(),
  isConfidential: boolean('is_confidential').notNull().default(true),
  createdBy: text('created_by'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const investorDocuments = pgTable('investor_documents', {
  id: serial('id').primaryKey(),
  investorId: integer('investor_id').notNull(),
  title: text('title').notNull(),
  docType: text('doc_type').notNull().default('PROPOSAL'),
  fileUrl: text('file_url').notNull(),
  storageProvider: text('storage_provider').notNull().default('cloudinary'),
  storagePublicId: text('storage_public_id'),
  storagePath: text('storage_path'),
  fileName: text('file_name').notNull(),
  mimeType: text('mime_type'),
  fileSizeBytes: integer('file_size_bytes').default(0),
  sha256Checksum: text('sha256_checksum'),
  status: text('status').notNull().default('UPLOADED'),
  isConfidential: boolean('is_confidential').notNull().default(true),
  reviewNotes: text('review_notes'),
  reviewedBy: text('reviewed_by'),
  reviewedAt: timestamp('reviewed_at'),
  uploadedBy: text('uploaded_by'),
  archivedAt: timestamp('archived_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// =========================================================================
// 76. CORPORATE GOVERNANCE: VERSIONING, CONTROLLED SHARES & AUDIT LOGS
// =========================================================================
export const corporateContentVersions = pgTable('corporate_content_versions', {
  id: serial('id').primaryKey(),
  entityType: text('entity_type').notNull(),
  entityId: integer('entity_id').notNull(),
  versionNumber: integer('version_number').notNull(),
  entityTitle: text('entity_title').notNull(),
  changeSummary: text('change_summary'),
  snapshotJson: json('snapshot_json').notNull(),
  createdBy: text('created_by'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const corporateShares = pgTable('corporate_shares', {
  id: serial('id').primaryKey(),
  shareTokenHash: text('share_token_hash').notNull().unique(),
  tokenPrefix: text('token_prefix').notNull(),
  entityType: text('entity_type').notNull(),
  entityId: integer('entity_id').notNull(),
  title: text('title').notNull(),
  permissions: text('permissions').notNull().default('VIEW_ONLY'),
  allowPublic: boolean('allow_public').notNull().default(true),
  includeConfidential: boolean('include_confidential').notNull().default(false),
  recipientEmail: text('recipient_email'),
  recipientName: text('recipient_name'),
  expiresAt: timestamp('expires_at'),
  revokedAt: timestamp('revoked_at'),
  revokedBy: text('revoked_by'),
  accessCount: integer('access_count').notNull().default(0),
  lastAccessedAt: timestamp('last_accessed_at'),
  createdBy: text('created_by'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const corporateAuditLogs = pgTable('corporate_audit_logs', {
  id: serial('id').primaryKey(),
  actorId: integer('actor_id'),
  actorEmail: text('actor_email'),
  actorRole: text('actor_role'),
  action: text('action').notNull(),
  entityType: text('entity_type').notNull(),
  entityId: integer('entity_id'),
  entityTitle: text('entity_title'),
  beforeJson: json('before_json'),
  afterJson: json('after_json'),
  ipAddress: text('ip_address'),
  details: text('details'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// =========================================================================
// 77. REAL ESTATE DEVELOPMENT PROJECTS (PIPELINE & PORTFOLIO)
// =========================================================================
export const realEstateProjects = pgTable('real_estate_projects', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  location: text('location').notNull(),
  description: text('description').notNull(),
  propertyType: text('property_type').notNull(),
  landArea: text('land_area'),
  buildingArea: text('building_area'),
  floors: integer('floors').default(1),
  estimatedBudget: text('estimated_budget'),
  budgetCurrency: text('budget_currency').notNull().default('XAF'),
  investmentRequirements: text('investment_requirements'),
  developmentStage: text('development_stage').notNull().default('PROPOSED'),
  publishStatus: text('publish_status').notNull().default('DRAFT'),
  visibilityPublic: boolean('visibility_public').notNull().default(true),
  isConceptual: boolean('is_conceptual').notNull().default(true),
  disclaimerNote: text('disclaimer_note').notNull().default('Proposed real estate development / conceptual study. Architectural renders represent design intent only and are not completed buildings.'),
  photographsJson: json('photographs_json'),
  architecturalDrawingsJson: json('architectural_drawings_json'),
  rendersJson: json('renders_json'),
  feasibilityReportsJson: json('feasibility_reports_json'),
  supportingDocsJson: json('supporting_docs_json'),
  version: integer('version').notNull().default(1),
  archivedAt: timestamp('archived_at'),
  createdBy: text('created_by'),
  updatedBy: text('updated_by'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// =========================================================================
// 78. PHARMACEUTICAL & HEALTHCARE REGULATORY COMPLIANCE
// =========================================================================
export const pharmaRegulatoryCompliance = pgTable('pharma_regulatory_compliance', {
  id: serial('id').primaryKey(),
  divisionId: integer('division_id'),
  country: text('country').notNull().default('Republic of Cameroon'),
  regulatoryAuthority: text('regulatory_authority').notNull(),
  licenceType: text('licence_type').notNull(),
  licenceNumber: text('licence_number'),
  licenceDocumentUrl: text('licence_document_url'),
  licenceDocumentName: text('licence_document_name'),
  storageProvider: text('storage_provider'),
  sha256Checksum: text('sha256_checksum'),
  issueDate: timestamp('issue_date'),
  expiryDate: timestamp('expiry_date'),
  verificationStatus: text('verification_status').notNull().default('UNVERIFIED'),
  responsibleProfessional: text('responsible_professional'),
  professionalQualification: text('professional_qualification'),
  approvalStatus: text('approval_status').notNull().default('NOT_APPLIED'),
  complianceNotes: text('compliance_notes'),
  reviewedBy: text('reviewed_by'),
  reviewedAt: timestamp('reviewed_at'),
  archivedAt: timestamp('archived_at'),
  createdBy: text('created_by'),
  updatedBy: text('updated_by'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// =========================================================================
// 79. INVESTOR & PARTNERSHIP ENQUIRIES
// =========================================================================
export const corporateEnquiries = pgTable('corporate_enquiries', {
  id: serial('id').primaryKey(),
  enquiryReference: text('enquiry_reference').notNull().unique(),
  enquiryType: text('enquiry_type').notNull(),
  divisionCode: text('division_code'),
  fullName: text('full_name').notNull(),
  organization: text('organization'),
  email: text('email').notNull(),
  phone: text('phone'),
  country: text('country').notNull().default('Cameroon'),
  proposedBudget: text('proposed_budget'),
  currency: text('currency').notNull().default('XAF'),
  message: text('message').notNull(),
  status: text('status').notNull().default('NEW'),
  adminResponse: text('admin_response'),
  respondedBy: text('responded_by'),
  respondedAt: timestamp('responded_at'),
  archivedAt: timestamp('archived_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// =========================================================================
// 80. SECURITY & THREAT MONITORING TABLES
// =========================================================================
export const securityEvents = pgTable('security_events', {
  id: serial('id').primaryKey(),
  eventCategory: text('event_category').notNull(), // ATTACK_PROBE | AUTH_FAILURE | RBAC_DENIED | RATE_LIMIT | BOT_SCANNER | UPLOAD_REJECTION | ADMIN_ACTION
  severity: text('severity').notNull().default('MEDIUM'), // LOW | MEDIUM | HIGH | CRITICAL
  threatType: text('threat_type').notNull(),
  ipAddress: text('ip_address').notNull(),
  userAgent: text('user_agent'),
  method: text('method').notNull(),
  path: text('path').notNull(),
  querySummary: text('query_summary'),
  countryCode: text('country_code'),
  countryName: text('country_name'),
  regionName: text('region_name'),
  city: text('city'),
  asnOrg: text('asn_org'),
  httpStatus: integer('http_status').default(403),
  blocked: boolean('blocked').notNull().default(false),
  actorUserId: text('actor_user_id'),
  actorEmail: text('actor_email'),
  detailsJson: json('details_json'),
  resolved: boolean('resolved').notNull().default(false),
  resolvedAt: timestamp('resolved_at'),
  resolvedBy: text('resolved_by'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const securityVisitorLogs = pgTable('security_visitor_logs', {
  id: serial('id').primaryKey(),
  sessionId: text('session_id'),
  ipAddress: text('ip_address').notNull(),
  userAgent: text('user_agent'),
  deviceType: text('device_type').default('desktop'),
  browser: text('browser').default('Unknown'),
  os: text('os').default('Unknown'),
  countryCode: text('country_code'),
  countryName: text('country_name'),
  regionName: text('region_name'),
  city: text('city'),
  asnOrg: text('asn_org'),
  path: text('path').notNull(),
  tab: text('tab'),
  referrer: text('referrer'),
  isBot: boolean('is_bot').notNull().default(false),
  botName: text('bot_name'),
  userEmail: text('user_email'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const securityIpIntelligence = pgTable('security_ip_intelligence', {
  id: serial('id').primaryKey(),
  ipAddress: text('ip_address').notNull().unique(),
  rdapStatus: text('rdap_status').notNull().default('PENDING'), // PENDING | RESOLVED | PRIVATE_OR_LOOPBACK | FAILED
  networkName: text('network_name'),
  cidr: text('cidr'),
  countryCode: text('country_code'),
  asn: text('asn'),
  asnOrg: text('asn_org'),
  abuseEmail: text('abuse_email'),
  abusePhone: text('abuse_phone'),
  whoisSummaryJson: json('whois_summary_json'),
  totalRequests: integer('total_requests').notNull().default(0),
  threatHits: integer('threat_hits').notNull().default(0),
  lastSeenAt: timestamp('last_seen_at').defaultNow().notNull(),
  lastEnrichedAt: timestamp('last_enriched_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const securityBlockedIps = pgTable('security_blocked_ips', {
  id: serial('id').primaryKey(),
  ipAddress: text('ip_address').notNull().unique(),
  cidr: text('cidr'),
  reason: text('reason').notNull(),
  severity: text('severity').notNull().default('HIGH'),
  source: text('source').notNull().default('MANUAL'), // MANUAL | AUTO_RULE | THREAT_RESPONSE
  blockedBy: text('blocked_by'),
  expiresAt: timestamp('expires_at'),
  isActive: boolean('is_active').notNull().default(true),
  hitCount: integer('hit_count').notNull().default(0),
  lastBlockedAt: timestamp('last_blocked_at'),
  unblockedAt: timestamp('unblocked_at'),
  unblockedBy: text('unblocked_by'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const securityAlerts = pgTable('security_alerts', {
  id: serial('id').primaryKey(),
  title: text('title').notNull(),
  alertType: text('alert_type').notNull(),
  severity: text('severity').notNull().default('HIGH'),
  status: text('status').notNull().default('OPEN'), // OPEN | ACKNOWLEDGED | RESOLVED | DISMISSED
  ipAddress: text('ip_address'),
  path: text('path'),
  eventCount: integer('event_count').notNull().default(1),
  summary: text('summary').notNull(),
  evidenceJson: json('evidence_json'),
  acknowledgedBy: text('acknowledged_by'),
  acknowledgedAt: timestamp('acknowledged_at'),
  resolvedBy: text('resolved_by'),
  resolvedAt: timestamp('resolved_at'),
  emailNotified: boolean('email_notified').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const securityIncidents = pgTable('security_incidents', {
  id: serial('id').primaryKey(),
  incidentCode: text('incident_code').notNull().unique(),
  title: text('title').notNull(),
  severity: text('severity').notNull().default('HIGH'),
  status: text('status').notNull().default('INVESTIGATING'), // INVESTIGATING | CONTAINED | MITIGATED | CLOSED
  category: text('category').notNull(),
  affectedIp: text('affected_ip'),
  affectedUserEmail: text('affected_user_email'),
  rootCause: text('root_cause'),
  containmentActions: text('containment_actions'),
  timelineJson: json('timeline_json'),
  createdBy: text('created_by'),
  closedAt: timestamp('closed_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const securityTrafficStatsHourly = pgTable('security_traffic_stats_hourly', {
  id: serial('id').primaryKey(),
  bucketHour: text('bucket_hour').notNull().unique(), // UTC ISO hour prefix e.g. 2026-11-18T18:00:00Z
  totalRequests: integer('total_requests').notNull().default(0),
  visitorViews: integer('visitor_views').notNull().default(0),
  botRequests: integer('bot_requests').notNull().default(0),
  blockedRequests: integer('blocked_requests').notNull().default(0),
  authFailures: integer('auth_failures').notNull().default(0),
  threatEvents: integer('threat_events').notNull().default(0),
  uniqueIps: integer('unique_ips').notNull().default(0),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const securityAlertPolicies = pgTable('security_alert_policies', {
  id: serial('id').primaryKey(),
  policyKey: text('policy_key').notNull().unique(),
  name: text('name').notNull(),
  description: text('description').notNull(),
  enabled: boolean('enabled').notNull().default(true),
  thresholdCount: integer('threshold_count').notNull().default(5),
  windowSeconds: integer('window_seconds').notNull().default(300),
  autoBlockIp: boolean('auto_block_ip').notNull().default(false),
  autoBlockMinutes: integer('auto_block_minutes').notNull().default(60),
  notifyEmail: boolean('notify_email').notNull().default(true),
  updatedBy: text('updated_by'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const securityAuditTrail = pgTable('security_audit_trail', {
  id: serial('id').primaryKey(),
  actorEmail: text('actor_email'),
  actorRole: text('actor_role'),
  action: text('action').notNull(),
  targetType: text('target_type').notNull(),
  targetId: text('target_id'),
  ipAddress: text('ip_address'),
  detailsJson: json('details_json'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const securityAdminPreferences = pgTable('security_admin_preferences', {
  id: serial('id').primaryKey(),
  adminEmail: text('admin_email').notNull().unique(),
  defaultTimeWindow: text('default_time_window').notNull().default('24h'),
  autoRefreshSeconds: integer('auto_refresh_seconds').notNull().default(30),
  emailNotificationsEnabled: boolean('email_notifications_enabled').notNull().default(true),
  alertRecipientEmail: text('alert_recipient_email').notNull().default('kreboya603@gmail.com'),
  soundAlertEnabled: boolean('sound_alert_enabled').notNull().default(false),
  preferencesJson: json('preferences_json'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// =========================================================================
// 80. WEBSITE MANAGEMENT: LEGAL DOCUMENTS, REVISIONS, REVIEWS, PUBLISHING, MAINTENANCE & ANNOUNCEMENTS
// =========================================================================
export const legalDocuments = pgTable('legal_documents', {
  id: serial('id').primaryKey(),
  slug: text('slug').notNull().unique(),
  docType: text('doc_type').notNull(),
  title: text('title').notNull(),
  summary: text('summary'),
  contentHtml: text('content_html').notNull().default(''),
  status: text('status').notNull().default('DRAFT'), // DRAFT, PENDING_REVIEW, APPROVED, SCHEDULED, PUBLISHED, UNPUBLISHED, ARCHIVED
  version: integer('version').notNull().default(1),
  effectiveDate: text('effective_date'),
  lastUpdatedDate: text('last_updated_date'),
  reviewStatus: text('review_status').notNull().default('REVIEW_REQUIRED'),
  legalReviewWarning: text('legal_review_warning').default('Requires review by qualified legal counsel before treating as final statutory text.'),
  requiresProfessionalReview: boolean('requires_professional_review').notNull().default(true),
  draftData: json('draft_data'),
  publishedData: json('published_data'),
  scheduledPublishAt: timestamp('scheduled_publish_at'),
  publishedAt: timestamp('published_at'),
  archivedAt: timestamp('archived_at'),
  updatedBy: text('updated_by').default('MADECC Admin'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const legalDocumentRevisions = pgTable('legal_document_revisions', {
  id: serial('id').primaryKey(),
  legalSlug: text('legal_slug').notNull(),
  version: integer('version').notNull(),
  title: text('title').notNull(),
  snapshotData: json('snapshot_data').notNull(),
  changeSummary: text('change_summary'),
  author: text('author').default('MADECC Admin'),
  isPublished: boolean('is_published').default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const contentReviews = pgTable('content_reviews', {
  id: serial('id').primaryKey(),
  targetType: text('target_type').notNull(), // 'page' | 'legal' | 'developer_portal' | 'announcement'
  targetSlug: text('target_slug').notNull(),
  reviewStatus: text('review_status').notNull().default('NOT_REVIEWED'), // NOT_REVIEWED, REVIEW_REQUIRED, CHANGES_RECOMMENDED, APPROVED_BY_ADMIN
  grammarIssuesCount: integer('grammar_issues_count').notNull().default(0),
  readabilityScore: integer('readability_score').notNull().default(0),
  repeatedPhrasesCount: integer('repeated_phrases_count').notNull().default(0),
  hypeFlagsCount: integer('hype_flags_count').notNull().default(0),
  factCheckIssues: json('fact_check_issues'),
  reportJson: json('report_json'),
  reviewerNotes: text('reviewer_notes'),
  reviewedBy: text('reviewed_by'),
  reviewedAt: timestamp('reviewed_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const publicationHistory = pgTable('publication_history', {
  id: serial('id').primaryKey(),
  targetType: text('target_type').notNull(), // 'page' | 'legal' | 'sitemap' | 'maintenance' | 'announcement' | 'developer_portal'
  targetSlug: text('target_slug').notNull(),
  targetTitle: text('target_title'),
  action: text('action').notNull(), // DRAFT_SAVE, SUBMIT_REVIEW, APPROVE, PUBLISH, REPUBLISH, SCHEDULE, AUTO_PUBLISH, UNPUBLISH, ARCHIVE, RESTORE, FAIL
  fromStatus: text('from_status'),
  toStatus: text('to_status'),
  version: integer('version'),
  scheduledFor: timestamp('scheduled_for'),
  success: boolean('success').notNull().default(true),
  errorMessage: text('error_message'),
  performedBy: text('performed_by').default('MADECC Admin'),
  details: text('details'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const maintenanceSchedules = pgTable('maintenance_schedules', {
  id: serial('id').primaryKey(),
  title: text('title').notNull(),
  message: text('message').notNull(),
  status: text('status').notNull().default('CANCELLED'), // SCHEDULED, ACTIVE, COMPLETED, CANCELLED, EMERGENCY
  mode: text('mode').notNull().default('non_intrusive_banner'), // non_intrusive_banner, soft_dismissible_modal, scoped_notice, full_site_advisory
  timezone: text('timezone').notNull().default('Africa/Douala'),
  startAt: timestamp('start_at'),
  endAt: timestamp('end_at'),
  estimatedCompletion: text('estimated_completion'),
  affectedScope: text('affected_scope').default('Background Sync & Cloud Backup Only (All Public Pages & Calculators 100% Active)'),
  allowAdminBypass: boolean('allow_admin_bypass').notNull().default(true),
  requireManualConfirm: boolean('require_manual_confirm').notNull().default(false),
  fullSiteAdvisory: boolean('full_site_advisory').notNull().default(false),
  subscribersJson: json('subscribers_json'),
  lastSmtpDispatchAt: timestamp('last_smtp_dispatch_at'),
  lastSmtpStatus: text('last_smtp_status'),
  createdBy: text('created_by').default('MADECC Admin'),
  updatedBy: text('updated_by').default('MADECC Admin'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const visitorAnnouncements = pgTable('visitor_announcements', {
  id: serial('id').primaryKey(),
  title: text('title').notNull(),
  message: text('message').notNull(),
  category: text('category').notNull().default('NOTICE'), // NOTICE, ENGINEERING, LEGAL, API_PLATFORM, URGENT, PROMOTION
  priority: integer('priority').notNull().default(1),
  displayLocation: text('display_location').notNull().default('site_wide_banner'), // homepage_banner, site_wide_banner, maintenance_notice, selected_page, api_platform
  targetPages: json('target_pages'), // Array of page slugs e.g. ['home', 'services']
  ctaText: text('cta_text'),
  ctaLink: text('cta_link'),
  dismissible: boolean('dismissible').notNull().default(true),
  active: boolean('active').notNull().default(false),
  publishAt: timestamp('publish_at'),
  expireAt: timestamp('expire_at'),
  timezone: text('timezone').notNull().default('Africa/Douala'),
  notifySubscribersSmtp: boolean('notify_subscribers_smtp').notNull().default(false),
  lastSmtpStatus: text('last_smtp_status'),
  createdBy: text('created_by').default('MADECC Admin'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const siteRoutesConfig = pgTable('site_routes_config', {
  id: serial('id').primaryKey(),
  path: text('path').notNull().unique(),
  pageGroup: text('page_group').notNull().default('public'),
  title: text('title').notNull(),
  metaDescription: text('meta_description'),
  robotsIndex: boolean('robots_index').notNull().default(true),
  robotsFollow: boolean('robots_follow').notNull().default(true),
  includeInSitemap: boolean('include_in_sitemap').notNull().default(true),
  priority: text('priority').notNull().default('0.8'),
  changefreq: text('changefreq').notNull().default('weekly'),
  isSystemRoute: boolean('is_system_route').notNull().default(false),
  status: text('status').notNull().default('PUBLISHED'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});



















