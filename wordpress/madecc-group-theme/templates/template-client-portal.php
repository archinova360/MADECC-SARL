<?php
/**
 * Template Name: MADECC - Client Portal Entry
 *
 * @package MADECC_Group
 */

get_header();
?>
<section class="mdcc-page-banner">
    <div class="mdcc-container">
        <p class="mdcc-eyebrow"><?php esc_html_e('MILESTONE REPORTING & COMPLIANCE', 'madecc-group'); ?></p>
        <h1 class="mdcc-h1"><?php the_title(); ?></h1>
    </div>
</section>
<section class="mdcc-section">
    <div class="mdcc-container mdcc-editorial-content">
        <?php while (have_posts()) : the_post(); the_content(); endwhile; ?>
        <?php
        if (shortcode_exists('madecc_client_portal')) {
            echo do_shortcode('[madecc_client_portal]');
        } else {
            $portal_url = get_theme_mod('madecc_portal_url', 'https://madeccgroup.online');
            echo '<p><a class="mdcc-btn mdcc-btn-gold" href="' . esc_url($portal_url) . '">' . esc_html(madecc_t('cta_portal')) . '</a></p>';
        }
        ?>
    </div>
</section>
<?php get_footer();
