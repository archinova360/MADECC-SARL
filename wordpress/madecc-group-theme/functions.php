<?php
/**
 * MADECC GROUP Theme Setup & Presentation Hooks
 * Pure presentation layer — zero business or ERP logic inside the theme.
 *
 * @package MADECC_Group
 */

if (!defined('ABSPATH')) {
    exit;
}

define('MADECC_THEME_VERSION', '1.0.0');
define('MADECC_THEME_DIR', get_template_directory());
define('MADECC_THEME_URI', get_template_directory_uri());

require_once MADECC_THEME_DIR . '/inc/i18n.php';
require_once MADECC_THEME_DIR . '/inc/customizer.php';

add_action('after_setup_theme', static function (): void {
    load_theme_textdomain('madecc-group', MADECC_THEME_DIR . '/languages');
    add_theme_support('title-tag');
    add_theme_support('post-thumbnails');
    add_theme_support('custom-logo', [
        'height'      => 64,
        'width'       => 220,
        'flex-height' => true,
        'flex-width'  => true,
    ]);
    add_theme_support('html5', [
        'search-form',
        'comment-form',
        'comment-list',
        'gallery',
        'caption',
        'style',
        'script',
    ]);
    add_theme_support('align-wide');
    add_theme_support('responsive-embeds');
    add_theme_support('editor-styles');

    register_nav_menus([
        'primary'      => __('Primary Header Navigation', 'madecc-group'),
        'footer_cols'  => __('Footer Corporate Links', 'madecc-group'),
        'footer_legal' => __('Footer Legal Links', 'madecc-group'),
    ]);
});

add_action('widgets_init', static function (): void {
    register_sidebar([
        'name'          => __('Corporate Sidebar', 'madecc-group'),
        'id'            => 'madecc-sidebar',
        'description'   => __('Appears on news and standard editorial pages.', 'madecc-group'),
        'before_widget' => '<section id="%1$s" class="mdcc-widget %2$s">',
        'after_widget'  => '</section>',
        'before_title'  => '<h3 class="mdcc-widget-title">',
        'after_title'   => '</h3>',
    ]);
});

function madecc_theme_asset_version(string $relative_path): string {
    $full_path = MADECC_THEME_DIR . '/' . ltrim($relative_path, '/');
    if (file_exists($full_path)) {
        return MADECC_THEME_VERSION . '.' . (string)filemtime($full_path);
    }
    return MADECC_THEME_VERSION;
}

add_action('wp_enqueue_scripts', static function (): void {
    wp_enqueue_style(
        'madecc-theme-main',
        MADECC_THEME_URI . '/assets/css/madecc-theme.css',
        [],
        madecc_theme_asset_version('assets/css/madecc-theme.css')
    );
    wp_enqueue_script(
        'madecc-theme-js',
        MADECC_THEME_URI . '/assets/js/madecc-theme.js',
        [],
        madecc_theme_asset_version('assets/js/madecc-theme.js'),
        true
    );
    wp_localize_script('madecc-theme-js', 'madeccThemeConfig', [
        'lang'    => madecc_get_lang(),
        'homeUrl' => esc_url(home_url('/')),
        'version' => madecc_theme_asset_version('assets/js/madecc-theme.js'),
    ]);
});

function madecc_default_nav_fallback(): void {
    $items = [
        ['label' => madecc_t('nav_home'), 'url' => home_url('/')],
        ['label' => madecc_t('nav_about'), 'url' => home_url('/about/')],
        ['label' => madecc_t('nav_services'), 'url' => home_url('/services/')],
        ['label' => madecc_t('nav_infrastructure'), 'url' => home_url('/infrastructure/')],
        ['label' => madecc_t('nav_real_estate'), 'url' => home_url('/real-estate/')],
        ['label' => madecc_t('nav_quote'), 'url' => home_url('/request-quote/')],
        ['label' => madecc_t('nav_contact'), 'url' => home_url('/contact/')],
    ];
    echo '<ul class="mdcc-nav-list">';
    foreach ($items as $item) {
        echo '<li><a href="' . esc_url($item['url']) . '">' . esc_html($item['label']) . '</a></li>';
    }
    echo '</ul>';
}
