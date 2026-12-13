<?php
/**
 * Template Name: MADECC - Contact Us
 *
 * @package MADECC_Group
 */

get_header();
$phone1  = get_theme_mod('madecc_phone_primary', '+237 671 063 511');
$email   = get_theme_mod('madecc_email', 'contact@madeccgroup.online');
$address = get_theme_mod('madecc_address', 'Mbankolo, Yaoundé, Centre Region, Cameroon');
?>
<section class="mdcc-page-banner">
    <div class="mdcc-container">
        <p class="mdcc-eyebrow"><?php echo esc_html(madecc_t('nav_contact')); ?></p>
        <h1 class="mdcc-h1"><?php the_title(); ?></h1>
    </div>
</section>
<section class="mdcc-section">
    <div class="mdcc-container">
        <div class="mdcc-grid mdcc-grid-3">
            <div class="mdcc-card"><h2 class="mdcc-h3"><?php echo esc_html(madecc_t('hq_label')); ?></h2><p class="mdcc-muted"><?php echo esc_html($address); ?></p></div>
            <div class="mdcc-card"><h2 class="mdcc-h3"><?php esc_html_e('Phone & WhatsApp', 'madecc-group'); ?></h2><p class="mdcc-muted"><?php echo esc_html($phone1); ?></p></div>
            <div class="mdcc-card"><h2 class="mdcc-h3"><?php esc_html_e('Email Desk', 'madecc-group'); ?></h2><p class="mdcc-muted"><?php echo esc_html($email); ?></p></div>
        </div>
        <div class="mdcc-editorial-content mdcc-mt-sm">
            <?php while (have_posts()) : the_post(); the_content(); endwhile; ?>
        </div>
    </div>
</section>
<?php get_footer();
