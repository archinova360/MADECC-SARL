<?php
/**
 * 404 Not Found Template
 *
 * @package MADECC_Group
 */

get_header();
?>
<section class="mdcc-section">
    <div class="mdcc-container mdcc-narrow">
        <p class="mdcc-eyebrow">HTTP 404</p>
        <h1 class="mdcc-h1"><?php esc_html_e('Page Not Found', 'madecc-group'); ?></h1>
        <p class="mdcc-lead"><?php esc_html_e('The requested MADECC GROUP page or engineering document could not be located.', 'madecc-group'); ?></p>
        <div class="mdcc-actions">
            <a class="mdcc-btn mdcc-btn-gold" href="<?php echo esc_url(home_url('/')); ?>">
                <?php esc_html_e('Return to Homepage', 'madecc-group'); ?>
            </a>
        </div>
    </div>
</section>
<?php
get_footer();
