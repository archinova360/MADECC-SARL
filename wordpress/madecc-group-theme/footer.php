<?php
/**
 * Footer Template for MADECC GROUP
 *
 * @package MADECC_Group
 */

if (!defined('ABSPATH')) {
    exit;
}

$phone1  = get_theme_mod('madecc_phone_primary', '+237 671 063 511');
$phone2  = get_theme_mod('madecc_phone_secondary', '+237 683 316 486');
$email   = get_theme_mod('madecc_email', 'contact@madeccgroup.online');
$address = get_theme_mod('madecc_address', 'Mbankolo, Yaoundé, Centre Region, Cameroon');
?>
</main>

<footer class="mdcc-site-footer" role="contentinfo">
    <div class="mdcc-container mdcc-footer-grid">
        <div class="mdcc-footer-col">
            <h3 class="mdcc-footer-brand"><?php bloginfo('name'); ?></h3>
            <p class="mdcc-muted"><?php echo esc_html(get_theme_mod('madecc_tagline', madecc_t('tagline'))); ?></p>
            <p class="mdcc-muted mdcc-mt-sm">
                <strong><?php echo esc_html(madecc_t('hq_label')); ?>:</strong><br />
                <?php echo esc_html($address); ?>
            </p>
        </div>

        <div class="mdcc-footer-col">
            <h4 class="mdcc-footer-heading"><?php echo esc_html(madecc_t('nav_services')); ?></h4>
            <?php
            wp_nav_menu([
                'theme_location' => 'footer_cols',
                'menu_class'     => 'mdcc-footer-links',
                'container'      => false,
                'fallback_cb'    => static function (): void {
                    echo '<ul class="mdcc-footer-links">';
                    echo '<li><a href="' . esc_url(home_url('/construction-civil-engineering/')) . '">' . esc_html(madecc_t('pillar_1_title')) . '</a></li>';
                    echo '<li><a href="' . esc_url(home_url('/infrastructure/')) . '">' . esc_html(madecc_t('pillar_2_title')) . '</a></li>';
                    echo '<li><a href="' . esc_url(home_url('/real-estate/')) . '">' . esc_html(madecc_t('pillar_3_title')) . '</a></li>';
                    echo '<li><a href="' . esc_url(home_url('/technology/')) . '">' . esc_html(madecc_t('pillar_4_title')) . '</a></li>';
                    echo '</ul>';
                },
            ]);
            ?>
        </div>

        <div class="mdcc-footer-col">
            <h4 class="mdcc-footer-heading"><?php echo esc_html(madecc_t('nav_contact')); ?></h4>
            <ul class="mdcc-footer-links">
                <li><a href="tel:<?php echo esc_attr(preg_replace('/[^0-9+]/', '', $phone1)); ?>"><?php echo esc_html($phone1); ?></a></li>
                <li><a href="tel:<?php echo esc_attr(preg_replace('/[^0-9+]/', '', $phone2)); ?>"><?php echo esc_html($phone2); ?></a></li>
                <li><a href="mailto:<?php echo esc_attr($email); ?>"><?php echo esc_html($email); ?></a></li>
                <li><a href="<?php echo esc_url(home_url('/request-quote/')); ?>"><?php echo esc_html(madecc_t('nav_quote')); ?></a></li>
            </ul>
        </div>
    </div>

    <div class="mdcc-container mdcc-footer-bottom">
        <p>&copy; <?php echo esc_html(gmdate('Y')); ?> <?php echo esc_html(madecc_t('footer_rights')); ?></p>
        <?php
        wp_nav_menu([
            'theme_location' => 'footer_legal',
            'menu_class'     => 'mdcc-legal-links',
            'container'      => false,
            'fallback_cb'    => static function (): void {
                echo '<ul class="mdcc-legal-links">';
                echo '<li><a href="' . esc_url(home_url('/privacy-policy/')) . '">' . esc_html__('Privacy Policy', 'madecc-group') . '</a></li>';
                echo '<li><a href="' . esc_url(home_url('/terms-conditions/')) . '">' . esc_html__('Terms & Conditions', 'madecc-group') . '</a></li>';
                echo '</ul>';
            },
        ]);
        ?>
    </div>
</footer>

<?php wp_footer(); ?>
</body>
</html>
