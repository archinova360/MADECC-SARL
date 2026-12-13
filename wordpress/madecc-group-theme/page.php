<?php
/**
 * Standard Page Template
 *
 * @package MADECC_Group
 */

get_header();
?>
<section class="mdcc-page-banner">
    <div class="mdcc-container">
        <h1 class="mdcc-h1"><?php the_title(); ?></h1>
    </div>
</section>

<section class="mdcc-section">
    <div class="mdcc-container mdcc-editorial-content">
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
    </div>
</section>
<?php
get_footer();
