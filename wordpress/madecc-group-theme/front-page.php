<?php
/**
 * Front Page Corporate Showcase Template
 *
 * @package MADECC_Group
 */

get_header();

$hero_img = get_theme_mod('madecc_hero_image', '');
?>

<section class="mdcc-hero-section">
    <div class="mdcc-container mdcc-hero-grid">
        <div class="mdcc-hero-copy">
            <p class="mdcc-eyebrow"><?php echo esc_html(madecc_t('hero_eyebrow')); ?></p>
            <h1 class="mdcc-h1"><?php echo esc_html(madecc_t('hero_title')); ?></h1>
            <p class="mdcc-lead"><?php echo esc_html(madecc_t('hero_subtitle')); ?></p>
            <div class="mdcc-actions">
                <a class="mdcc-btn mdcc-btn-gold" href="<?php echo esc_url(home_url('/request-quote/')); ?>">
                    <?php echo esc_html(madecc_t('cta_quote')); ?>
                </a>
                <a class="mdcc-btn mdcc-btn-outline" href="<?php echo esc_url(home_url('/client-portal/')); ?>">
                    <?php echo esc_html(madecc_t('cta_portal')); ?>
                </a>
            </div>
        </div>
        <div class="mdcc-hero-visual">
            <?php if ($hero_img) : ?>
                <img class="mdcc-hero-img" src="<?php echo esc_url($hero_img); ?>" alt="<?php echo esc_attr(get_bloginfo('name')); ?>" />
            <?php elseif (has_post_thumbnail()) : ?>
                <?php the_post_thumbnail('large', ['class' => 'mdcc-hero-img']); ?>
            <?php else : ?>
                <div class="mdcc-blueprint-panel">
                    <div class="mdcc-blueprint-badge">ONIGC · EUROCODE EN 1992 · CEM II 42.5</div>
                    <div class="mdcc-blueprint-metrics">
                        <div class="mdcc-metric-box">
                            <span class="mdcc-metric-val">10 Regions</span>
                            <span class="mdcc-metric-label">Cameroon Execution Coverage</span>
                        </div>
                        <div class="mdcc-metric-box">
                            <span class="mdcc-metric-val">FCFA / XAF</span>
                            <span class="mdcc-metric-label">Transparent Milestone BOQs</span>
                        </div>
                        <div class="mdcc-metric-box">
                            <span class="mdcc-metric-val">Turnkey</span>
                            <span class="mdcc-metric-label">Design, Build &amp; Commissioning</span>
                        </div>
                    </div>
                </div>
            <?php endif; ?>
        </div>
    </div>
</section>

<section class="mdcc-section">
    <div class="mdcc-container">
        <p class="mdcc-eyebrow"><?php echo esc_html(madecc_t('sec_pillars_eyebrow')); ?></p>
        <h2 class="mdcc-h2"><?php echo esc_html(madecc_t('sec_pillars_title')); ?></h2>
        <div class="mdcc-grid mdcc-grid-4">
            <article class="mdcc-card">
                <h3 class="mdcc-h3"><?php echo esc_html(madecc_t('pillar_1_title')); ?></h3>
                <p class="mdcc-muted"><?php echo esc_html(madecc_t('pillar_1_desc')); ?></p>
            </article>
            <article class="mdcc-card">
                <h3 class="mdcc-h3"><?php echo esc_html(madecc_t('pillar_2_title')); ?></h3>
                <p class="mdcc-muted"><?php echo esc_html(madecc_t('pillar_2_desc')); ?></p>
            </article>
            <article class="mdcc-card">
                <h3 class="mdcc-h3"><?php echo esc_html(madecc_t('pillar_3_title')); ?></h3>
                <p class="mdcc-muted"><?php echo esc_html(madecc_t('pillar_3_desc')); ?></p>
            </article>
            <article class="mdcc-card">
                <h3 class="mdcc-h3"><?php echo esc_html(madecc_t('pillar_4_title')); ?></h3>
                <p class="mdcc-muted"><?php echo esc_html(madecc_t('pillar_4_desc')); ?></p>
            </article>
        </div>
    </div>
</section>

<?php if (have_posts()) : ?>
<section class="mdcc-section mdcc-section-alt">
    <div class="mdcc-container mdcc-editorial-content">
        <?php while (have_posts()) : the_post(); ?>
            <?php the_content(); ?>
        <?php endwhile; ?>
    </div>
</section>
<?php endif; ?>

<?php if (shortcode_exists('madecc_projects')) : ?>
<section class="mdcc-section">
    <div class="mdcc-container">
        <?php echo do_shortcode('[madecc_projects limit="6"]'); ?>
    </div>
</section>
<?php endif; ?>

<?php
get_footer();
