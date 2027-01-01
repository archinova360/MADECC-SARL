<?php
/**
 * Plugin Name: MADECC Core Business & Engineering Platform
 * Plugin URI:  https://madeccgroup.online
 * Description: Theme-independent enterprise connector, ERP bridge, HMAC-SHA256 Virtual Builder sync receiver, preliminary FCFA budget calculator, Gutenberg blocks, shortcodes, and 9-domain Admin console for MADECC GROUP.
 * Version:     1.0.0
 * Author:      MADECC GROUP Engineering & Digital Directorate
 * Author URI:  https://madeccgroup.online
 * Text Domain: madecc-core
 * Requires at least: 6.0
 * Requires PHP: 7.4
 * License:     GPLv2 or later
 */

if (!defined('ABSPATH')) {
    exit;
}

if (version_compare(PHP_VERSION, '7.4', '<')) {
    add_action('admin_notices', static function (): void {
        echo '<div class="notice notice-error"><p>' . esc_html__('MADECC Core Business Plugin requires PHP 7.4 or higher.', 'madecc-core') . '</p></div>';
    });
    return;
}

define('MADECC_CORE_VERSION', '1.0.0');
define('MADECC_CORE_FILE', __FILE__);
define('MADECC_CORE_DIR', plugin_dir_path(__FILE__));
define('MADECC_CORE_URL', plugin_dir_url(__FILE__));
define('MADECC_CORE_REPLAY_WINDOW', 300);

require_once MADECC_CORE_DIR . 'includes/class-madecc-api-client.php';
require_once MADECC_CORE_DIR . 'includes/class-madecc-rest-sync.php';
require_once MADECC_CORE_DIR . 'includes/class-madecc-admin-menus.php';
require_once MADECC_CORE_DIR . 'includes/class-madecc-shortcodes.php';
require_once MADECC_CORE_DIR . 'includes/class-madecc-gutenberg-blocks.php';
require_once MADECC_CORE_DIR . 'includes/class-madecc-portal-auth-bridge.php';

register_activation_hook(__FILE__, static function (): void {
    global $wpdb;
    $charset = $wpdb->get_charset_collate();
    $sync_table = $wpdb->prefix . 'madecc_sync_logs';

    require_once ABSPATH . 'wp-admin/includes/upgrade.php';
    $sql = "CREATE TABLE {$sync_table} (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        direction VARCHAR(16) NOT NULL DEFAULT 'inbound',
        domain VARCHAR(64) NOT NULL DEFAULT 'content',
        reference_id VARCHAR(128) NOT NULL DEFAULT '',
        status VARCHAR(32) NOT NULL DEFAULT 'ok',
        summary TEXT NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        KEY idx_domain (domain)
    ) {$charset};";
    dbDelta($sql);

    if (get_option('madecc_core_api_base') === false) {
        update_option('madecc_core_api_base', 'https://madeccgroup.online');
    }
    if (get_option('madecc_core_hmac_secret') === false) {
        update_option('madecc_core_hmac_secret', '');
    }

    madecc_core_register_post_types();
    flush_rewrite_rules();
});

register_deactivation_hook(__FILE__, static function (): void {
    flush_rewrite_rules();
});

function madecc_core_register_post_types(): void {
    register_post_type('madecc_project', [
        'labels' => [
            'name'          => __('MADECC Projects', 'madecc-core'),
            'singular_name' => __('MADECC Project', 'madecc-core'),
        ],
        'public'       => true,
        'show_in_rest' => true,
        'has_archive'  => true,
        'rewrite'      => ['slug' => 'projects'],
        'supports'     => ['title', 'editor', 'thumbnail', 'excerpt', 'custom-fields'],
        'menu_icon'    => 'dashicons-building',
    ]);
}
add_action('init', 'madecc_core_register_post_types');

function madecc_core_asset_version(string $relative_path): string {
    $full_path = MADECC_CORE_DIR . ltrim($relative_path, '/');
    if (file_exists($full_path)) {
        return MADECC_CORE_VERSION . '.' . (string)filemtime($full_path);
    }
    return MADECC_CORE_VERSION;
}

add_action('wp_enqueue_scripts', static function (): void {
    wp_register_script(
        'madecc-core-portal',
        MADECC_CORE_URL . 'assets/portal.js',
        [],
        madecc_core_asset_version('assets/portal.js'),
        true
    );
    wp_localize_script('madecc-core-portal', 'madeccCorePortal', [
        'restRoot'  => esc_url_raw(rest_url('madecc-core/v1/')),
        'nonce'     => wp_create_nonce('wp_rest'),
        'platform'  => esc_url_raw((string)get_option('madecc_core_api_base', 'https://madeccgroup.online')),
        'version'   => madecc_core_asset_version('assets/portal.js'),
    ]);
});

add_action('admin_enqueue_scripts', static function (string $hook): void {
    if (strpos($hook, 'madecc-core') !== false) {
        wp_enqueue_style(
            'madecc-core-admin',
            MADECC_CORE_URL . 'assets/admin.css',
            [],
            madecc_core_asset_version('assets/admin.css')
        );
    }
});

MADECC_Rest_Sync::init();
MADECC_Admin_Menus::init();
MADECC_Shortcodes::init();
MADECC_Gutenberg_Blocks::init();
MADECC_Portal_Auth_Bridge::init();
