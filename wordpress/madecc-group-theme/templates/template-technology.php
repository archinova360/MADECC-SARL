<?php
/**
 * Template Name: MADECC - Technology & Digital Engineering
 *
 * @package MADECC_Group
 */

get_header();
?>
<section class="mdcc-page-banner">
    <div class="mdcc-container">
        <p class="mdcc-eyebrow"><?php echo esc_html(madecc_t('pillar_4_title')); ?></p>
        <h1 class="mdcc-h1"><?php the_title(); ?></h1>
    </div>
</section>
<section class="mdcc-section">
    <div class="mdcc-container mdcc-editorial-content">
        <?php while (have_posts()) : the_post(); the_content(); endwhile; ?>
        <?php if (shortcode_exists('madecc_budget_calculator')) { echo do_shortcode('[madecc_budget_calculator]'); } ?>
    </div>
</section>
<?php get_footer();
