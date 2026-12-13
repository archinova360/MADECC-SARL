<?php
/**
 * Single Post / Project Brief Template
 *
 * @package MADECC_Group
 */

get_header();
?>
<section class="mdcc-page-banner">
    <div class="mdcc-container">
        <p class="mdcc-eyebrow"><?php echo esc_html(get_the_date()); ?></p>
        <h1 class="mdcc-h1"><?php the_title(); ?></h1>
    </div>
</section>

<section class="mdcc-section">
    <div class="mdcc-container mdcc-single-layout">
        <article class="mdcc-editorial-content">
            <?php
            while (have_posts()) :
                the_post();
                if (has_post_thumbnail()) {
                    echo '<figure class="mdcc-featured-img">';
                    the_post_thumbnail('large');
                    echo '</figure>';
                }
                the_content();
            endwhile;
            ?>
        </article>
        <?php if (is_active_sidebar('madecc-sidebar')) : ?>
            <aside class="mdcc-sidebar">
                <?php dynamic_sidebar('madecc-sidebar'); ?>
            </aside>
        <?php endif; ?>
    </div>
</section>
<?php
get_footer();
