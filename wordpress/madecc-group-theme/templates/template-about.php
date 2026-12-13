<?php
/**
 * Template Name: MADECC - About Us
 *
 * @package MADECC_Group
 */

get_header();
?>
<section class="mdcc-page-banner">
    <div class="mdcc-container">
        <p class="mdcc-eyebrow"><?php echo esc_html(madecc_t('tagline')); ?></p>
        <h1 class="mdcc-h1"><?php the_title(); ?></h1>
    </div>
</section>
<section class="mdcc-section">
    <div class="mdcc-container mdcc-editorial-content">
        <?php while (have_posts()) : the_post(); the_content(); endwhile; ?>
        <div class="mdcc-grid mdcc-grid-3">
            <article class="mdcc-card">
                <h2 class="mdcc-h3"><?php esc_html_e('Engineering Precision', 'madecc-group'); ?></h2>
                <p class="mdcc-muted"><?php esc_html_e('All structural calculations, concrete mix designs, and earthwork specifications follow Eurocode and Cameroonian regulatory standards.', 'madecc-group'); ?></p>
            </article>
            <article class="mdcc-card">
                <h2 class="mdcc-h3"><?php esc_html_e('Milestone Governance', 'madecc-group'); ?></h2>
                <p class="mdcc-muted"><?php esc_html_e('Every client project integrates transparent BOQ tracking, certified site logs, and photographic milestone reporting.', 'madecc-group'); ?></p>
            </article>
            <article class="mdcc-card">
                <h2 class="mdcc-h3"><?php esc_html_e('National Execution', 'madecc-group'); ?></h2>
                <p class="mdcc-muted"><?php esc_html_e('Operating from Yaoundé and Douala with mobilization capacity across all ten regions of Cameroon and Central Africa.', 'madecc-group'); ?></p>
            </article>
        </div>
    </div>
</section>
<?php get_footer();
