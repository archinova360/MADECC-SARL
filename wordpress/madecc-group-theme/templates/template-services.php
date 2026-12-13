<?php
/**
 * Template Name: MADECC - Services
 *
 * @package MADECC_Group
 */

get_header();
?>
<section class="mdcc-page-banner">
    <div class="mdcc-container">
        <p class="mdcc-eyebrow"><?php echo esc_html(madecc_t('sec_pillars_eyebrow')); ?></p>
        <h1 class="mdcc-h1"><?php the_title(); ?></h1>
    </div>
</section>
<section class="mdcc-section">
    <div class="mdcc-container">
        <div class="mdcc-editorial-content"><?php while (have_posts()) : the_post(); the_content(); endwhile; ?></div>
        <div class="mdcc-grid mdcc-grid-4">
            <article class="mdcc-card"><h2 class="mdcc-h3"><?php echo esc_html(madecc_t('pillar_1_title')); ?></h2><p class="mdcc-muted"><?php echo esc_html(madecc_t('pillar_1_desc')); ?></p></article>
            <article class="mdcc-card"><h2 class="mdcc-h3"><?php echo esc_html(madecc_t('pillar_2_title')); ?></h2><p class="mdcc-muted"><?php echo esc_html(madecc_t('pillar_2_desc')); ?></p></article>
            <article class="mdcc-card"><h2 class="mdcc-h3"><?php echo esc_html(madecc_t('pillar_3_title')); ?></h2><p class="mdcc-muted"><?php echo esc_html(madecc_t('pillar_3_desc')); ?></p></article>
            <article class="mdcc-card"><h2 class="mdcc-h3"><?php echo esc_html(madecc_t('pillar_4_title')); ?></h2><p class="mdcc-muted"><?php echo esc_html(madecc_t('pillar_4_desc')); ?></p></article>
        </div>
    </div>
</section>
<?php get_footer();
