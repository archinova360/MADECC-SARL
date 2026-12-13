import 'dotenv/config';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { buildZipBuffer, inspectZipBuffer } from '../src/server/integrations/zipBuilder.ts';
import {
  builderSiteToCmsPayload,
  escapeHtml,
  exportBuilderSiteArtifact,
} from '../src/server/integrations/bridgeGenerators.ts';
import { sanitizeRichHtml } from '../src/server/cmsSanitizer.ts';
import { translateSqlSchemaDialect } from '../src/server/integrations/adapters.ts';
import { getOrInitPool } from '../src/db/index.ts';

interface TestOutcome {
  name: string;
  passed: boolean;
  detail?: string;
}

const outcomes: TestOutcome[] = [];

async function runTest(name: string, fn: () => Promise<void> | void) {
  try {
    await fn();
    outcomes.push({ name, passed: true });
    console.log(`  [PASS] ${name}`);
  } catch (err: any) {
    outcomes.push({ name, passed: false, detail: err?.message || String(err) });
    console.error(`  [FAIL] ${name}: ${err?.message || err}`);
  }
}

async function main() {
  console.log('MADECC GROUP — Automated Verification Suite\n');

  // ---------------------------------------------------------------------------
  // 1. UNIT TESTS (Pure TS, ZIP Integrity, Sanitization, SQL Dialect, Mapper)
  // ---------------------------------------------------------------------------
  console.log('1) Unit & Security Sanitization Tests');

  await runTest('PKZIP round-trip buildZipBuffer + inspectZipBuffer', () => {
    const buf = buildZipBuffer([
      { name: 'sample/hello.txt', data: 'MADECC Engineering' },
      { name: 'sample/sub/config.json', data: JSON.stringify({ ok: true }) },
    ]);
    const check = inspectZipBuffer(buf);
    assert.equal(check.valid, true, check.error);
    assert.equal(check.entryCount, 2);
    assert.deepEqual(
      check.entries.map((e) => e.name),
      ['sample/hello.txt', 'sample/sub/config.json']
    );
  });

  await runTest('WordPress Theme ZIP archive integrity (madecc-group-theme.zip)', () => {
    const zipPath = path.resolve(process.cwd(), 'wordpress', 'packages', 'madecc-group-theme.zip');
    assert.equal(fs.existsSync(zipPath), true, `Missing ${zipPath}`);
    const check = inspectZipBuffer(fs.readFileSync(zipPath));
    assert.equal(check.valid, true, check.error);
    assert.ok(check.entryCount >= 25, `Expected >=25 theme files, got ${check.entryCount}`);
    const names = new Set(check.entries.map((e) => e.name));
    for (const required of [
      'madecc-group-theme/style.css',
      'madecc-group-theme/theme.json',
      'madecc-group-theme/functions.php',
      'madecc-group-theme/header.php',
      'madecc-group-theme/footer.php',
      'madecc-group-theme/front-page.php',
    ]) {
      assert.equal(names.has(required), true, `Missing ${required} in theme ZIP`);
    }
  });

  await runTest('WordPress Core Plugin ZIP archive integrity (madecc-core-business-plugin.zip)', () => {
    const zipPath = path.resolve(process.cwd(), 'wordpress', 'packages', 'madecc-core-business-plugin.zip');
    assert.equal(fs.existsSync(zipPath), true, `Missing ${zipPath}`);
    const check = inspectZipBuffer(fs.readFileSync(zipPath));
    assert.equal(check.valid, true, check.error);
    assert.ok(check.entryCount >= 6, `Expected >=6 plugin files, got ${check.entryCount}`);
    const names = new Set(check.entries.map((e) => e.name));
    for (const required of [
      'madecc-core-business-plugin/madecc-core-business-plugin.php',
      'madecc-core-business-plugin/includes/class-madecc-rest-sync.php',
      'madecc-core-business-plugin/includes/class-madecc-admin-menus.php',
      'madecc-core-business-plugin/includes/class-madecc-shortcodes.php',
    ]) {
      assert.equal(names.has(required), true, `Missing ${required} in plugin ZIP`);
    }
  });

  await runTest('HTML escape & rich HTML XSS neutralization', () => {
    const escaped = escapeHtml(`<script>alert("xss")</script>'&`);
    assert.equal(escaped.includes('<script>'), false);
    assert.equal(escaped.includes('&lt;script&gt;'), true);

    const sanitized = sanitizeRichHtml(
      `<p>Safe</p><script>evil()</script><a href="javascript:alert(1)" onclick="steal()">Link</a>`
    );
    assert.equal(sanitized.includes('<script>'), false);
    assert.equal(/onclick=/i.test(sanitized), false);
    assert.equal(/javascript:/i.test(sanitized), false);
    assert.equal(sanitized.includes('<p>Safe</p>'), true);
  });

  await runTest('Virtual Builder HTML/PHP/Gutenberg export escapes XSS vectors', () => {
    const artifact = exportBuilderSiteArtifact(
      {
        name: 'Test <script>alert(1)</script>',
        slug: 'test-xss',
        themeTokens: { brandName: 'MADECC', accentColor: '#C9A24A', surfaceMode: 'dark' },
        headerConfig: { sticky: true, ctaLabel: 'Contact', ctaUrl: 'javascript:alert(1)' },
        navigationMenu: [{ label: 'Home', href: '/' }],
        blocks: [
          {
            id: 'b1',
            type: 'hero',
            heading: 'Hero <img src=x onerror=alert(1)>',
            ctaLabel: 'Go',
            ctaUrl: 'javascript:alert(2)',
            imageUrl: 'javascript:alert(3)',
            style: { paddingY: 'spacious', mobileHidden: true },
          },
        ],
        seo: { metaTitle: 'Title', metaDescription: 'Desc' },
      },
      'html'
    );
    assert.equal(artifact.content.includes('<script>alert(1)</script>'), false);
    assert.equal(/javascript:/i.test(artifact.content), false);
    assert.equal(artifact.content.includes('mdcc-hide-mobile'), true);
    assert.equal(artifact.content.includes('mdcc-header-sticky'), true);
  });

  await runTest('SQL Schema Dialect Translator (PG <-> MySQL)', () => {
    const toMysql = translateSqlSchemaDialect(
      `CREATE TABLE demo (id SERIAL PRIMARY KEY, meta JSONB, created_at TIMESTAMP, active BOOLEAN);`,
      'pg_to_mysql'
    );
    assert.equal(/AUTO_INCREMENT/i.test(toMysql.translatedSql), true);
    assert.equal(/\bJSON\b/i.test(toMysql.translatedSql), true);

    const toPg = translateSqlSchemaDialect(
      `CREATE TABLE demo (id INT AUTO_INCREMENT PRIMARY KEY, active TINYINT(1));`,
      'mysql_to_pg'
    );
    assert.equal(/SERIAL/i.test(toPg.translatedSql), true);
    assert.equal(/BOOLEAN/i.test(toPg.translatedSql), true);
  });

  await runTest('Builder-to-CMS Payload Mapper produces valid page_contents payload', () => {
    const mapped = builderSiteToCmsPayload({
      name: 'Cameroon Roads',
      slug: 'cameroon-roads',
      description: 'Highway drainage',
      blocks: [
        { id: 'h1', type: 'hero', heading: 'Road Infrastructure', ctaLabel: 'Quote', ctaUrl: '/contact' },
        { id: 'm1', type: 'metrics', heading: 'KPIs', items: [{ title: 'Length', value: '120 km', description: 'Paved' }] },
      ],
      seo: { metaTitle: 'Roads | MADECC', metaDescription: 'Highway engineering' },
    });
    assert.equal(mapped.title, 'Cameroon Roads');
    assert.equal(mapped.heroConfig.title, 'Road Infrastructure');
    assert.equal(mapped.sections.length, 1);
    assert.equal(mapped.sections[0].type, 'stats');
  });

  // ---------------------------------------------------------------------------
  // 2. LIVE HTTP ENDPOINT TESTS (against running Express server on port 3000)
  // ---------------------------------------------------------------------------
  const BASE_URL = process.env.TEST_BASE_URL || 'http://127.0.0.1:3000';
  let serverReachable = false;
  try {
    const ping = await fetch(`${BASE_URL}/`, { signal: AbortSignal.timeout(3000) });
    serverReachable = ping.status > 0;
  } catch {
    serverReachable = false;
  }

  console.log(`\n2) Live HTTP API & Security Tests (${BASE_URL})`);
  if (!serverReachable) {
    console.log('  [SKIP] Live server is not reachable on', BASE_URL);
  } else {
    await runTest('GET / returns HTTP 200 HTML shell', async () => {
      const res = await fetch(`${BASE_URL}/`);
      assert.equal(res.status, 200);
      const html = await res.text();
      assert.equal(html.toLowerCase().includes('<!doctype html'), true);
    });

    await runTest('GET /MADECC-GROUP-TERMINAL returns 200 with X-Robots-Tag noindex and stays hidden from robots.txt & sitemap.xml', async () => {
      const [termRes, robotsRes, sitemapRes] = await Promise.all([
        fetch(`${BASE_URL}/MADECC-GROUP-TERMINAL`),
        fetch(`${BASE_URL}/robots.txt`),
        fetch(`${BASE_URL}/sitemap.xml`),
      ]);
      assert.equal(termRes.status, 200);
      const xRobots = (termRes.headers.get('x-robots-tag') || '').toLowerCase();
      assert.equal(xRobots.includes('noindex'), true, `Expected noindex X-Robots-Tag, got "${xRobots}"`);
      assert.equal(xRobots.includes('nofollow'), true, `Expected nofollow X-Robots-Tag, got "${xRobots}"`);

      if (robotsRes.status === 200) {
        const robotsText = (await robotsRes.text()).toLowerCase();
        assert.equal(robotsText.includes('madecc-group-terminal'), false, 'robots.txt must not disclose /MADECC-GROUP-TERMINAL');
      }
      if (sitemapRes.status === 200) {
        const sitemapText = (await sitemapRes.text()).toLowerCase();
        assert.equal(sitemapText.includes('madecc-group-terminal'), false, 'sitemap.xml must not disclose /MADECC-GROUP-TERMINAL');
      }
    });

    await runTest('Public read endpoints return 200 JSON (/api/cost-library, /api/boq/units)', async () => {
      const [costRes, unitsRes] = await Promise.all([
        fetch(`${BASE_URL}/api/cost-library`),
        fetch(`${BASE_URL}/api/boq/units`),
      ]);
      assert.equal(costRes.status, 200);
      assert.equal(unitsRes.status, 200);
    });

    await runTest('POST /api/public/subcontractors/register enforces CSRF, validates input, and responds promptly', async () => {
      // 1. Without CSRF token -> 403
      const noCsrfRes = await fetch(`${BASE_URL}/api/public/subcontractors/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
        signal: AbortSignal.timeout(5000),
      });
      assert.equal(noCsrfRes.status, 403);

      // 2. With valid CSRF token + empty payload -> prompt 400 validation error
      const csrfRes = await fetch(`${BASE_URL}/api/csrf-token`);
      assert.equal(csrfRes.status, 200);
      const { csrfToken } = (await csrfRes.json()) as { csrfToken: string };
      assert.ok(csrfToken && csrfToken.length > 10);

      const badRes = await fetch(`${BASE_URL}/api/public/subcontractors/register`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-Token': csrfToken,
        },
        body: JSON.stringify({ companyName: '' }),
        signal: AbortSignal.timeout(5000),
      });
      assert.equal(badRes.status, 400);

      // 3. With full valid payload -> 200 (if DB configured) or prompt 500/503 (never hanging)
      const testEmail = `autotest.${Date.now()}@example.invalid`;
      const res = await fetch(`${BASE_URL}/api/public/subcontractors/register`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-Token': csrfToken,
        },
        body: JSON.stringify({
          companyName: 'Automated Verification Test Corp',
          contactName: 'Test Runner',
          email: testEmail,
          phone: '+237600000000',
          specialty: 'Structural Concrete',
          city: 'Yaounde',
        }),
        signal: AbortSignal.timeout(8000),
      });

      const pool = getOrInitPool();
      if (pool) {
        assert.equal(res.status, 200);
        const body: any = await res.json();
        assert.equal(Boolean(body?.success), true);
        await pool.query('DELETE FROM subcontractor_applications WHERE email = $1', [testEmail]).catch(() => {});
      } else {
        assert.ok([200, 500, 503].includes(res.status), `Unexpected status ${res.status}`);
      }
    });

    const protectedPaths: Array<{ method: 'GET' | 'POST'; path: string }> = [
      { method: 'GET', path: '/api/staff/access-keys' },
      { method: 'GET', path: '/api/staff/profiles' },
      { method: 'GET', path: '/api/boqs' },
      { method: 'GET', path: '/api/contracts/all' },
      { method: 'POST', path: '/api/receipts/email' },
      { method: 'GET', path: '/api/admin/integrations/builder-sites' },
      { method: 'GET', path: '/api/admin/integrations/artifacts/wp-theme-zip' },
      { method: 'GET', path: '/api/admin/integrations/artifacts/wp-plugin-zip' },
    ];

    for (const ep of protectedPaths) {
      await runTest(`Unauthenticated ${ep.method} ${ep.path} is rejected (401/403)`, async () => {
        const res = await fetch(`${BASE_URL}${ep.path}`, {
          method: ep.method,
          headers: ep.method === 'POST' ? { 'Content-Type': 'application/json' } : undefined,
          body: ep.method === 'POST' ? '{}' : undefined,
        });
        assert.ok(res.status === 401 || res.status === 403, `Expected 401/403, got ${res.status}`);
      });
    }
  }

  // Close DB pool cleanly if initialized
  const pool = getOrInitPool();
  if (pool) {
    await pool.end().catch(() => {});
  }

  const passed = outcomes.filter((o) => o.passed).length;
  const failed = outcomes.length - passed;
  console.log(`\nSummary: ${passed}/${outcomes.length} tests passed, ${failed} failed.`);
  if (failed > 0) {
    process.exitCode = 1;
  }
}

void main();
