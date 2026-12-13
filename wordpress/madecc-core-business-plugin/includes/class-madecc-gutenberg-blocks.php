<?php
/**
 * Dynamic Server-Rendered Gutenberg Blocks for MADECC GROUP
 *
 * @package MADECC_Core
 */

if (!defined('ABSPATH')) {
    exit;
}

class MADECC_Gutenberg_Blocks {
    public static function init(): void {
        add_filter('block_categories_all', [__CLASS__, 'register_category'], 10, 2);
        add_action('init', [__CLASS__, 'register_blocks']);
    }

    public static function register_category(array $categories): array {
        $categories[] = [
            'slug'  => 'madecc-engineering',
            'title' => __('MADECC Engineering & Business', 'madecc-core'),
        ];
        return $categories;
    }

    public static function register_blocks(): void {
        if (!function_exists('register_block_type')) {
            return;
        }
        register_block_type('madecc/projects-showcase', [
            'render_callback' => static function ($attributes): string {
                return MADECC_Shortcodes::render_projects(is_array($attributes) ? $attributes : []);
            },
        ]);
        register_block_type('madecc/budget-calculator', [
            'render_callback' => static function (): string {
                return MADECC_Shortcodes::render_budget_calculator();
            },
        ]);
        register_block_type('madecc/client-portal', [
            'render_callback' => static function (): string {
                return MADECC_Shortcodes::render_client_portal();
            },
        ]);
        register_block_type('madecc/quote-cta', [
            'render_callback' => static function (): string {
                return MADECC_Shortcodes::render_quote_request();
            },
        ]);
    }
}
