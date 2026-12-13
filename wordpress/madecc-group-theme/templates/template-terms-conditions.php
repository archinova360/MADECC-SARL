<?php
/**
 * Template Name: MADECC - Terms & Conditions
 *
 * @package MADECC_Group
 */

get_header();
?>
<section class="mdcc-page-banner">
    <div class="mdcc-container">
        <p class="mdcc-eyebrow"><?php esc_html_e('LEGAL & COMPLIANCE', 'madecc-group'); ?></p>
        <h1 class="mdcc-h1"><?php the_title(); ?></h1>
    </div>
</section>
<section class="mdcc-section">
    <div class="mdcc-container mdcc-narrow mdcc-editorial-content">
        <?php while (have_posts()) : the_post(); the_content(); endwhile; ?>
    </div>
</section>
<?php get_footer();
