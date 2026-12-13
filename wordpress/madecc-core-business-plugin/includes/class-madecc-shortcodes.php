<?php
/**
 * Shortcodes for MADECC GROUP Engineering & Client Services
 *
 * @package MADECC_Core
 */

if (!defined('ABSPATH')) {
    exit;
}

class MADECC_Shortcodes {
    public static function init(): void {
        add_shortcode('madecc_projects', [__CLASS__, 'render_projects']);
        add_shortcode('madecc_budget_calculator', [__CLASS__, 'render_budget_calculator']);
        add_shortcode('madecc_client_portal', [__CLASS__, 'render_client_portal']);
        add_shortcode('madecc_quote_request', [__CLASS__, 'render_quote_request']);
        add_shortcode('madecc_contract_verify', [__CLASS__, 'render_contract_verify']);
        add_shortcode('madecc_builder_page', [__CLASS__, 'render_builder_page']);
    }

    public static function render_projects(array $atts = []): string {
        $atts = shortcode_atts(['limit' => 6, 'category' => ''], $atts, 'madecc_projects');
        $q = new WP_Query([
            'post_type'      => 'madecc_project',
            'post_status'    => 'publish',
            'posts_per_page' => max(1, min(18, (int)$atts['limit'])),
        ]);
        if (!$q->have_posts()) {
            return '<div class="mdcc-card"><p class="mdcc-muted">' . esc_html__('MADECC construction projects synced or created in WordPress will appear here.', 'madecc-core') . '</p></div>';
        }
        $out = '<div class="mdcc-grid mdcc-grid-3">';
        while ($q->have_posts()) {
            $q->the_post();
            $loc = (string)get_post_meta(get_the_ID(), '_madecc_location', true);
            $out .= '<article class="mdcc-card">';
            if (has_post_thumbnail()) {
                $out .= get_the_post_thumbnail(get_the_ID(), 'medium_large');
            }
            if ($loc !== '') {
                $out .= '<p class="mdcc-eyebrow">' . esc_html($loc) . '</p>';
            }
            $out .= '<h3 class="mdcc-h3"><a href="' . esc_url(get_permalink()) . '">' . esc_html(get_the_title()) . '</a></h3>';
            $out .= '<p class="mdcc-muted">' . esc_html(wp_strip_all_tags(get_the_excerpt())) . '</p>';
            $out .= '</article>';
        }
        wp_reset_postdata();
        $out .= '</div>';
        return $out;
    }

    public static function render_budget_calculator(): string {
        wp_enqueue_script('madecc-core-portal');
        $base = MADECC_Api_Client::get_base_url();
        return '<div class="mdcc-card madecc-calc-widget" data-platform="' . esc_attr($base) . '">
            <p class="mdcc-eyebrow">' . esc_html__('PRELIMINARY CAMEROON FCFA COST ESTIMATOR', 'madecc-core') . '</p>
            <h3 class="mdcc-h3">' . esc_html__('Estimate Construction Shell & Turnkey Scope', 'madecc-core') . '</h3>
            <div class="mdcc-grid mdcc-grid-3">
                <label><span>' . esc_html__('City / Region', 'madecc-core') . '</span>
                    <select class="mdcc-calc-city"><option value="1.05">Yaoundé</option><option value="1.08">Douala</option><option value="1.00">Bafoussam / West</option><option value="1.12">Garoua / North</option></select>
                </label>
                <label><span>' . esc_html__('Floor Area (m²)', 'madecc-core') . '</span>
                    <input type="number" class="mdcc-calc-area" min="40" max="15000" value="180" />
                </label>
                <label><span>' . esc_html__('Standard', 'madecc-core') . '</span>
                    <select class="mdcc-calc-tier"><option value="210000">Standard Structural</option><option value="275000" selected>Modern Turnkey</option><option value="365000">Luxury Villa / Commercial</option></select>
                </label>
            </div>
            <p class="mdcc-mt-sm"><strong>' . esc_html__('Indicative Range (XAF):', 'madecc-core') . '</strong> <span class="mdcc-calc-output">—</span></p>
            <p><a class="mdcc-btn mdcc-btn-gold mdcc-btn-sm" href="' . esc_url($base . '/?tab=budget-calculator') . '" target="_blank" rel="noopener">' . esc_html__('Open Full 7-Step Engineering Estimator', 'madecc-core') . '</a></p>
        </div>';
    }

    public static function render_client_portal(): string {
        $base = MADECC_Api_Client::get_base_url();
        return '<div class="mdcc-card">
            <p class="mdcc-eyebrow">' . esc_html__('CLIENT MILESTONE PORTAL', 'madecc-core') . '</p>
            <h3 class="mdcc-h3">' . esc_html__('Track Site Progress, Photos & Certified Invoices', 'madecc-core') . '</h3>
            <p class="mdcc-muted">' . esc_html__('Access real-time structural progress reports, BOQ milestones, and digitally sealed contracts.', 'madecc-core') . '</p>
            <p><a class="mdcc-btn mdcc-btn-gold" href="' . esc_url($base . '/?tab=client-portal') . '" target="_blank" rel="noopener">' . esc_html__('Launch MADECC Client Portal', 'madecc-core') . '</a></p>
        </div>';
    }

    public static function render_quote_request(): string {
        $base = MADECC_Api_Client::get_base_url();
        return '<div class="mdcc-card">
            <p class="mdcc-eyebrow">' . esc_html__('ENGINEERING QUOTATION DESK', 'madecc-core') . '</p>
            <h3 class="mdcc-h3">' . esc_html__('Submit Project Specifications', 'madecc-core') . '</h3>
            <p class="mdcc-muted">' . esc_html__('Direct submission to MADECC GROUP Engineering Directorate in Yaoundé & Douala.', 'madecc-core') . '</p>
            <p><a class="mdcc-btn mdcc-btn-gold" href="' . esc_url($base . '/?tab=contact') . '" target="_blank" rel="noopener">' . esc_html__('Submit Formal Engineering Enquiry', 'madecc-core') . '</a></p>
        </div>';
    }

    public static function render_contract_verify(): string {
        $base = MADECC_Api_Client::get_base_url();
        return '<div class="mdcc-card">
            <p class="mdcc-eyebrow">' . esc_html__('COMPLIANCE & QR VERIFICATION', 'madecc-core') . '</p>
            <h3 class="mdcc-h3">' . esc_html__('Verify Sealed Contract or Receipt Token', 'madecc-core') . '</h3>
            <form method="get" action="' . esc_url($base . '/') . '" target="_blank" rel="noopener" style="display:flex;gap:10px;flex-wrap:wrap;">
                <input type="text" name="verify" placeholder="CNT-... or REC-..." required style="padding:10px;min-width:240px;" />
                <button class="mdcc-btn mdcc-btn-gold mdcc-btn-sm" type="submit">' . esc_html__('Verify Seal', 'madecc-core') . '</button>
            </form>
        </div>';
    }

    public static function render_builder_page(array $atts = []): string {
        $atts = shortcode_atts(['slug' => ''], $atts, 'madecc_builder_page');
        $slug = sanitize_title((string)$atts['slug']);
        if ($slug === '') {
            return '';
        }
        $p = get_page_by_path($slug, OBJECT, 'page');
        if (!$p || $p->post_status !== 'publish') {
            return '';
        }
        return '<div class="madecc-builder-embed">' . wp_kses_post($p->post_content) . '</div>';
    }
}
