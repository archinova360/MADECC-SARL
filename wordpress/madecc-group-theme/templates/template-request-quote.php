<?php
/**
 * Template Name: MADECC - Request a Quote & Cost Estimator
 *
 * @package MADECC_Group
 */

get_header();
?>
<section class="mdcc-page-banner">
    <div class="mdcc-container">
        <p class="mdcc-eyebrow"><?php esc_html_e('PRELIMINARY ENGINEERING ESTIMATE', 'madecc-group'); ?></p>
        <h1 class="mdcc-h1"><?php the_title(); ?></h1>
    </div>
</section>
<section class="mdcc-section">
    <div class="mdcc-container mdcc-editorial-content">
        <?php while (have_posts()) : the_post(); the_content(); endwhile; ?>
        <?php if (shortcode_exists('madecc_quote_request')) { echo do_shortcode('[madecc_quote_request]'); } ?>
        <?php if (shortcode_exists('madecc_budget_calculator')) { echo do_shortcode('[madecc_budget_calculator]'); } ?>
    </div>
</section>
<?php get_footer();
