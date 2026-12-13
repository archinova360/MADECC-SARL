<?php
/**
 * WordPress Admin Console & 9 Business Domain Panels
 *
 * @package MADECC_Core
 */

if (!defined('ABSPATH')) {
    exit;
}

class MADECC_Admin_Menus {
    public static function init(): void {
        add_action('admin_menu', [__CLASS__, 'register_menus']);
        add_action('admin_post_madecc_save_settings', [__CLASS__, 'handle_save_settings']);
    }

    public static function register_menus(): void {
        add_menu_page(
            __('MADECC Business', 'madecc-core'),
            __('MADECC Business', 'madecc-core'),
            'manage_options',
            'madecc-core',
            [__CLASS__, 'render_dashboard'],
            'dashicons-hammer',
            26
        );

        $subpages = [
            'madecc-core-projects'     => __('Projects & Portfolio', 'madecc-core'),
            'madecc-core-boqs'         => __('BOQ & Estimation', 'madecc-core'),
            'madecc-core-clients'      => __('Clients & Contracts', 'madecc-core'),
            'madecc-core-leads'        => __('Budget Leads & Quotes', 'madecc-core'),
            'madecc-core-tenders'      => __('Tenders & Subcontractors', 'madecc-core'),
            'madecc-core-marketplace'  => __('Marketplace & Publications', 'madecc-core'),
            'madecc-core-builder'      => __('Virtual Builder Pages', 'madecc-core'),
            'madecc-core-logs'         => __('Sync & Audit Logs', 'madecc-core'),
        ];

        foreach ($subpages as $slug => $label) {
            add_submenu_page(
                'madecc-core',
                $label,
                $label,
                'manage_options',
                $slug,
                static function () use ($slug, $label): void {
                    self::render_domain_panel($slug, $label);
                }
            );
        }
    }

    public static function handle_save_settings(): void {
        if (!current_user_can('manage_options')) {
            wp_die(esc_html__('Unauthorized access.', 'madecc-core'));
        }
        check_admin_referer('madecc_core_settings_save');

        $api_base = esc_url_raw(trim((string)($_POST['madecc_core_api_base'] ?? 'https://madeccgroup.online')));
        $secret   = sanitize_text_field(trim((string)($_POST['madecc_core_hmac_secret'] ?? '')));

        update_option('madecc_core_api_base', $api_base);
        if ($secret !== '' && $secret !== '********') {
            update_option('madecc_core_hmac_secret', $secret);
        }

        wp_safe_redirect(admin_url('admin.php?page=madecc-core&updated=1'));
        exit;
    }

    public static function render_dashboard(): void {
        if (!current_user_can('manage_options')) {
            return;
        }
        $api_base  = MADECC_Api_Client::get_base_url();
        $has_sec   = MADECC_Api_Client::get_shared_secret() !== '';
        $health    = MADECC_Api_Client::request_public('/api/cost-library');
        ?>
        <div class="wrap mdcc-admin-wrap">
            <h1><?php esc_html_e('MADECC GROUP — Integrated Business Platform', 'madecc-core'); ?></h1>
            <?php if (isset($_GET['updated'])) : ?>
                <div class="notice notice-success is-dismissible"><p><?php esc_html_e('Connector settings saved.', 'madecc-core'); ?></p></div>
            <?php endif; ?>

            <div class="mdcc-admin-grid">
                <div class="mdcc-admin-card">
                    <h2><?php esc_html_e('Platform Connection & Security', 'madecc-core'); ?></h2>
                    <form method="post" action="<?php echo esc_url(admin_url('admin-post.php')); ?>">
                        <input type="hidden" name="action" value="madecc_save_settings" />
                        <?php wp_nonce_field('madecc_core_settings_save'); ?>
                        <table class="form-table">
                            <tr>
                                <th><label for="madecc_core_api_base"><?php esc_html_e('Central MADECC Platform URL', 'madecc-core'); ?></label></th>
                                <td><input type="url" id="madecc_core_api_base" name="madecc_core_api_base" class="regular-text" value="<?php echo esc_attr($api_base); ?>" required /></td>
                            </tr>
                            <tr>
                                <th><label for="madecc_core_hmac_secret"><?php esc_html_e('Shared HMAC-SHA256 Secret', 'madecc-core'); ?></label></th>
                                <td>
                                    <input type="password" id="madecc_core_hmac_secret" name="madecc_core_hmac_secret" class="regular-text" placeholder="<?php echo $has_sec ? esc_attr__('Saved — enter new value to rotate', 'madecc-core') : esc_attr__('Paste secret from MADECC Admin Integrations Hub', 'madecc-core'); ?>" />
                                </td>
                            </tr>
                        </table>
                        <?php submit_button(__('Save Platform Connection', 'madecc-core')); ?>
                    </form>
                </div>

                <div class="mdcc-admin-card">
                    <h2><?php esc_html_e('Live Connector & REST Endpoints', 'madecc-core'); ?></h2>
                    <p><strong><?php esc_html_e('REST Connector Base:', 'madecc-core'); ?></strong> <code><?php echo esc_html(rest_url('madecc-connector/v1/')); ?></code></p>
                    <p><strong><?php esc_html_e('Core ERP Base:', 'madecc-core'); ?></strong> <code><?php echo esc_html(rest_url('madecc-core/v1/')); ?></code></p>
                    <p><strong><?php esc_html_e('Central Cost Library Probe:', 'madecc-core'); ?></strong>
                        <?php echo !empty($health['ok']) ? esc_html__('Reachable (HTTP 200)', 'madecc-core') : esc_html__('Offline or URL unreachable', 'madecc-core'); ?>
                    </p>
                    <p><strong><?php esc_html_e('Available Shortcodes:', 'madecc-core'); ?></strong></p>
                    <ul>
                        <li><code>[madecc_projects limit="6"]</code></li>
                        <li><code>[madecc_budget_calculator]</code></li>
                        <li><code>[madecc_client_portal]</code></li>
                        <li><code>[madecc_quote_request]</code></li>
                        <li><code>[madecc_contract_verify]</code></li>
                        <li><code>[madecc_builder_page slug="your-page-slug"]</code></li>
                    </ul>
                </div>
            </div>
        </div>
        <?php
    }

    public static function render_domain_panel(string $slug, string $title): void {
        if (!current_user_can('manage_options')) {
            return;
        }
        $portal_base = MADECC_Api_Client::get_base_url();
        echo '<div class="wrap mdcc-admin-wrap">';
        echo '<h1>' . esc_html($title) . '</h1>';

        if ($slug === 'madecc-core-logs') {
            global $wpdb;
            $table = $wpdb->prefix . 'madecc_sync_logs';
            $logs = $wpdb->get_results("SELECT * FROM {$table} ORDER BY id DESC LIMIT 50", ARRAY_A);
            echo '<table class="widefat striped"><thead><tr><th>ID</th><th>Direction</th><th>Domain</th><th>Reference</th><th>Status</th><th>Summary</th><th>Timestamp</th></tr></thead><tbody>';
            if ($logs) {
                foreach ($logs as $row) {
                    echo '<tr><td>' . esc_html((string)$row['id']) . '</td><td>' . esc_html((string)$row['direction']) . '</td><td>' . esc_html((string)$row['domain']) . '</td><td>' . esc_html((string)$row['reference_id']) . '</td><td>' . esc_html((string)$row['status']) . '</td><td>' . esc_html((string)$row['summary']) . '</td><td>' . esc_html((string)$row['created_at']) . '</td></tr>';
                }
            } else {
                echo '<tr><td colspan="7">' . esc_html__('No sync activity recorded yet.', 'madecc-core') . '</td></tr>';
            }
            echo '</tbody></table></div>';
            return;
        }

        if ($slug === 'madecc-core-builder') {
            $pages = get_posts([
                'post_type'      => 'page',
                'post_status'    => ['publish', 'draft', 'private'],
                'meta_key'       => '_madecc_synced_at',
                'posts_per_page' => 50,
            ]);
            echo '<p>' . esc_html__('Pages pushed directly from the MADECC Virtual Builder Studio appear below:', 'madecc-core') . '</p>';
            echo '<table class="widefat striped"><thead><tr><th>Title</th><th>Slug</th><th>Status</th><th>Last Synced</th><th>Actions</th></tr></thead><tbody>';
            if ($pages) {
                foreach ($pages as $p) {
                    $synced = (string)get_post_meta($p->ID, '_madecc_synced_at', true);
                    echo '<tr><td>' . esc_html($p->post_title) . '</td><td><code>' . esc_html($p->post_name) . '</code></td><td>' . esc_html($p->post_status) . '</td><td>' . esc_html($synced) . '</td><td><a class="button button-small" href="' . esc_url(get_edit_post_link($p->ID)) . '">' . esc_html__('Edit in WP', 'madecc-core') . '</a> <a class="button button-small" href="' . esc_url(get_permalink($p->ID)) . '" target="_blank" rel="noopener">' . esc_html__('View', 'madecc-core') . '</a></td></tr>';
                }
            } else {
                echo '<tr><td colspan="5">' . esc_html__('No pages synced from Virtual Builder yet.', 'madecc-core') . '</td></tr>';
            }
            echo '</tbody></table></div>';
            return;
        }

        echo '<div class="mdcc-admin-card">';
        echo '<p>' . esc_html__('All authoritative records are stored and governed in MADECC Central Neon PostgreSQL. Use the shortcut below to manage live operations in the MADECC Admin Console or inspect WordPress synced items.', 'madecc-core') . '</p>';
        echo '<p><a class="button button-primary" href="' . esc_url($portal_base . '/?tab=admin') . '" target="_blank" rel="noopener">' . esc_html__('Open Central MADECC Operations Console', 'madecc-core') . '</a></p>';
        echo '</div></div>';
    }
}
