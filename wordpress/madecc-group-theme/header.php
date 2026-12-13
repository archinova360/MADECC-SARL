<?php
/**
 * Header Template for MADECC GROUP
 *
 * @package MADECC_Group
 */

if (!defined('ABSPATH')) {
    exit;
}

$lang = madecc_get_lang();
$tagline = get_theme_mod('madecc_tagline', madecc_t('tagline'));
$accent = sanitize_hex_color((string)get_theme_mod('madecc_accent_color', '#C9A24A')) ?: '#C9A24A';
$portal_url = get_theme_mod('madecc_portal_url', 'https://madeccgroup.online');
?><!DOCTYPE html>
<html <?php language_attributes(); ?> data-madecc-lang="<?php echo esc_attr($lang); ?>">
<head>
    <meta charset="<?php bloginfo('charset'); ?>" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <style>:root { --mdcc-gold: <?php echo esc_html($accent); ?>; }</style>
    <?php wp_head(); ?>
</head>
<body <?php body_class('mdcc-body-root'); ?>>
<?php wp_body_open(); ?>
<a class="mdcc-skip-link" href="#main-content"><?php esc_html_e('Skip to main content', 'madecc-group'); ?></a>

<header class="mdcc-site-header" role="banner">
    <div class="mdcc-container mdcc-header-inner">
        <div class="mdcc-brand-wrap">
            <?php if (has_custom_logo()) : ?>
                <div class="mdcc-custom-logo"><?php the_custom_logo(); ?></div>
            <?php endif; ?>
            <a class="mdcc-brand-text" href="<?php echo esc_url(home_url('/')); ?>">
                <span class="mdcc-brand-title"><?php bloginfo('name'); ?></span>
                <span class="mdcc-brand-sub"><?php echo esc_html($tagline); ?></span>
            </a>
        </div>

        <button class="mdcc-nav-toggle" type="button" aria-expanded="false" aria-controls="madecc-primary-nav">
            <span><?php esc_html_e('Menu', 'madecc-group'); ?></span>
        </button>

        <nav id="madecc-primary-nav" class="mdcc-primary-nav" aria-label="<?php esc_attr_e('Primary Navigation', 'madecc-group'); ?>">
            <?php
            wp_nav_menu([
                'theme_location' => 'primary',
                'menu_class'     => 'mdcc-nav-list',
                'container'      => false,
                'fallback_cb'    => 'madecc_default_nav_fallback',
            ]);
            ?>
            <div class="mdcc-header-actions">
                <div class="mdcc-lang-switch" role="group" aria-label="<?php esc_attr_e('Language Switcher', 'madecc-group'); ?>">
                    <a class="<?php echo $lang === 'en' ? 'is-active' : ''; ?>" href="<?php echo esc_url(add_query_arg('lang', 'en')); ?>">EN</a>
                    <a class="<?php echo $lang === 'fr' ? 'is-active' : ''; ?>" href="<?php echo esc_url(add_query_arg('lang', 'fr')); ?>">FR</a>
                </div>
                <a class="mdcc-btn mdcc-btn-gold mdcc-btn-sm" href="<?php echo esc_url($portal_url); ?>">
                    <?php echo esc_html(madecc_t('nav_portal')); ?>
                </a>
            </div>
        </nav>
    </div>
</header>

<main id="main-content" class="mdcc-main" tabindex="-1">
