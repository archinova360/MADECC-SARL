import type { CmsContentReviewReport } from '../types.ts';

/**
 * Strips executable markup, inline JS handlers, unsafe URIs, and untrusted embeds.
 */
export function sanitizeRichHtml(input: unknown): string {
  if (typeof input !== 'string') return '';
  let out = input
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?>[\s\S]*?<\/style>/gi, '')
    .replace(/<(object|embed|applet|form|input|textarea|button|meta|base|link)\b[^>]*>/gi, '')
    .replace(/<\/(object|embed|applet|form|button)>/gi, '')
    .replace(/<iframe\b([^>]*)>[\s\S]*?<\/iframe>/gi, (match, attrs) => {
      const srcMatch = String(attrs || '').match(/src\s*=\s*["']([^"']+)["']/i);
      const src = srcMatch ? srcMatch[1] : '';
      const allowed =
        src.startsWith('https://www.youtube.com/embed/') ||
        src.startsWith('https://youtube.com/embed/') ||
        src.startsWith('https://www.youtube-nocookie.com/embed/') ||
        src.startsWith('https://player.vimeo.com/video/');
      return allowed ? match : '';
    });

  out = out.replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  out = out.replace(
    /(href|src)\s*=\s*(["'])\s*(?:javascript:|vbscript:|data:text\/html)[\s\S]*?\2/gi,
    '$1=$2#$2'
  );
  return out.trim();
}

export function sanitizeCmsPagePayload(payload: any): any {
  if (!payload) return {};
  let raw = payload;
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw);
    } catch {
      return {};
    }
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};

  const stripUndefined = (obj: Record<string, any>): Record<string, any> => {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(obj)) {
      if (v !== undefined && typeof v !== 'function' && typeof v !== 'symbol') {
        out[k] = typeof v === 'number' && !Number.isFinite(v) ? null : v;
      }
    }
    return out;
  };

  const next: Record<string, any> = stripUndefined(raw);
  const stripTags = (val: any) => (typeof val === 'string' ? val.replace(/[<>]/g, '').trim() : val);

  if (typeof next.heroConfig === 'string') {
    try {
      next.heroConfig = JSON.parse(next.heroConfig);
    } catch {
      next.heroConfig = {};
    }
  }
  if (next.heroConfig && typeof next.heroConfig === 'object' && !Array.isArray(next.heroConfig)) {
    next.heroConfig = stripUndefined({
      ...next.heroConfig,
      eyebrow: stripTags(next.heroConfig.eyebrow),
      title: stripTags(next.heroConfig.title),
      subtitle: stripTags(next.heroConfig.subtitle),
      headline: stripTags(next.heroConfig.headline),
      subheadline: stripTags(next.heroConfig.subheadline),
      imageAlt: stripTags(next.heroConfig.imageAlt),
      description:
        typeof next.heroConfig.description === 'string'
          ? sanitizeRichHtml(next.heroConfig.description)
          : next.heroConfig.description,
    });
  }

  if (typeof next.sections === 'string') {
    try {
      next.sections = JSON.parse(next.sections);
    } catch {
      next.sections = [];
    }
  }
  if (Array.isArray(next.sections)) {
    next.sections = next.sections
      .filter((sec: any) => sec && typeof sec === 'object' && !Array.isArray(sec))
      .map((sec: any, idx: number) =>
        stripUndefined({
          ...sec,
          title: stripTags(sec.title) ?? '',
          subtitle: stripTags(sec.subtitle) ?? '',
          imageAlt: stripTags(sec.imageAlt),
          caption: stripTags(sec.caption),
          ctaText: stripTags(sec.ctaText),
          ctaLink: typeof sec.ctaLink === 'string' ? sec.ctaLink.trim() : sec.ctaLink,
          displayOrder: typeof sec.displayOrder === 'number' && Number.isFinite(sec.displayOrder) ? sec.displayOrder : idx + 1,
          enabled: sec.enabled !== false,
          content: typeof sec.content === 'string' ? sanitizeRichHtml(sec.content) : sec.content,
          contentHtml: typeof sec.contentHtml === 'string' ? sanitizeRichHtml(sec.contentHtml) : sec.contentHtml,
        })
      );
  }

  if (typeof next.seo === 'string') {
    try {
      next.seo = JSON.parse(next.seo);
    } catch {
      next.seo = {};
    }
  }
  if (next.seo && typeof next.seo === 'object' && !Array.isArray(next.seo)) {
    next.seo = stripUndefined(next.seo);
  }

  try {
    return JSON.parse(JSON.stringify(next));
  } catch {
    return next;
  }
}

/**
 * Redacts accidental secrets from Developer Portal public CMS copy or code snippets.
 */
export function redactSecretsInText(text: string): string {
  if (typeof text !== 'string') return '';
  return text
    .replace(/(sk_(?:live|test)_[a-zA-Z0-9_-]{8,})/g, 'YOUR_ISSUED_API_KEY')
    .replace(/(madecc_(?:live|test)_[a-zA-Z0-9_-]{8,})/g, 'YOUR_ISSUED_API_KEY')
    .replace(/(postgres(?:ql)?:\/\/[^\s"'`]+)/gi, 'postgres://[REDACTED]')
    .replace(/(SG\.[a-zA-Z0-9_-]{10,})/g, '[REDACTED_KEY]');
}

export function sanitizeDeveloperPortalConfig(cfg: any): any {
  if (!cfg || typeof cfg !== 'object') return {};
  const clean = JSON.parse(JSON.stringify(cfg));
  const walk = (node: any): any => {
    if (typeof node === 'string') return redactSecretsInText(node);
    if (Array.isArray(node)) return node.map(walk);
    if (node && typeof node === 'object') {
      const out: Record<string, any> = {};
      for (const [k, v] of Object.entries(node)) {
        if (/secret|password|privateKey|tokenHash/i.test(k)) continue;
        out[k] = walk(v);
      }
      return out;
    }
    return node;
  };
  return walk(clean);
}

/**
 * Extracts clean human-readable prose from a CMS page record or payload without leaking
 * JSON syntax keys, HTML markup tags, or raw asset URLs into editorial metrics.
 */
export function extractReadableCmsPageText(pageOrPayload: any): {
  text: string;
  sectionCount: number;
  seo: Record<string, any>;
} {
  if (!pageOrPayload || typeof pageOrPayload !== 'object') {
    return { text: '', sectionCount: 0, seo: {} };
  }

  const payload =
    (pageOrPayload.draftData && typeof pageOrPayload.draftData === 'object' ? pageOrPayload.draftData : null) ||
    (pageOrPayload.publishedData && typeof pageOrPayload.publishedData === 'object' ? pageOrPayload.publishedData : null) ||
    pageOrPayload;

  const stripHtml = (val: unknown): string => {
    if (typeof val !== 'string') return '';
    return val
      .replace(/<[^>]+>/g, ' ')
      .replace(/https?:\/\/\S+/gi, ' ')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/\s+/g, ' ')
      .trim();
  };

  const chunks: string[] = [];
  if (typeof pageOrPayload.title === 'string' && pageOrPayload.title.trim()) {
    chunks.push(pageOrPayload.title.trim());
  }

  const hero = (payload.heroConfig && typeof payload.heroConfig === 'object' ? payload.heroConfig : pageOrPayload.heroConfig) || {};
  for (const field of ['eyebrow', 'title', 'headline', 'subtitle', 'subheadline', 'description', 'ctaText', 'secondaryCtaText']) {
    const cleaned = stripHtml(hero[field]);
    if (cleaned) chunks.push(cleaned);
  }

  const sections = Array.isArray(payload.sections)
    ? payload.sections
    : Array.isArray(pageOrPayload.sections)
      ? pageOrPayload.sections
      : [];

  let activeSectionCount = 0;
  for (const sec of sections) {
    if (!sec || typeof sec !== 'object' || sec.enabled === false) continue;
    activeSectionCount += 1;
    for (const field of ['title', 'subtitle', 'description', 'content', 'contentHtml', 'caption', 'ctaText']) {
      const cleaned = stripHtml(sec[field]);
      if (cleaned) chunks.push(cleaned);
    }
    if (Array.isArray(sec.items)) {
      for (const item of sec.items) {
        if (typeof item === 'string') {
          const cleaned = stripHtml(item);
          if (cleaned) chunks.push(cleaned);
        } else if (item && typeof item === 'object') {
          for (const k of ['title', 'label', 'subtitle', 'description', 'value', 'quote', 'answer', 'question']) {
            const cleaned = stripHtml(item[k]);
            if (cleaned) chunks.push(cleaned);
          }
        }
      }
    }
  }

  const seo = (payload.seo && typeof payload.seo === 'object' ? payload.seo : pageOrPayload.seo) || {};
  for (const field of ['seoTitle', 'metaDescription']) {
    const cleaned = stripHtml(seo[field]);
    if (cleaned) chunks.push(cleaned);
  }

  return {
    text: chunks.join('\n\n').trim(),
    sectionCount: activeSectionCount,
    seo,
  };
}

/**
 * Deterministic Editorial & Factual Verification Analyzer (Human Content Review)
 * Checks readability, grammar/punctuation hygiene, repeated phrases, duplicate paragraphs,
 * exaggerated hype/certification claims, construction terminology consistency, SEO quality,
 * and cross-checks corporate identity claims against verified Neon DB facts.
 */
export function analyzeHumanContentEditorial(params: {
  targetType: string;
  targetSlug: string;
  rawText: string;
  seo?: Record<string, any>;
  extractedSectionCount?: number;
  verifiedFacts: {
    companyName: string;
    founderName: string;
    niuNumber: string;
    legalStatus: string;
    rccmNumber?: string;
    email?: string;
    phone?: string;
    location?: string;
  };
}): Omit<CmsContentReviewReport, 'id' | 'reviewedBy' | 'reviewedAt' | 'reviewerNotes'> {
  const plain = params.rawText
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const words = plain ? plain.split(/\s+/).filter(Boolean) : [];
  const wordCount = words.length;
  const sentences = plain
    ? plain.split(/[.!?]+/).map((s) => s.trim()).filter((s) => s.length > 1)
    : [];
  const sentenceCount = Math.max(1, sentences.length);
  const avgWordsPerSentence = wordCount > 0 ? Number((wordCount / sentenceCount).toFixed(1)) : 0;

  // Approximate Flesch-like readability metric (bounded 0-100)
  const syllableCount = words.reduce((acc, w) => {
    const clean = w.toLowerCase().replace(/[^a-z]/g, '');
    if (!clean) return acc + 1;
    const matches = clean.match(/[aeiouy]{1,2}/g);
    return acc + Math.max(1, matches ? matches.length : 1);
  }, 0);
  const avgSyllables = wordCount > 0 ? syllableCount / wordCount : 1.5;
  const rawEase = Math.round(206.835 - 1.015 * avgWordsPerSentence - 84.6 * avgSyllables);
  const readabilityScore = wordCount === 0 ? 0 : Math.max(5, Math.min(100, rawEase));

  const readingEaseLabel =
    wordCount === 0
      ? 'No readable text supplied'
      : readabilityScore >= 60
      ? 'Clear & Accessible'
      : readabilityScore >= 40
      ? 'Professional / Technical'
      : 'Dense — Consider shorter sentences';

  // Grammar & Style Hygiene Checks
  const grammarNotes: string[] = [];
  if (/[ \t]{2,}/.test(params.rawText.replace(/<[^>]+>/g, ' '))) {
    grammarNotes.push('Contains double spacing between words.');
  }
  if (/\b(teh|recieve|seperate|occured|untill|definately|guarentee|structral|managment|enginering)\b/i.test(plain)) {
    grammarNotes.push('Potential common typo detected (e.g., engineering/management/guarantee spelling).');
  }
  if (/[!?]{2,}/.test(plain)) {
    grammarNotes.push('Avoid repeated exclamation or question punctuation in corporate copy.');
  }
  const longSentences = sentences.filter((s) => s.split(/\s+/).length > 35).length;
  if (longSentences > 0) {
    grammarNotes.push(`${longSentences} sentence(s) exceed 35 words; splitting improves clarity.`);
  }
  if (wordCount < 25) {
    grammarNotes.push('Very short copy (<25 words); expand for clear visitor context.');
  }

  // Repeated 3-word phrases (robotic / boilerplate indicator)
  const trigramCounts: Record<string, number> = {};
  const lowerWords = words.map((w) => w.toLowerCase().replace(/[^a-z0-9]/g, '')).filter(Boolean);
  for (let i = 0; i <= lowerWords.length - 3; i++) {
    const tri = `${lowerWords[i]} ${lowerWords[i + 1]} ${lowerWords[i + 2]}`;
    trigramCounts[tri] = (trigramCounts[tri] || 0) + 1;
  }
  const repeatedPhrases = Object.entries(trigramCounts)
    .filter(([, count]) => count >= 3)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([phrase, count]) => ({ phrase, count }));

  // Duplicate paragraphs / repeated blocks check
  const paragraphs = params.rawText
    .split(/\n{2,}/)
    .map((p) => p.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim())
    .filter((p) => p.split(/\s+/).length >= 6);
  const paraCounts = new Map<string, { original: string; count: number }>();
  for (const para of paragraphs) {
    const norm = para.toLowerCase();
    const existing = paraCounts.get(norm);
    if (existing) {
      existing.count += 1;
    } else {
      paraCounts.set(norm, { original: para, count: 1 });
    }
  }
  const duplicateParagraphs = Array.from(paraCounts.values())
    .filter((item) => item.count >= 2)
    .slice(0, 5)
    .map((item) => ({
      snippet: item.original.length > 90 ? `${item.original.slice(0, 87)}...` : item.original,
      count: item.count,
    }));
  if (duplicateParagraphs.length > 0) {
    grammarNotes.push(`${duplicateParagraphs.length} duplicate paragraph(s) detected across page blocks.`);
  }

  // Construction terminology & regional currency consistency
  const terminologyNotes: string[] = [];
  const hasFcfa = /\bFCFA\b/i.test(plain);
  const hasXaf = /\bXAF\b/i.test(plain);
  const hasCfaOnly = /\bCFA\b/i.test(plain) && !hasFcfa && !hasXaf;
  if (hasCfaOnly) {
    terminologyNotes.push('Use standardized "FCFA" or "XAF" currency notation instead of bare "CFA".');
  }
  if (hasFcfa && hasXaf && /\bcost|budget|rate|price\b/i.test(plain)) {
    terminologyNotes.push('Page mixes "FCFA" and "XAF"; use "FCFA" consistently for Cameroon client pricing.');
  }
  if (/\bm2\b/i.test(plain) && !plain.includes('m²')) {
    terminologyNotes.push('Consider formatting area units cleanly as "m²" rather than "m2".');
  }

  // Exaggerated / unverifiable hype & unsupported certification wording check
  const hypeLexicon = [
    '#1 in the world',
    '100% guaranteed results',
    'world-leading guaranteed',
    'unbeatable perfection',
    'revolutionary ai magic',
    'zero risk guaranteed',
    'accredited since 1990',
    'iso 9001 certified',
    'iso 45001 certified',
    'ministry licensed',
  ];
  const hypeMatches = hypeLexicon.filter((term) => plain.toLowerCase().includes(term));

  // Cross-check against verified Neon DB corporate facts
  const verifiedFactualFindings: CmsContentReviewReport['factCheckIssues'] = [];
  const lower = plain.toLowerCase();

  if (!params.verifiedFacts.rccmNumber && /\brccm\s*[:#]?\s*[a-z0-9/-]{6,}/i.test(plain) && !/pending/i.test(plain)) {
    verifiedFactualFindings.push({
      severity: 'ERROR',
      field: 'rccmNumber',
      message: 'Content references a specific RCCM number, but verified Neon DB record shows registration pending.',
      verifiedFact: `Verified status: ${params.verifiedFacts.legalStatus}`,
    });
  }

  const niuMatch = plain.match(/\bNIU\b[^A-Z0-9]*([A-Z0-9]{8,20})/i);
  if (niuMatch && niuMatch[1] && niuMatch[1].toUpperCase() !== params.verifiedFacts.niuNumber.toUpperCase()) {
    verifiedFactualFindings.push({
      severity: 'ERROR',
      field: 'niuNumber',
      message: `NIU mismatch: found "${niuMatch[1]}" instead of verified taxpayer number.`,
      verifiedFact: `Verified NIU: ${params.verifiedFacts.niuNumber}`,
    });
  }

  if (
    /pending/i.test(params.verifiedFacts.legalStatus) &&
    /\bs\.?a\.?r\.?l\.?\b/i.test(plain) &&
    !/planned|upon registration|transition|pending/i.test(plain)
  ) {
    verifiedFactualFindings.push({
      severity: 'WARNING',
      field: 'legalStatus',
      message: 'Text references "SARL" without noting that formal incorporation is currently pending/planned.',
      verifiedFact: `Verified status: ${params.verifiedFacts.legalStatus}`,
    });
  }

  // Flag missing corporate disclosure on governance/legal/about pages
  if (
    (params.targetType === 'legal' || ['about', 'legal', 'contact'].includes(params.targetSlug)) &&
    !lower.includes('madecc')
  ) {
    verifiedFactualFindings.push({
      severity: 'WARNING',
      field: 'companyName',
      message: `Corporate governance/legal page "/${params.targetSlug}" omits "${params.verifiedFacts.companyName}".`,
      verifiedFact: `Verified Name: ${params.verifiedFacts.companyName}`,
    });
  }

  if (hypeMatches.length > 0) {
    verifiedFactualFindings.push({
      severity: 'WARNING',
      field: 'certifications',
      message: `Potentially unverified certification/superlative claim detected: ${hypeMatches.join(', ')}`,
      verifiedFact: 'Publish only verified claims backed by documentary proof.',
    });
  }

  if (lower.includes('douala') && !lower.includes('yaound')) {
    verifiedFactualFindings.push({
      severity: 'INFO',
      field: 'headquarters',
      message: 'Page mentions Douala without mentioning primary HQ in Mbankolo, Yaoundé.',
      verifiedFact: `Primary HQ: ${params.verifiedFacts.location || 'Mbankolo, Yaoundé, Cameroon'}`,
    });
  }

  // SEO metadata & quality check (when page SEO is provided)
  const seoNotes: string[] = [];
  if (params.targetType === 'page' && params.seo) {
    const seoTitle = String(params.seo.seoTitle || '').trim();
    const metaDesc = String(params.seo.metaDescription || '').trim();
    if (!seoTitle) {
      seoNotes.push('Missing SEO title tag.');
    } else if (seoTitle.length < 30 || seoTitle.length > 65) {
      seoNotes.push(`SEO title is ${seoTitle.length} chars (target 30–65 chars).`);
    }
    if (!metaDesc) {
      seoNotes.push('Missing meta description.');
    } else if (metaDesc.length < 70 || metaDesc.length > 160) {
      seoNotes.push(`Meta description is ${metaDesc.length} chars (target 70–160 chars).`);
    }
    if (params.seo.robotsIndex !== false && !params.seo.ogImage) {
      seoNotes.push('No OpenGraph social share image configured.');
    }
  }

  const editorialSuggestions: string[] = [];
  if (grammarNotes.length > 0) {
    editorialSuggestions.push(...grammarNotes);
  }
  if (repeatedPhrases.length > 0) {
    editorialSuggestions.push('Vary phrasing to eliminate repeated 3-word templates.');
  }
  if (terminologyNotes.length > 0) {
    editorialSuggestions.push(...terminologyNotes);
  }
  if (seoNotes.length > 0) {
    editorialSuggestions.push(...seoNotes);
  }

  const recommendations: string[] = [];
  if (verifiedFactualFindings.some((i) => i.severity === 'ERROR')) {
    recommendations.push('Resolve factual discrepancies against Corporate Profile before publishing.');
  }
  if (editorialSuggestions.length > 0) {
    recommendations.push('Address editorial, terminology, and SEO notes above before final approval.');
  }
  if (recommendations.length === 0) {
    recommendations.push('Copy passed automated editorial & fact consistency checks. Ready for human admin sign-off.');
  }

  const reviewStatus: CmsContentReviewReport['reviewStatus'] =
    verifiedFactualFindings.some((i) => i.severity === 'ERROR') ||
    hypeMatches.length > 0 ||
    duplicateParagraphs.length > 0
      ? 'CHANGES_RECOMMENDED'
      : 'REVIEW_REQUIRED';

  return {
    targetType: params.targetType,
    targetSlug: params.targetSlug,
    reviewStatus,
    grammarIssuesCount: grammarNotes.length,
    readabilityScore,
    repeatedPhrasesCount: repeatedPhrases.length,
    hypeFlagsCount: hypeMatches.length,
    factCheckIssues: verifiedFactualFindings,
    reportJson: {
      wordCount,
      sentenceCount,
      avgWordsPerSentence,
      readingEaseLabel,
      grammarNotes,
      repeatedPhrases,
      duplicateParagraphs,
      hypeMatches,
      terminologyNotes,
      seoNotes,
      editorialSuggestions,
      verifiedFactualFindings,
      extractedSectionCount: params.extractedSectionCount,
      recommendations,
      disclaimer:
        'Editorial Review Assistance Only: This automated analyzer evaluates readability, repetition, terminology, SEO completeness, and database fact consistency. It does not certify authorship or replace human editorial/legal approval.',
    },
  };
}
