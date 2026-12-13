<?php
/**
 * Template Name: MADECC - News & Dispatches
 *
 * @package MADECC_Group
 */

get_header();
?>
<section class="mdcc-page-banner">
    <div class="mdcc-container">
        <p class="mdcc-eyebrow"><?php esc_html_e('FIELD DISPATCHES', 'madecc-group'); ?></p>
        <h1 class="mdcc-h1"><?php the_title(); ?></h1>
    </div>
</section>
<section class="mdcc-section">
    <div class="mdcc-container">
        <?php while (have_posts()) : the_post(); the_content(); endwhile; ?>
        <?php
        $news = new WP_Query(['post_type' => 'post', 'posts_per_page' => 9]);
        if ($news->have_posts()) :
            echo '<div class="mdcc-grid mdcc-grid-3">';
            while ($news->have_posts()) : $news->the_post();
                echo '<article class="mdcc-card">';
                echo '<p class="mdcc-eyebrow">' . esc_html(get_the_date()) . '</p>';
                echo '<h2 class="mdcc-h3"><a href="' . esc_url(get_permalink()) . '">' . esc_html(get_the_title()) . '</a></h2>';
                echo '<div class="mdcc-muted">' . wp_kses_post(get_the_excerpt()) . '</div>';
                echo '</article>';
            endwhile;
            echo '</div>';
            wp_reset_postdata();
        endif;
        ?>
    </div>
</section>
<?php get_footer();
