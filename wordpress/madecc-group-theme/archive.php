<?php
/**
 * Archive & News Listing Template
 *
 * @package MADECC_Group
 */

get_header();
?>
<section class="mdcc-page-banner">
    <div class="mdcc-container">
        <p class="mdcc-eyebrow"><?php esc_html_e('DISPATCHES & UPDATES', 'madecc-group'); ?></p>
        <h1 class="mdcc-h1"><?php the_archive_title(); ?></h1>
    </div>
</section>

<section class="mdcc-section">
    <div class="mdcc-container">
        <?php if (have_posts()) : ?>
            <div class="mdcc-grid mdcc-grid-3">
                <?php while (have_posts()) : the_post(); ?>
                    <article class="mdcc-card">
                        <p class="mdcc-eyebrow"><?php echo esc_html(get_the_date()); ?></p>
                        <h2 class="mdcc-h3"><a href="<?php the_permalink(); ?>"><?php the_title(); ?></a></h2>
                        <div class="mdcc-muted"><?php the_excerpt(); ?></div>
                    </article>
                <?php endwhile; ?>
            </div>
            <div class="mdcc-pagination"><?php the_posts_pagination(); ?></div>
        <?php else : ?>
            <p class="mdcc-muted"><?php esc_html_e('No corporate dispatches published yet.', 'madecc-group'); ?></p>
        <?php endif; ?>
    </div>
</section>
<?php
get_footer();
