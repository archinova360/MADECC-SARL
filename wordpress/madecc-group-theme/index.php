<?php
/**
 * Fallback Index Template
 *
 * @package MADECC_Group
 */

get_header();
?>
<section class="mdcc-section">
    <div class="mdcc-container">
        <?php if (have_posts()) : ?>
            <div class="mdcc-grid mdcc-grid-3">
                <?php while (have_posts()) : the_post(); ?>
                    <article class="mdcc-card">
                        <h2 class="mdcc-h3"><a href="<?php the_permalink(); ?>"><?php the_title(); ?></a></h2>
                        <div class="mdcc-muted"><?php the_excerpt(); ?></div>
                    </article>
                <?php endwhile; ?>
            </div>
            <div class="mdcc-pagination"><?php the_posts_pagination(); ?></div>
        <?php else : ?>
            <p class="mdcc-muted"><?php esc_html_e('No content available.', 'madecc-group'); ?></p>
        <?php endif; ?>
    </div>
</section>
<?php
get_footer();
