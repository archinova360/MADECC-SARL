import { computeContentHash } from './cryptoHelper.ts';
import type {
  VisualBuilderBlock,
  VisualBuilderFooterConfig,
  VisualBuilderHeaderConfig,
  VisualBuilderNavItem,
  VisualBuilderSeo,
  VisualBuilderThemeTokens,
} from './types.ts';

export function escapeHtml(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizeHrefUrl(raw: unknown, fallback = '#'): string {
  const val = String(raw ?? '').trim();
  if (!val) return fallback;
  if (val.startsWith('#') && /^#[A-Za-z0-9_-]{1,80}$/.test(val)) return val;
  if (val.startsWith('/') && !val.startsWith('//') && !val.includes('\\')) return val;
  try {
    const parsed = new URL(val);
    if (
      parsed.protocol === 'https:' ||
      parsed.protocol === 'http:' ||
      parsed.protocol === 'mailto:' ||
      parsed.protocol === 'tel:'
    ) {
      return parsed.toString();
    }
  } catch {
    return fallback;
  }
  return fallback;
}

export function sanitizeImageUrl(raw: unknown): string {
  const val = String(raw ?? '').trim();
  if (!val) return '';
  if (val.startsWith('/') && !val.startsWith('//') && !val.includes('\\')) return val;
  try {
    const parsed = new URL(val);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    return '';
  }
  return '';
}

export function sanitizeHexColor(raw: unknown, fallback = '#F59E0B'): string {
  const val = String(raw ?? '').trim();
  if (/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(val)) return val;
  return fallback;
}

export function sanitizePhpStringLiteral(raw: string): string {
  return String(raw || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

/**
 * Generates a standalone, zero-dependency PHP 7.4–8.4 bridge script suitable for
 * InfinityFree, cPanel, Plesk, and standard shared PHP/MySQL hosting.
 * Never requires Node.js, Composer, or SSH access.
 */
export function generatePhpBridgeScript(opts: {
  sharedSecretPlaceholder?: string;
  bridgeLabel?: string;
} = {}): string {
  const secret = sanitizePhpStringLiteral(
    opts.sharedSecretPlaceholder?.trim() || 'REPLACE_WITH_MADECC_SHARED_HMAC_SECRET'
  );
  const label = sanitizePhpStringLiteral(opts.bridgeLabel?.trim() || 'MADECC External PHP Bridge');

  return `<?php
/**
 * ${label} — Standalone Secure Connector (v1.0.0)
 * Compatible with PHP 7.4 – 8.4 (InfinityFree, cPanel, Plesk, shared/VPS hosting).
 * Zero external dependencies: no Composer, no Node.js, no SSH required.
 *
 * DEPLOYMENT INSTRUCTIONS:
 * 1. Set MADECC_SHARED_SECRET below to match the secret generated in MADECC Admin.
 * 2. Optional: fill in local MySQL/MariaDB credentials (use localhost / host provided by your panel).
 * 3. Upload this single file over HTTPS/FTP into your public webroot (e.g. htdocs/madecc-php-bridge.php).
 * 4. In MADECC Admin -> Universal Platform Integrations -> add a "PHP / InfinityFree Bridge"
 *    pointing to https://your-domain.example/madecc-php-bridge.php and run "Test Connection".
 *
 * NOTE FOR FREE SHARED HOSTING (e.g. InfinityFree):
 * If your host injects an automated JavaScript browser challenge (__test / aes.js) on direct
 * API requests, MADECC Admin will report status "Restricted". In that case, export static HTML,
 * PHP, or JSON sync bundles from MADECC Visual Site Builder and upload them via File Manager / FTP.
 */

declare(strict_types=1);

// ========================== CONFIGURATION ==========================
define('MADECC_BRIDGE_VERSION', '1.0.0');
define('MADECC_SHARED_SECRET', '${secret}');
define('MADECC_REPLAY_WINDOW_SECONDS', 300);

// Optional local MySQL / MariaDB connection (leave DB_NAME empty for file-only mode)
define('MADECC_DB_HOST', '127.0.0.1');
define('MADECC_DB_PORT', '3306');
define('MADECC_DB_NAME', '');
define('MADECC_DB_USER', '');
define('MADECC_DB_PASS', '');

// Optional directory for exported/synced HTML pages (must reside inside this script's directory)
define('MADECC_PAGES_DIR', __DIR__ . '/madecc_synced_pages');
define('MADECC_NONCE_FILE', sys_get_temp_dir() . '/madecc_bridge_nonces.json');
// ===================================================================

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store, private');
header('X-Content-Type-Options: nosniff');
header('X-Robots-Tag: noindex, nofollow');

if (function_exists('set_time_limit')) {
    @set_time_limit(25);
}

function madecc_respond(int $code, array $payload): void {
    http_response_code($code);
    echo json_encode($payload, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    exit;
}

function madecc_header(string $name): string {
    $key = 'HTTP_' . strtoupper(str_replace('-', '_', $name));
    if (isset($_SERVER[$key])) {
        return trim((string)$_SERVER[$key]);
    }
    if (function_exists('getallheaders')) {
        foreach (getallheaders() as $k => $v) {
            if (strtolower((string)$k) === strtolower($name)) {
                return trim((string)$v);
            }
        }
    }
    return '';
}

function madecc_resolve_nonce_path(): string {
    $tmp = @sys_get_temp_dir();
    if (is_string($tmp) && $tmp !== '' && @is_dir($tmp) && @is_writable($tmp)) {
        return rtrim($tmp, '/\\\\') . DIRECTORY_SEPARATOR . 'madecc_bridge_nonces.json';
    }
    $localDir = __DIR__ . DIRECTORY_SEPARATOR . '.madecc_bridge_state';
    if (!@is_dir($localDir)) {
        @mkdir($localDir, 0750, true);
        @file_put_contents($localDir . DIRECTORY_SEPARATOR . '.htaccess', "Deny from all\nRequire all denied\n");
    }
    return $localDir . DIRECTORY_SEPARATOR . 'nonces.json';
}

function madecc_check_nonce_replay(string $nonce, int $now): bool {
    $nonceFile = madecc_resolve_nonce_path();
    $cache = [];
    if (@is_file($nonceFile)) {
        $raw = @file_get_contents($nonceFile);
        $decoded = is_string($raw) ? json_decode($raw, true) : null;
        if (is_array($decoded)) {
            foreach ($decoded as $k => $ts) {
                if (is_int($ts) && ($now - $ts) <= MADECC_REPLAY_WINDOW_SECONDS) {
                    $cache[$k] = $ts;
                }
            }
        }
    }
    if (isset($cache[$nonce])) {
        return false;
    }
    $cache[$nonce] = $now;
    if (count($cache) > 500) {
        $cache = array_slice($cache, -500, null, true);
    }
    @file_put_contents($nonceFile, json_encode($cache), LOCK_EX);
    return true;
}

if (MADECC_SHARED_SECRET === '' || MADECC_SHARED_SECRET === 'REPLACE_WITH_MADECC_SHARED_HMAC_SECRET') {
    madecc_respond(503, [
        'ok' => false,
        'error' => 'Bridge secret is not configured. Edit MADECC_SHARED_SECRET inside madecc-php-bridge.php.'
    ]);
}

$method = strtoupper((string)($_SERVER['REQUEST_METHOD'] ?? 'GET'));
$action = preg_replace('/[^a-z0-9_]/', '', strtolower((string)($_GET['action'] ?? 'health')));
$rawBody = ($method === 'POST' || $method === 'PUT') ? (string)file_get_contents('php://input') : '';
if (strlen($rawBody) > 4 * 1024 * 1024) {
    madecc_respond(413, ['ok' => false, 'error' => 'Request payload exceeds 4 MB bridge safety limit.']);
}

// Verify HMAC-SHA256 signature with timestamp replay protection
$timestamp = madecc_header('X-MADECC-Timestamp');
$nonce     = madecc_header('X-MADECC-Nonce');
$signature = madecc_header('X-MADECC-Signature');
$now       = time();

if ($timestamp === '' || !ctype_digit($timestamp) || abs($now - (int)$timestamp) > MADECC_REPLAY_WINDOW_SECONDS) {
    madecc_respond(401, ['ok' => false, 'error' => 'Missing or expired X-MADECC-Timestamp header.']);
}
if ($nonce === '' || !preg_match('/^[a-fA-F0-9]{12,64}$/', $nonce)) {
    madecc_respond(401, ['ok' => false, 'error' => 'Missing or invalid X-MADECC-Nonce header.']);
}

$bodyHash = hash('sha256', $rawBody);
$canonical = $timestamp . '.' . $nonce . '.' . $method . '.' . $action . '.' . $bodyHash;
$expectedSig = hash_hmac('sha256', $canonical, MADECC_SHARED_SECRET);

if ($signature === '' || !hash_equals($expectedSig, strtolower($signature))) {
    madecc_respond(401, ['ok' => false, 'error' => 'Invalid HMAC signature.']);
}
if (!madecc_check_nonce_replay($nonce, $now)) {
    madecc_respond(409, ['ok' => false, 'error' => 'Replay detected: request nonce already consumed.']);
}

function madecc_get_pdo(): ?PDO {
    if (MADECC_DB_NAME === '' || MADECC_DB_USER === '') {
        return null;
    }
    static $pdo = null;
    if ($pdo instanceof PDO) {
        return $pdo;
    }
    $dsn = sprintf('mysql:host=%s;port=%s;dbname=%s;charset=utf8mb4', MADECC_DB_HOST, MADECC_DB_PORT, MADECC_DB_NAME);
    $pdo = new PDO($dsn, MADECC_DB_USER, MADECC_DB_PASS, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES => false,
    ]);
    return $pdo;
}

function madecc_ensure_tables(PDO $pdo): void {
    $pdo->exec('CREATE TABLE IF NOT EXISTS madecc_bridge_pages (
        id INT AUTO_INCREMENT PRIMARY KEY,
        slug VARCHAR(191) NOT NULL UNIQUE,
        title VARCHAR(255) NOT NULL,
        status VARCHAR(32) NOT NULL DEFAULT \\'draft\\',
        excerpt TEXT,
        html_content LONGTEXT NOT NULL,
        meta_json TEXT,
        content_hash VARCHAR(64) NOT NULL,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci');

    $pdo->exec('CREATE TABLE IF NOT EXISTS madecc_bridge_logs (
        id INT AUTO_INCREMENT PRIMARY KEY,
        action VARCHAR(64) NOT NULL,
        summary VARCHAR(255) NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci');
}

function madecc_log(?PDO $pdo, string $action, string $summary): void {
    if (!$pdo) return;
    try {
        $stmt = $pdo->prepare('INSERT INTO madecc_bridge_logs (action, summary) VALUES (:a, :s)');
        $stmt->execute([':a' => substr($action, 0, 64), ':s' => substr($summary, 0, 250)]);
    } catch (Throwable $e) {
        // Non-fatal audit log skip
    }
}

try {
    $pdo = null;
    $dbError = null;
    try {
        $pdo = madecc_get_pdo();
    } catch (Throwable $e) {
        $dbError = 'Database connection failed: ' . $e->getMessage();
    }

    switch ($action) {
        case 'health': {
            $dbVersion = null;
            if ($pdo) {
                $dbVersion = (string)$pdo->query('SELECT VERSION()')->fetchColumn();
            }
            madecc_respond(200, [
                'ok' => true,
                'bridge_version' => MADECC_BRIDGE_VERSION,
                'php_version' => PHP_VERSION,
                'server_software' => substr((string)($_SERVER['SERVER_SOFTWARE'] ?? ''), 0, 120),
                'db_connected' => $pdo !== null,
                'db_version' => $dbVersion,
                'db_error' => $dbError,
                'max_execution_time' => (int)ini_get('max_execution_time'),
                'upload_max_filesize' => (string)ini_get('upload_max_filesize'),
                'capabilities' => ['health', 'db_schema', 'content_list', 'sync_push', 'export_package', 'import_package', 'files_list'],
                'timestamp' => gmdate('c'),
            ]);
        }

        case 'db_schema': {
            if (!$pdo) {
                madecc_respond(200, ['ok' => true, 'tables' => [], 'total' => 0, 'note' => $dbError ?? 'MySQL not configured.']);
            }
            $stmt = $pdo->query('SHOW TABLE STATUS');
            $tables = [];
            while ($row = $stmt->fetch()) {
                $tables[] = [
                    'id' => $row['Name'],
                    'title' => $row['Name'],
                    'slug' => $row['Name'],
                    'engine' => $row['Engine'] ?? '',
                    'rows' => (int)($row['Rows'] ?? 0),
                    'collation' => $row['Collation'] ?? '',
                    'status' => 'active',
                ];
            }
            madecc_respond(200, ['ok' => true, 'tables' => $tables, 'total' => count($tables)]);
        }

        case 'files_list': {
            $dir = MADECC_PAGES_DIR;
            if (!is_dir($dir)) {
                madecc_respond(200, ['ok' => true, 'files' => [], 'total' => 0]);
            }
            $realBase = realpath($dir);
            $items = [];
            foreach (scandir($dir) ?: [] as $entry) {
                if ($entry === '.' || $entry === '..') continue;
                $full = realpath($dir . DIRECTORY_SEPARATOR . $entry);
                if (!$full || !$realBase || strpos($full, $realBase . DIRECTORY_SEPARATOR) !== 0) continue;
                if (!is_file($full)) continue;
                $items[] = [
                    'id' => $entry,
                    'title' => $entry,
                    'slug' => pathinfo($entry, PATHINFO_FILENAME),
                    'bytes' => (int)filesize($full),
                    'modified' => gmdate('c', (int)filemtime($full)),
                    'status' => 'stored',
                ];
            }
            madecc_respond(200, ['ok' => true, 'files' => $items, 'total' => count($items)]);
        }

        case 'content_list': {
            $page = max(1, (int)($_GET['page'] ?? 1));
            $perPage = max(1, min(50, (int)($_GET['per_page'] ?? 15)));
            $offset = ($page - 1) * $perPage;
            if ($pdo) {
                madecc_ensure_tables($pdo);
                $total = (int)$pdo->query('SELECT COUNT(*) FROM madecc_bridge_pages')->fetchColumn();
                $stmt = $pdo->prepare('SELECT id, slug, title, status, excerpt, content_hash, updated_at FROM madecc_bridge_pages ORDER BY updated_at DESC LIMIT :lim OFFSET :off');
                $stmt->bindValue(':lim', $perPage, PDO::PARAM_INT);
                $stmt->bindValue(':off', $offset, PDO::PARAM_INT);
                $stmt->execute();
                $rows = $stmt->fetchAll();
                $items = array_map(static function (array $r): array {
                    return [
                        'id' => (string)$r['id'],
                        'slug' => $r['slug'],
                        'title' => $r['title'],
                        'status' => $r['status'],
                        'excerpt' => (string)($r['excerpt'] ?? ''),
                        'contentHash' => $r['content_hash'],
                        'modified' => $r['updated_at'],
                    ];
                }, $rows);
                madecc_respond(200, ['ok' => true, 'items' => $items, 'total' => $total]);
            }
            // File-based fallback when MySQL is not bound
            $items = [];
            if (is_dir(MADECC_PAGES_DIR)) {
                foreach (glob(MADECC_PAGES_DIR . '/*.html') ?: [] as $f) {
                    $base = basename($f, '.html');
                    $items[] = [
                        'id' => $base,
                        'slug' => $base,
                        'title' => ucwords(str_replace('-', ' ', $base)),
                        'status' => 'published',
                        'contentHash' => substr(hash_file('sha256', $f) ?: '', 0, 32),
                        'modified' => gmdate('c', (int)filemtime($f)),
                    ];
                }
            }
            madecc_respond(200, ['ok' => true, 'items' => array_slice($items, $offset, $perPage), 'total' => count($items)]);
        }

        case 'sync_push': {
            if ($method !== 'POST') {
                madecc_respond(405, ['ok' => false, 'error' => 'POST required for sync_push.']);
            }
            $data = json_decode($rawBody, true);
            if (!is_array($data)) {
                madecc_respond(400, ['ok' => false, 'error' => 'Invalid JSON payload.']);
            }
            $slug = preg_replace('/[^a-z0-9-]/', '', strtolower((string)($data['slug'] ?? '')));
            $title = trim((string)($data['title'] ?? ''));
            $html = (string)($data['html_content'] ?? '');
            $status = ($data['status'] ?? 'draft') === 'publish' ? 'publish' : 'draft';
            $excerpt = substr(trim((string)($data['excerpt'] ?? '')), 0, 500);
            $expectedHash = isset($data['expected_remote_hash']) && is_string($data['expected_remote_hash'])
                ? trim($data['expected_remote_hash'])
                : '';

            if ($slug === '' || $title === '' || $html === '') {
                madecc_respond(400, ['ok' => false, 'error' => 'slug, title, and html_content are required.']);
            }
            $newHash = substr(hash('sha256', $html), 0, 32);

            if ($pdo) {
                madecc_ensure_tables($pdo);
                $check = $pdo->prepare('SELECT id, title, status, content_hash, updated_at FROM madecc_bridge_pages WHERE slug = :slug LIMIT 1');
                $check->execute([':slug' => $slug]);
                $existing = $check->fetch();
                if ($existing && $expectedHash !== '' && $existing['content_hash'] !== $expectedHash) {
                    madecc_respond(409, [
                        'ok' => false,
                        'conflict' => true,
                        'remote_id' => (string)$existing['id'],
                        'remote_hash' => $existing['content_hash'],
                        'remote_snapshot' => $existing,
                    ]);
                }
                if ($existing) {
                    $upd = $pdo->prepare('UPDATE madecc_bridge_pages SET title=:t, status=:s, excerpt=:e, html_content=:h, meta_json=:m, content_hash=:c, updated_at=NOW() WHERE id=:id');
                    $upd->execute([
                        ':t' => substr($title, 0, 255),
                        ':s' => $status,
                        ':e' => $excerpt,
                        ':h' => $html,
                        ':m' => json_encode($data['meta'] ?? []),
                        ':c' => $newHash,
                        ':id' => (int)$existing['id'],
                    ]);
                    $remoteId = (string)$existing['id'];
                } else {
                    $ins = $pdo->prepare('INSERT INTO madecc_bridge_pages (slug, title, status, excerpt, html_content, meta_json, content_hash) VALUES (:sl, :t, :s, :e, :h, :m, :c)');
                    $ins->execute([
                        ':sl' => $slug,
                        ':t' => substr($title, 0, 255),
                        ':s' => $status,
                        ':e' => $excerpt,
                        ':h' => $html,
                        ':m' => json_encode($data['meta'] ?? []),
                        ':c' => $newHash,
                    ]);
                    $remoteId = (string)$pdo->lastInsertId();
                }
                madecc_log($pdo, 'sync_push', 'Synced page slug=' . $slug . ' status=' . $status);
                madecc_respond(200, ['ok' => true, 'remote_id' => $remoteId, 'remote_hash' => $newHash, 'storage' => 'mysql']);
            }

            if (!is_dir(MADECC_PAGES_DIR)) {
                @mkdir(MADECC_PAGES_DIR, 0755, true);
            }
            $targetFile = MADECC_PAGES_DIR . DIRECTORY_SEPARATOR . $slug . '.html';
            if (is_file($targetFile) && $expectedHash !== '') {
                $curHash = substr(hash_file('sha256', $targetFile) ?: '', 0, 32);
                if ($curHash !== $expectedHash) {
                    madecc_respond(409, ['ok' => false, 'conflict' => true, 'remote_id' => $slug, 'remote_hash' => $curHash]);
                }
            }
            if (@file_put_contents($targetFile, $html, LOCK_EX) === false) {
                madecc_respond(500, ['ok' => false, 'error' => 'Unable to write synced HTML file. Check directory permissions.']);
            }
            madecc_respond(200, [
                'ok' => true,
                'remote_id' => $slug,
                'remote_url' => './madecc_synced_pages/' . $slug . '.html',
                'remote_hash' => $newHash,
                'storage' => 'filesystem',
            ]);
        }

        case 'export_package': {
            $pages = [];
            if ($pdo) {
                madecc_ensure_tables($pdo);
                $pages = $pdo->query('SELECT slug, title, status, excerpt, html_content, content_hash, updated_at FROM madecc_bridge_pages ORDER BY slug ASC')->fetchAll();
            }
            madecc_respond(200, [
                'ok' => true,
                'package_format' => 'madecc-portable-sync-v1',
                'exported_at' => gmdate('c'),
                'php_version' => PHP_VERSION,
                'pages' => $pages,
            ]);
        }

        case 'import_package': {
            if ($method !== 'POST') {
                madecc_respond(405, ['ok' => false, 'error' => 'POST required for import_package.']);
            }
            $pkg = json_decode($rawBody, true);
            if (!is_array($pkg) || !isset($pkg['pages']) || !is_array($pkg['pages'])) {
                madecc_respond(400, ['ok' => false, 'error' => 'Expected JSON package containing a pages array.']);
            }
            $imported = 0;
            if ($pdo) {
                madecc_ensure_tables($pdo);
                $stmt = $pdo->prepare('INSERT INTO madecc_bridge_pages (slug, title, status, excerpt, html_content, content_hash)
                    VALUES (:sl, :t, :s, :e, :h, :c)
                    ON DUPLICATE KEY UPDATE title=VALUES(title), status=VALUES(status), excerpt=VALUES(excerpt), html_content=VALUES(html_content), content_hash=VALUES(content_hash), updated_at=NOW()');
                foreach (array_slice($pkg['pages'], 0, 50) as $p) {
                    $sl = preg_replace('/[^a-z0-9-]/', '', strtolower((string)($p['slug'] ?? '')));
                    if ($sl === '') continue;
                    $html = (string)($p['html_content'] ?? '');
                    $stmt->execute([
                        ':sl' => $sl,
                        ':t' => substr(trim((string)($p['title'] ?? $sl)), 0, 255),
                        ':s' => ($p['status'] ?? 'draft') === 'publish' ? 'publish' : 'draft',
                        ':e' => substr(trim((string)($p['excerpt'] ?? '')), 0, 500),
                        ':h' => $html,
                        ':c' => substr(hash('sha256', $html), 0, 32),
                    ]);
                    $imported++;
                }
                madecc_log($pdo, 'import_package', 'Imported ' . $imported . ' page(s)');
            }
            madecc_respond(200, ['ok' => true, 'imported' => $imported]);
        }

        default:
            madecc_respond(400, ['ok' => false, 'error' => 'Unsupported bridge action.']);
    }
} catch (Throwable $e) {
    madecc_respond(500, ['ok' => false, 'error' => 'Bridge execution error: ' . $e->getMessage()]);
}
`;
}

/**
 * Generates an optional lightweight WordPress Connector plugin (`madecc-wp-connector.php`)
 * that adds HMAC-SHA256 signed REST endpoints under `madecc-connector/v1/*`.
 */
export function generateWordPressConnectorPlugin(opts: {
  sharedSecretPlaceholder?: string;
} = {}): string {
  const secret = sanitizePhpStringLiteral(
    opts.sharedSecretPlaceholder?.trim() || 'REPLACE_WITH_MADECC_SHARED_HMAC_SECRET'
  );

  return `<?php
/**
 * Plugin Name: MADECC Platform Connector
 * Plugin URI:  https://madeccgroup.online
 * Description: Lightweight HMAC-SHA256 signed REST API bridge allowing MADECC GROUP Admin to safely inspect site health, menus, custom post types, and execute controlled content syncs without replacing WordPress.
 * Version:     1.0.0
 * Author:      MADECC GROUP
 * Requires PHP: 7.4
 * License:     GPLv2 or later
 */

if (!defined('ABSPATH')) {
    exit;
}

if (!defined('MADECC_CONNECTOR_SECRET')) {
    // Recommended: move this define() into wp-config.php above "stop editing".
    define('MADECC_CONNECTOR_SECRET', '${secret}');
}

define('MADECC_CONNECTOR_VERSION', '1.0.0');
define('MADECC_CONNECTOR_REPLAY_WINDOW', 300);

function madecc_connector_verify_request(WP_REST_Request $request) {
    // Allow authenticated WordPress administrators (e.g. via Application Passwords)
    if (is_user_logged_in() && current_user_can('manage_options')) {
        return true;
    }

    $secret = defined('MADECC_CONNECTOR_SECRET') ? (string)MADECC_CONNECTOR_SECRET : '';
    if ($secret === '' || $secret === 'REPLACE_WITH_MADECC_SHARED_HMAC_SECRET') {
        return new WP_Error('madecc_unconfigured', 'MADECC_CONNECTOR_SECRET is not configured.', ['status' => 503]);
    }

    $ts    = trim((string)$request->get_header('x-madecc-timestamp'));
    $nonce = trim((string)$request->get_header('x-madecc-nonce'));
    $sig   = strtolower(trim((string)$request->get_header('x-madecc-signature')));
    $now   = time();

    if ($ts === '' || !ctype_digit($ts) || abs($now - (int)$ts) > MADECC_CONNECTOR_REPLAY_WINDOW) {
        return new WP_Error('madecc_expired', 'Missing or expired timestamp.', ['status' => 401]);
    }
    if ($nonce === '' || !preg_match('/^[a-fA-F0-9]{12,64}$/', $nonce)) {
        return new WP_Error('madecc_bad_nonce', 'Invalid request nonce.', ['status' => 401]);
    }

    $transient_key = 'madecc_nonce_' . md5($nonce);
    if (get_transient($transient_key)) {
        return new WP_Error('madecc_replay', 'Request nonce already used.', ['status' => 409]);
    }

    $route  = trim((string)$request->get_route(), '/');
    $parts  = explode('/', $route);
    $action = end($parts) ?: 'status';
    $method = strtoupper((string)$request->get_method());
    $body   = (string)$request->get_body();
    $body_hash = hash('sha256', $body);
    $canonical = $ts . '.' . $nonce . '.' . $method . '.' . $action . '.' . $body_hash;
    $expected  = hash_hmac('sha256', $canonical, $secret);

    if ($sig === '' || !hash_equals($expected, $sig)) {
        return new WP_Error('madecc_bad_sig', 'Invalid HMAC signature.', ['status' => 401]);
    }

    set_transient($transient_key, 1, MADECC_CONNECTOR_REPLAY_WINDOW);
    return true;
}

add_action('rest_api_init', static function () {
    register_rest_route('madecc-connector/v1', '/status', [
        'methods' => 'GET',
        'permission_callback' => 'madecc_connector_verify_request',
        'callback' => static function () {
            global $wp_version;
            return new WP_REST_Response([
                'ok' => true,
                'plugin_version' => MADECC_CONNECTOR_VERSION,
                'wp_version' => $wp_version,
                'php_version' => PHP_VERSION,
                'site_name' => get_bloginfo('name'),
                'site_url' => home_url('/'),
                'timezone' => wp_timezone_string(),
                'capabilities' => ['status', 'schema', 'menus', 'content', 'sync-push'],
                'timestamp' => gmdate('c'),
            ], 200);
        },
    ]);

    register_rest_route('madecc-connector/v1', '/schema', [
        'methods' => 'GET',
        'permission_callback' => 'madecc_connector_verify_request',
        'callback' => static function () {
            $types = get_post_types(['public' => true], 'objects');
            $items = [];
            foreach ($types as $t) {
                $counts = wp_count_posts($t->name);
                $items[] = [
                    'id' => $t->name,
                    'title' => $t->label,
                    'slug' => $t->rest_base ?: $t->name,
                    'published_count' => isset($counts->publish) ? (int)$counts->publish : 0,
                    'draft_count' => isset($counts->draft) ? (int)$counts->draft : 0,
                    'status' => 'active',
                ];
            }
            return new WP_REST_Response(['ok' => true, 'items' => $items], 200);
        },
    ]);

    register_rest_route('madecc-connector/v1', '/menus', [
        'methods' => 'GET',
        'permission_callback' => 'madecc_connector_verify_request',
        'callback' => static function () {
            $menus = wp_get_nav_menus();
            $out = [];
            foreach ($menus as $m) {
                $menu_items = wp_get_nav_menu_items($m->term_id) ?: [];
                $out[] = [
                    'id' => (string)$m->term_id,
                    'title' => $m->name,
                    'slug' => $m->slug,
                    'item_count' => count($menu_items),
                    'status' => 'active',
                ];
            }
            return new WP_REST_Response(['ok' => true, 'menus' => $out], 200);
        },
    ]);

    register_rest_route('madecc-connector/v1', '/content', [
        'methods' => 'GET',
        'permission_callback' => 'madecc_connector_verify_request',
        'callback' => static function (WP_REST_Request $request) {
            $post_type = $request->get_param('post_type') === 'post' ? 'post' : 'page';
            $page      = max(1, min(100, (int)($request->get_param('page') ?: 1)));
            $per_page  = max(1, min(50, (int)($request->get_param('per_page') ?: 15)));
            $search    = sanitize_text_field((string)($request->get_param('search') ?: ''));
            $query     = new WP_Query([
                'post_type'      => $post_type,
                'post_status'    => ['publish', 'draft', 'pending', 'private'],
                'posts_per_page' => $per_page,
                'paged'          => $page,
                's'              => $search,
                'orderby'        => 'modified',
                'order'          => 'DESC',
            ]);
            $items = [];
            foreach ($query->posts as $p) {
                $items[] = [
                    'id'          => (string)$p->ID,
                    'title'       => (string)$p->post_title,
                    'slug'        => (string)$p->post_name,
                    'status'      => (string)$p->post_status,
                    'url'         => (string)get_permalink($p->ID),
                    'modified'    => (string)$p->post_modified_gmt,
                    'contentHash' => substr(hash('sha256', (string)$p->post_content), 0, 32),
                ];
            }
            return new WP_REST_Response([
                'ok'    => true,
                'total' => (int)$query->found_posts,
                'items' => $items,
            ], 200);
        },
    ]);

    register_rest_route('madecc-connector/v1', '/sync-push', [
        'methods' => 'POST',
        'permission_callback' => 'madecc_connector_verify_request',
        'callback' => static function (WP_REST_Request $request) {
            $slug          = sanitize_title((string)$request->get_param('slug'));
            $title         = sanitize_text_field((string)$request->get_param('title'));
            $status        = $request->get_param('status') === 'publish' ? 'publish' : 'draft';
            $type          = $request->get_param('post_type') === 'post' ? 'post' : 'page';
            $content       = wp_kses_post((string)$request->get_param('content'));
            $excerpt       = sanitize_textarea_field((string)$request->get_param('excerpt'));
            $expected_hash = trim((string)($request->get_param('expected_remote_hash') ?: ''));

            if ($slug === '' || $title === '') {
                return new WP_REST_Response(['ok' => false, 'message' => 'slug and title are required.'], 400);
            }

            $existing = get_page_by_path($slug, OBJECT, $type);
            if ($existing && $expected_hash !== '') {
                $current_hash = substr(hash('sha256', (string)$existing->post_content), 0, 32);
                if (!hash_equals($current_hash, $expected_hash)) {
                    return new WP_REST_Response([
                        'ok'              => false,
                        'conflict'        => true,
                        'remote_id'       => (string)$existing->ID,
                        'remote_url'      => (string)get_permalink($existing->ID),
                        'remote_hash'     => $current_hash,
                        'remote_snapshot' => [
                            'id'       => (int)$existing->ID,
                            'slug'     => (string)$existing->post_name,
                            'title'    => (string)$existing->post_title,
                            'status'   => (string)$existing->post_status,
                            'modified' => (string)$existing->post_modified_gmt,
                        ],
                    ], 409);
                }
            }

            $post_arr = [
                'post_type'    => $type,
                'post_name'    => $slug,
                'post_title'   => $title,
                'post_status'  => $status,
                'post_content' => $content,
                'post_excerpt' => $excerpt,
            ];
            if ($existing) {
                $post_arr['ID'] = $existing->ID;
                $post_id = wp_update_post($post_arr, true);
            } else {
                $post_id = wp_insert_post($post_arr, true);
            }

            if (is_wp_error($post_id)) {
                return new WP_REST_Response(['ok' => false, 'message' => $post_id->get_error_message()], 500);
            }
            $saved_post = get_post($post_id);
            return new WP_REST_Response([
                'ok'          => true,
                'id'          => (int)$post_id,
                'link'        => get_permalink($post_id),
                'status'      => get_post_status($post_id),
                'remote_hash' => substr(hash('sha256', $saved_post ? (string)$saved_post->post_content : $content), 0, 32),
            ], 200);
        },
    ]);
});
`;
}

function getBlockInlineStyle(block: VisualBuilderBlock): string {
  const s = block.style;
  if (!s) return '';
  const parts: string[] = [];
  if (s.backgroundColor) {
    const bg = sanitizeHexColor(s.backgroundColor, '');
    if (bg) parts.push(`background:${bg}`);
  }
  if (s.textColor) {
    const fg = sanitizeHexColor(s.textColor, '');
    if (fg) parts.push(`color:${fg}`);
  }
  if (s.paddingY === 'compact') parts.push('padding-top:32px;padding-bottom:32px');
  else if (s.paddingY === 'spacious') parts.push('padding-top:96px;padding-bottom:96px');
  if (s.fontScale === 'sm') parts.push('font-size:0.92rem');
  else if (s.fontScale === 'lg') parts.push('font-size:1.1rem');
  return parts.length > 0 ? ` style="${escapeHtml(parts.join(';'))}"` : '';
}

function getBlockClasses(block: VisualBuilderBlock, base = 'mdcc-section'): string {
  const classes = [base];
  if (block.alignment === 'center') classes.push('is-centered');
  if (block.style?.mobileHidden) classes.push('mdcc-hide-mobile');
  if (block.style?.maxWidth === 'narrow') classes.push('mdcc-width-narrow');
  else if (block.style?.maxWidth === 'wide') classes.push('mdcc-width-wide');
  return classes.join(' ');
}

function renderBlockHtml(block: VisualBuilderBlock): string {
  const alignClass = block.alignment === 'center' ? ' is-centered' : '';
  const sectionClass = getBlockClasses(block);
  const inlineStyle = getBlockInlineStyle(block);
  const eyebrow = block.eyebrow ? `<p class="mdcc-eyebrow">${escapeHtml(block.eyebrow)}</p>` : '';
  const heading = escapeHtml(block.heading || '');
  const subheading = block.subheading ? `<p class="mdcc-lead">${escapeHtml(block.subheading)}</p>` : '';
  const body = block.body
    ? block.body
        .split(/\n{2,}/)
        .map((p) => p.trim())
        .filter(Boolean)
        .map((p) => `<p class="mdcc-body">${escapeHtml(p).replace(/\n/g, '<br />')}</p>`)
        .join('')
    : '';
  const ctaPrimary = block.ctaLabel
    ? `<a class="mdcc-btn mdcc-btn-primary" href="${escapeHtml(sanitizeHrefUrl(block.ctaUrl, '#contact'))}">${escapeHtml(block.ctaLabel)}</a>`
    : '';
  const ctaSecondary = block.secondaryCtaLabel
    ? `<a class="mdcc-btn mdcc-btn-ghost" href="${escapeHtml(sanitizeHrefUrl(block.secondaryCtaUrl, '#'))}">${escapeHtml(block.secondaryCtaLabel)}</a>`
    : '';
  const actions = ctaPrimary || ctaSecondary ? `<div class="mdcc-actions">${ctaPrimary}${ctaSecondary}</div>` : '';
  const safeImg = sanitizeImageUrl(block.imageUrl);
  const imgTag = safeImg
    ? `<figure class="mdcc-media"><img src="${escapeHtml(safeImg)}" alt="${escapeHtml(block.imageAlt || block.heading || '')}" loading="lazy" /></figure>`
    : '';
  const items = Array.isArray(block.items) ? block.items : [];
  const customCols = block.style?.desktopColumns;
  const gridColsClass = customCols === 1 ? 'mdcc-grid-1' : customCols === 2 ? 'mdcc-grid-2' : customCols === 4 ? 'mdcc-grid-4' : 'mdcc-grid-3';

  switch (block.type) {
    case 'hero':
      return `<section class="${getBlockClasses(block, 'mdcc-section mdcc-hero')}"${inlineStyle}>
  <div class="mdcc-container">
    ${eyebrow}
    <h1 class="mdcc-h1">${heading}</h1>
    ${subheading}
    ${body}
    ${actions}
    ${imgTag}
  </div>
</section>`;

    case 'metrics':
      return `<section class="${getBlockClasses(block, 'mdcc-section mdcc-metrics')}"${inlineStyle}>
  <div class="mdcc-container">
    ${eyebrow}
    ${heading ? `<h2 class="mdcc-h2">${heading}</h2>` : ''}
    <div class="mdcc-grid ${customCols ? gridColsClass : 'mdcc-grid-4'}">
      ${items
        .map(
          (it) => `<div class="mdcc-stat">
        <div class="mdcc-stat-val">${escapeHtml(it.value || it.title)}</div>
        <div class="mdcc-stat-label">${escapeHtml(it.title)}</div>
        ${it.description ? `<p class="mdcc-muted">${escapeHtml(it.description)}</p>` : ''}
      </div>`
        )
        .join('')}
    </div>
  </div>
</section>`;

    case 'features':
      return `<section class="${sectionClass}"${inlineStyle}>
  <div class="mdcc-container${alignClass}">
    ${eyebrow}
    <h2 class="mdcc-h2">${heading}</h2>
    ${subheading}
    <div class="mdcc-grid ${gridColsClass}">
      ${items
        .map(
          (it) => `<article class="mdcc-card">
        <h3 class="mdcc-h3">${escapeHtml(it.title)}</h3>
        <p class="mdcc-muted">${escapeHtml(it.description)}</p>
      </article>`
        )
        .join('')}
    </div>
  </div>
</section>`;

    case 'split_media':
      return `<section class="${sectionClass}"${inlineStyle}>
  <div class="mdcc-container mdcc-split">
    <div>
      ${eyebrow}
      <h2 class="mdcc-h2">${heading}</h2>
      ${subheading}
      ${body}
      ${actions}
    </div>
    <div>${imgTag || '<div class="mdcc-media-placeholder" aria-hidden="true"></div>'}</div>
  </div>
</section>`;

    case 'pricing':
      return `<section class="${sectionClass}"${inlineStyle}>
  <div class="mdcc-container${alignClass}">
    ${eyebrow}
    <h2 class="mdcc-h2">${heading}</h2>
    ${subheading}
    <div class="mdcc-grid ${gridColsClass}">
      ${items
        .map(
          (it) => `<article class="mdcc-card${it.highlight ? ' is-featured' : ''}">
        <h3 class="mdcc-h3">${escapeHtml(it.title)}</h3>
        <div class="mdcc-price">${escapeHtml(it.value || '')}</div>
        <p class="mdcc-muted">${escapeHtml(it.description)}</p>
      </article>`
        )
        .join('')}
    </div>
  </div>
</section>`;

    case 'faq':
      return `<section class="${sectionClass}"${inlineStyle}>
  <div class="mdcc-container mdcc-narrow">
    ${eyebrow}
    <h2 class="mdcc-h2">${heading}</h2>
    ${subheading}
    <div class="mdcc-faq">
      ${items
        .map(
          (it) => `<details class="mdcc-faq-item">
        <summary>${escapeHtml(it.title)}</summary>
        <p class="mdcc-muted">${escapeHtml(it.description)}</p>
      </details>`
        )
        .join('')}
    </div>
  </div>
</section>`;

    case 'cta':
      return `<section class="${getBlockClasses(block, 'mdcc-section mdcc-cta')}"${inlineStyle}>
  <div class="mdcc-container mdcc-cta-box">
    ${eyebrow}
    <h2 class="mdcc-h2">${heading}</h2>
    ${subheading}
    ${body}
    ${actions}
  </div>
</section>`;

    case 'contact':
      return `<section class="${sectionClass}" id="contact"${inlineStyle}>
  <div class="mdcc-container mdcc-narrow">
    ${eyebrow}
    <h2 class="mdcc-h2">${heading}</h2>
    ${subheading}
    ${body}
    <div class="mdcc-grid mdcc-grid-2">
      ${items
        .map(
          (it) => `<div class="mdcc-card">
        <div class="mdcc-stat-label">${escapeHtml(it.title)}</div>
        <div class="mdcc-body">${escapeHtml(it.value || it.description)}</div>
      </div>`
        )
        .join('')}
    </div>
    ${actions}
  </div>
</section>`;

    case 'editorial':
    default:
      return `<section class="${sectionClass}"${inlineStyle}>
  <div class="mdcc-container mdcc-narrow${alignClass}">
    ${eyebrow}
    <h2 class="mdcc-h2">${heading}</h2>
    ${subheading}
    ${body}
    ${actions}
  </div>
</section>`;
  }
}

export function renderWordPressGutenbergBlocks(blocks: VisualBuilderBlock[]): string {
  return (blocks || [])
    .map((block) => {
      const h = escapeHtml(block.heading || '');
      const sub = block.subheading ? `\n<!-- wp:paragraph -->\n<p>${escapeHtml(block.subheading)}</p>\n<!-- /wp:paragraph -->` : '';
      const body = block.body ? `\n<!-- wp:paragraph -->\n<p>${escapeHtml(block.body).replace(/\n/g, '<br />')}</p>\n<!-- /wp:paragraph -->` : '';
      const safeImg = sanitizeImageUrl(block.imageUrl);
      const img = safeImg
        ? `\n<!-- wp:image -->\n<figure class="wp-block-image"><img src="${escapeHtml(safeImg)}" alt="${escapeHtml(block.imageAlt || block.heading || '')}"/></figure>\n<!-- /wp:image -->`
        : '';
      const buttons: string[] = [];
      if (block.ctaLabel) {
        buttons.push(`<!-- wp:button -->\n<div class="wp-block-button"><a class="wp-block-button__link wp-element-button" href="${escapeHtml(sanitizeHrefUrl(block.ctaUrl, '#'))}">${escapeHtml(block.ctaLabel)}</a></div>\n<!-- /wp:button -->`);
      }
      if (block.secondaryCtaLabel) {
        buttons.push(`<!-- wp:button {"className":"is-style-outline"} -->\n<div class="wp-block-button is-style-outline"><a class="wp-block-button__link wp-element-button" href="${escapeHtml(sanitizeHrefUrl(block.secondaryCtaUrl, '#'))}">${escapeHtml(block.secondaryCtaLabel)}</a></div>\n<!-- /wp:button -->`);
      }
      const btn = buttons.length > 0
        ? `\n<!-- wp:buttons -->\n<div class="wp-block-buttons">${buttons.join('')}</div>\n<!-- /wp:buttons -->`
        : '';
      const itemsHtml = Array.isArray(block.items) && block.items.length > 0
        ? `\n<!-- wp:columns -->\n<div class="wp-block-columns">${block.items
            .map(
              (it) => `<!-- wp:column --><div class="wp-block-column"><!-- wp:heading {"level":3} --><h3>${escapeHtml(it.title)}${it.value ? ` — ${escapeHtml(it.value)}` : ''}</h3><!-- /wp:heading --><!-- wp:paragraph --><p>${escapeHtml(it.description)}</p><!-- /wp:paragraph --></div><!-- /wp:column -->`
            )
            .join('')}</div>\n<!-- /wp:columns -->`
        : '';
      const level = block.type === 'hero' ? 1 : 2;
      const tag = level === 1 ? 'h1' : 'h2';
      return `<!-- wp:group {"layout":{"type":"constrained"}} -->\n<div class="wp-block-group"><!-- wp:heading {"level":${level}} -->\n<${tag}>${h}</${tag}>\n<!-- /wp:heading -->${sub}${body}${img}${itemsHtml}${btn}</div>\n<!-- /wp:group -->`;
    })
    .join('\n\n');
}

export function exportBuilderSiteArtifact(
  site: {
    name: string;
    slug: string;
    description?: string;
    themeTokens: Partial<VisualBuilderThemeTokens>;
    blocks: VisualBuilderBlock[];
    seo: Partial<VisualBuilderSeo>;
    headerConfig?: Partial<VisualBuilderHeaderConfig>;
    footerConfig?: Partial<VisualBuilderFooterConfig>;
    navigationMenu?: VisualBuilderNavItem[];
  },
  format: 'html' | 'php' | 'wordpress_gutenberg' | 'sync_package'
): {
  filename: string;
  mimeType: string;
  content: string;
  contentHash: string;
  byteLength: number;
} {
  const safeSlug = String(site.slug || 'madecc-page')
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '') || 'madecc-page';

  const isDark = site.themeTokens?.surfaceMode === 'dark';
  const accent = sanitizeHexColor(site.themeTokens?.accentColor, '#F59E0B');
  const brandName = escapeHtml(site.themeTokens?.brandName || site.name || 'MADECC GROUP');
  const metaTitle = escapeHtml(site.seo?.metaTitle || site.name || 'MADECC GROUP');
  const metaDesc = escapeHtml(site.seo?.metaDescription || site.description || '');
  const lang = /^[a-z]{2}(-[A-Za-z]{2})?$/.test(String(site.seo?.language || '')) ? String(site.seo?.language) : 'en';
  const radiusPx = site.themeTokens?.radius === 'sharp' ? '4px' : site.themeTokens?.radius === 'soft' ? '16px' : '10px';
  const canonicalUrl = site.seo?.canonicalUrl ? sanitizeHrefUrl(site.seo.canonicalUrl, '') : '';
  const canonicalTag = canonicalUrl && /^https?:\/\//i.test(canonicalUrl)
    ? `\n  <link rel="canonical" href="${escapeHtml(canonicalUrl)}" />`
    : '';

  const navItems = Array.isArray(site.navigationMenu) ? site.navigationMenu.slice(0, 12) : [];
  const navHtml = navItems.length > 0
    ? `<nav class="mdcc-nav" aria-label="Primary">${navItems
        .map((n) => `<a href="${escapeHtml(sanitizeHrefUrl(n.href, '#'))}"${n.openInNewTab ? ' target="_blank" rel="noopener noreferrer"' : ''}>${escapeHtml(n.label)}</a>`)
        .join('')}</nav>`
    : '';
  const headerCtaHtml = site.headerConfig?.ctaLabel
    ? `<a class="mdcc-btn mdcc-btn-primary mdcc-btn-sm" href="${escapeHtml(sanitizeHrefUrl(site.headerConfig.ctaUrl, '#contact'))}">${escapeHtml(site.headerConfig.ctaLabel)}</a>`
    : '';
  const stickyHeaderClass = site.headerConfig?.sticky ? ' mdcc-header-sticky' : '';
  const footerTagline = site.footerConfig?.tagline ? `<p class="mdcc-muted">${escapeHtml(site.footerConfig.tagline)}</p>` : '';
  const footerCopyright = site.footerConfig?.copyrightText
    ? escapeHtml(site.footerConfig.copyrightText)
    : `&copy; ${new Date().getFullYear()} ${brandName}. Published via MADECC Visual Site Builder.`;
  const footerContactBits = [site.footerConfig?.contactEmail, site.footerConfig?.contactPhone, site.footerConfig?.address]
    .filter(Boolean)
    .map((x) => `<span>${escapeHtml(x)}</span>`)
    .join(' &middot; ');

  const blocks = Array.isArray(site.blocks) ? site.blocks : [];
  const bodyHtml = blocks.map(renderBlockHtml).join('\n');

  const fullHtml = `<!DOCTYPE html>
<html lang="${escapeHtml(lang)}">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${metaTitle}</title>
  <meta name="description" content="${metaDesc}" />${canonicalTag}
  <style>
    :root {
      --bg: ${isDark ? '#0B1120' : '#F8FAFC'};
      --surface: ${isDark ? '#111827' : '#FFFFFF'};
      --border: ${isDark ? 'rgba(148, 163, 184, 0.2)' : '#E2E8F0'};
      --text: ${isDark ? '#F1F5F9' : '#0F172A'};
      --muted: ${isDark ? '#94A3B8' : '#475569'};
      --accent: ${accent};
      --accent-ink: ${isDark ? '#0B1120' : '#0F172A'};
      --radius: ${radiusPx};
    }
    *, *::before, *::after { box-sizing: border-box; }
    body { margin: 0; font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: var(--bg); color: var(--text); line-height: 1.6; -webkit-font-smoothing: antialiased; }
    img { max-width: 100%; height: auto; display: block; border-radius: var(--radius); }
    .mdcc-header { border-bottom: 1px solid var(--border); padding: 16px 0; background: var(--surface); }
    .mdcc-header-sticky { position: sticky; top: 0; z-index: 40; backdrop-filter: blur(8px); }
    .mdcc-header-row { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 16px; }
    .mdcc-nav { display: flex; flex-wrap: wrap; align-items: center; gap: 18px; }
    .mdcc-nav a { color: var(--text); text-decoration: none; font-size: 0.9rem; font-weight: 500; opacity: 0.9; }
    .mdcc-nav a:hover { color: var(--accent); opacity: 1; }
    .mdcc-footer { border-top: 1px solid var(--border); padding: 32px 0; color: var(--muted); font-size: 0.875rem; }
    .mdcc-footer-row { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 16px; align-items: center; }
    .mdcc-container { width: min(1120px, 92%); margin: 0 auto; }
    .mdcc-narrow { width: min(760px, 92%); }
    .mdcc-width-narrow .mdcc-container { width: min(760px, 92%); }
    .mdcc-width-wide .mdcc-container { width: min(1320px, 94%); }
    .mdcc-brand { font-weight: 700; font-size: 1.05rem; letter-spacing: -0.01em; color: var(--text); text-decoration: none; }
    .mdcc-section { padding: 64px 0; border-bottom: 1px solid var(--border); }
    .mdcc-hero { padding: 88px 0; }
    .is-centered { text-align: center; }
    .is-centered .mdcc-actions { justify-content: center; }
    .mdcc-eyebrow { text-transform: uppercase; letter-spacing: 0.08em; font-size: 0.75rem; font-weight: 600; color: var(--accent); margin: 0 0 12px; }
    .mdcc-h1 { font-size: clamp(2rem, 4.5vw, 3.35rem); line-height: 1.1; letter-spacing: -0.03em; margin: 0 0 18px; }
    .mdcc-h2 { font-size: clamp(1.5rem, 3vw, 2.25rem); line-height: 1.2; letter-spacing: -0.02em; margin: 0 0 14px; }
    .mdcc-h3 { font-size: 1.1rem; line-height: 1.35; margin: 0 0 8px; }
    .mdcc-lead { font-size: 1.125rem; color: var(--muted); max-width: 65ch; margin: 0 0 22px; }
    .is-centered .mdcc-lead { margin-left: auto; margin-right: auto; }
    .mdcc-body { color: var(--text); margin: 0 0 14px; }
    .mdcc-muted { color: var(--muted); font-size: 0.95rem; margin: 0; }
    .mdcc-actions { display: flex; flex-wrap: wrap; gap: 12px; margin-top: 24px; }
    .mdcc-btn { display: inline-flex; align-items: center; padding: 11px 22px; border-radius: var(--radius); font-weight: 600; font-size: 0.95rem; text-decoration: none; border: 1px solid transparent; transition: opacity 0.15s ease; }
    .mdcc-btn-sm { padding: 8px 16px; font-size: 0.85rem; }
    .mdcc-btn:hover { opacity: 0.9; }
    .mdcc-btn-primary { background: var(--accent); color: var(--accent-ink); }
    .mdcc-btn-ghost { background: transparent; border-color: var(--border); color: var(--text); }
    .mdcc-grid { display: grid; gap: 20px; margin-top: 28px; }
    .mdcc-grid-1 { grid-template-columns: 1fr; }
    .mdcc-grid-2 { grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); }
    .mdcc-grid-3 { grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); }
    .mdcc-grid-4 { grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); }
    .mdcc-split { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 36px; align-items: center; }
    .mdcc-card { background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius); padding: 24px; text-align: left; }
    .mdcc-card.is-featured { border-color: var(--accent); }
    .mdcc-stat { padding: 18px 0; border-top: 1px solid var(--border); }
    .mdcc-stat-val { font-size: 2rem; font-weight: 700; letter-spacing: -0.02em; font-variant-numeric: tabular-nums; }
    .mdcc-stat-label { font-size: 0.875rem; font-weight: 600; color: var(--accent); margin-top: 4px; }
    .mdcc-price { font-size: 1.75rem; font-weight: 700; margin: 10px 0; font-variant-numeric: tabular-nums; }
    .mdcc-cta-box { background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius); padding: 44px 32px; }
    .mdcc-faq { display: grid; gap: 12px; margin-top: 24px; }
    .mdcc-faq-item { background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius); padding: 16px 20px; }
    .mdcc-faq-item summary { cursor: pointer; font-weight: 600; }
    .mdcc-faq-item p { margin-top: 10px; }
    .mdcc-media { margin: 28px 0 0; }
    .mdcc-media-placeholder { min-height: 240px; border-radius: var(--radius); border: 1px dashed var(--border); background: var(--surface); }
    @media (max-width: 768px) {
      .mdcc-section { padding: 42px 0; }
      .mdcc-hero { padding: 56px 0; }
      .mdcc-hide-mobile { display: none !important; }
    }
  </style>
</head>
<body>
  <header class="mdcc-header${stickyHeaderClass}">
    <div class="mdcc-container mdcc-header-row">
      <a class="mdcc-brand" href="/">${brandName}</a>
      ${navHtml}
      ${headerCtaHtml}
    </div>
  </header>
  <main>
${bodyHtml}
  </main>
  <footer class="mdcc-footer">
    <div class="mdcc-container mdcc-footer-row">
      <div>
        <div>${footerCopyright}</div>
        ${footerTagline}
      </div>
      ${footerContactBits ? `<div>${footerContactBits}</div>` : ''}
    </div>
  </footer>
</body>
</html>
`;

  if (format === 'html') {
    return {
      filename: `${safeSlug}.html`,
      mimeType: 'text/html; charset=utf-8',
      content: fullHtml,
      contentHash: computeContentHash(fullHtml),
      byteLength: Buffer.byteLength(fullHtml, 'utf8'),
    };
  }

  if (format === 'php') {
    const phpContent = `<?php
/**
 * Standalone PHP Page Export — ${safeSlug}
 * Compatible with InfinityFree, cPanel, Plesk, and any PHP 7.4+ host.
 * Upload directly to htdocs/ or public_html/.
 */
header('Content-Type: text/html; charset=utf-8');
header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: strict-origin-when-cross-origin');
?>
${fullHtml}`;
    return {
      filename: `${safeSlug}.php`,
      mimeType: 'application/x-httpd-php; charset=utf-8',
      content: phpContent,
      contentHash: computeContentHash(phpContent),
      byteLength: Buffer.byteLength(phpContent, 'utf8'),
    };
  }

  if (format === 'wordpress_gutenberg') {
    const gutenbergMarkup = renderWordPressGutenbergBlocks(blocks);
    const payload = JSON.stringify(
      {
        format: 'madecc-wordpress-gutenberg-v1',
        exportedAt: new Date().toISOString(),
        wpRestPayload: {
          title: site.name,
          slug: safeSlug,
          status: 'draft',
          excerpt: site.seo?.metaDescription || site.description || '',
          content: gutenbergMarkup,
        },
        gutenbergMarkup,
      },
      null,
      2
    );
    return {
      filename: `${safeSlug}.wordpress.json`,
      mimeType: 'application/json; charset=utf-8',
      content: payload,
      contentHash: computeContentHash(payload),
      byteLength: Buffer.byteLength(payload, 'utf8'),
    };
  }

  const syncPkg = JSON.stringify(
    {
      package_format: 'madecc-portable-sync-v1',
      exported_at: new Date().toISOString(),
      source: 'MADECC GROUP Central Platform',
      pages: [
        {
          slug: safeSlug,
          title: site.name,
          status: 'draft',
          excerpt: site.seo?.metaDescription || site.description || '',
          seo: site.seo,
          theme_tokens: site.themeTokens,
          header_config: site.headerConfig || {},
          footer_config: site.footerConfig || {},
          navigation_menu: site.navigationMenu || [],
          blocks,
          html_content: fullHtml,
          gutenberg_content: renderWordPressGutenbergBlocks(blocks),
          content_hash: computeContentHash(fullHtml),
        },
      ],
    },
    null,
    2
  );
  return {
    filename: `${safeSlug}.sync-package.json`,
    mimeType: 'application/json; charset=utf-8',
    content: syncPkg,
    contentHash: computeContentHash(syncPkg),
    byteLength: Buffer.byteLength(syncPkg, 'utf8'),
  };
}

/**
 * Converts a Visual Builder site into structured MADECC CMS page payload
 * compatible with pageContentService.ts (page_contents table).
 */
export function builderSiteToCmsPayload(site: {
  name: string;
  slug: string;
  description?: string;
  blocks: VisualBuilderBlock[];
  seo: Partial<VisualBuilderSeo>;
}) {
  const blocks = Array.isArray(site.blocks) ? site.blocks : [];
  const heroBlock = blocks.find((b) => b.type === 'hero');
  const heroConfig = {
    eyebrow: heroBlock?.eyebrow || 'MADECC GROUP',
    title: heroBlock?.heading || site.name,
    subtitle: heroBlock?.subheading || site.description || '',
    description: heroBlock?.body || '',
    showHero: Boolean(heroBlock),
    showVideo: false,
    mediaType: 'image' as const,
    imageUrl: sanitizeImageUrl(heroBlock?.imageUrl) || 'https://images.unsplash.com/photo-1541888946425-d81bb19240f5?auto=format&fit=crop&w=1600&q=80',
    imageAlt: heroBlock?.imageAlt || site.name,
    videoSettings: {
      autoplay: false,
      muted: true,
      loop: false,
      playsInline: true,
      disableOnMobile: true,
      overlayOpacity: 65,
    },
    primaryCta: {
      text: heroBlock?.ctaLabel || 'Request a Free Quote',
      link: sanitizeHrefUrl(heroBlock?.ctaUrl, '/contact'),
      visible: Boolean(heroBlock?.ctaLabel),
    },
    secondaryCta: {
      text: heroBlock?.secondaryCtaLabel || 'Explore Projects',
      link: sanitizeHrefUrl(heroBlock?.secondaryCtaUrl, '/projects'),
      visible: Boolean(heroBlock?.secondaryCtaLabel),
    },
    tertiaryCta: { text: '', link: '/contact', visible: false },
    trustBadges: [],
  };

  const typeMap: Record<string, string> = {
    editorial: 'rich_text',
    features: 'services',
    metrics: 'stats',
    split_media: 'media_showcase',
    cta: 'cta',
    pricing: 'services',
    faq: 'faq',
    contact: 'custom',
  };

  const sections = blocks
    .filter((b) => b !== heroBlock)
    .map((block, index) => ({
      id: block.id || `builder-sec-${index + 1}`,
      type: typeMap[block.type] || 'custom',
      title: block.heading || site.name,
      subtitle: block.subheading || block.eyebrow || '',
      content: block.body || '',
      mediaUrl: sanitizeImageUrl(block.imageUrl) || null,
      mediaType: block.imageUrl ? ('image' as const) : undefined,
      imageAlt: block.imageAlt || block.heading || '',
      layout: block.type === 'split_media' ? ('split' as const) : ('grid' as const),
      enabled: true,
      displayOrder: index + 1,
      ctaText: block.ctaLabel || undefined,
      ctaLink: block.ctaUrl ? sanitizeHrefUrl(block.ctaUrl, '#') : undefined,
      data: {
        builderBlockType: block.type,
        alignment: block.alignment || 'left',
        style: block.style || {},
        items: Array.isArray(block.items) ? block.items : [],
      },
    }));

  const seo = {
    seoTitle: site.seo?.metaTitle || `${site.name} | MADECC GROUP`,
    metaDescription: site.seo?.metaDescription || site.description || '',
    canonicalUrl: site.seo?.canonicalUrl || '',
    robotsIndex: true,
    robotsFollow: true,
  };

  return {
    title: site.name,
    pageGroup: 'builder',
    heroConfig,
    sections,
    seo,
  };
}
