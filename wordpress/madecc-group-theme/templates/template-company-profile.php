<?php
/**
 * Template Name: MADECC - Company Profile
 *
 * @package MADECC_Group
 */

get_header();
?>
<section class="mdcc-page-banner">
    <div class="mdcc-container">
        <p class="mdcc-eyebrow"><?php esc_html_e('CORPORATE PROFILE · MADECC GROUP S.A.R.L.', 'madecc-group'); ?></p>
        <h1 class="mdcc-h1"><?php the_title(); ?></h1>
    </div>
</section>
<section class="mdcc-section">
    <div class="mdcc-container">
        <div class="mdcc-editorial-content"><?php while (have_posts()) : the_post(); the_content(); endwhile; ?></div>
        <div class="mdcc-grid mdcc-grid-2">
            <div class="mdcc-card">
                <h2 class="mdcc-h3"><?php esc_html_e('Registered Identity', 'madecc-group'); ?></h2>
                <p class="mdcc-muted">MADECC GROUP S.A.R.L. — Yaoundé (Mbankolo) &amp; Douala, Republic of Cameroon.</p>
            </div>
            <div class="mdcc-card">
                <h2 class="mdcc-h3"><?php esc_html_e('Core Mandates', 'madecc-group'); ?></h2>
                <p class="mdcc-muted"><?php esc_html_e('Turnkey building construction, civil works, drainage & road engineering, real estate development, and construction digital transformation.', 'madecc-group'); ?></p>
            </div>
        </div>
    </div>
</section>
<?php get_footer();
