<?php
/**
 * MADECC Centralized Neon Portal & Auth Bridge for WordPress
 *
 * Strictly delegates all staff, admin, and portal authentication to the configured
 * MADECC Enterprise Platform (Neon PostgreSQL). Does NOT create a second user database
 * or store MADECC passwords inside WordPress.
 */

if (!defined('ABSPATH')) {
    exit;
}

class MADECC_Portal_Auth_Bridge {
    public static function init(): void {
        add_shortcode('madecc_staff_portal_link', [__CLASS__, 'render_portal_link_shortcode']);
        add_shortcode('madecc_portal_login_url', [__CLASS__, 'render_login_url_shortcode']);
        add_action('init', [__CLASS__, 'maybe_redirect_portal_route']);
    }

    /**
     * Resolves the configured centralized MADECC platform base URL (no hardcoded single-domain lock).
     */
    public static function get_platform_base_url(): string {
        $configured = trim((string) get_option('madecc_core_api_base', ''));
        if ($configured !== '' && preg_match('#^https?://#i', $configured)) {
            return rtrim($configured, '/');
        }
        return 'https://madeccgroup.online';
    }

    /**
     * Optional convenience redirect if visitors open /madecc-portal on the WordPress site.
     */
    public static function maybe_redirect_portal_route(): void {
        if (is_admin() || wp_doing_ajax() || wp_doing_cron()) {
            return;
        }
        $uri = isset($_SERVER['REQUEST_URI']) ? (string) wp_unslash($_SERVER['REQUEST_URI']) : '';
        $path = trim((string) parse_url($uri, PHP_URL_PATH), '/');
        if ($path === 'madecc-portal' || $path === 'staff-login') {
            $target = self::get_platform_base_url() . '/login';
            wp_redirect(esc_url_raw($target), 302);
            exit;
        }
    }

    /**
     * Shortcode: [madecc_staff_portal_link portal="staff" label="Open Staff Portal" class="madecc-btn"]
     */
    public static function render_portal_link_shortcode($atts = []): string {
        $atts = shortcode_atts([
            'portal' => 'login',
            'label'  => __('Open MADECC Portal', 'madecc-core'),
            'class'  => 'button madecc-portal-link',
        ], $atts, 'madecc_staff_portal_link');

        $slug = sanitize_key((string) $atts['portal']);
        $base = self::get_platform_base_url();

        if ($slug === 'login' || $slug === '') {
            $href = $base . '/login';
        } elseif ($slug === 'admin' || $slug === 'enterprise-control') {
            $href = $base . '/enterprise-control';
        } elseif ($slug === 'client-portal') {
            $href = $base . '/client-portal';
        } else {
            $href = $base . '/portal/' . rawurlencode($slug);
        }

        return sprintf(
            '<a href="%s" class="%s" rel="noopener noreferrer">%s</a>',
            esc_url($href),
            esc_attr((string) $atts['class']),
            esc_html((string) $atts['label'])
        );
    }

    /**
     * Shortcode returning plain login URL: [madecc_portal_login_url]
     */
    public static function render_login_url_shortcode(): string {
        return esc_url(self::get_platform_base_url() . '/login');
    }
}
