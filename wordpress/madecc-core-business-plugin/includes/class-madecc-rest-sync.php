<?php
/**
 * WordPress REST API Sync Endpoints
 * Registers madecc-connector/v1/* (compatible with MADECC Admin Integration Adapters)
 * and madecc-core/v1/* (projects, quote leads, and Virtual Builder block sync).
 *
 * @package MADECC_Core
 */

if (!defined('ABSPATH')) {
    exit;
}

class MADECC_Rest_Sync {
    public static function init(): void {
        add_action('rest_api_init', [__CLASS__, 'register_routes']);
        add_filter('rest_post_dispatch', [__CLASS__, 'apply_nocache_headers'], 10, 3);
    }

    public static function apply_nocache_headers($result, $server, WP_REST_Request $request) {
        $route = (string)$request->get_route();
        if (
            strpos($route, '/madecc-connector/v1') === 0 ||
            strpos($route, '/madecc-core/v1') === 0
        ) {
            $response = rest_ensure_response($result);
            if ($response instanceof WP_REST_Response) {
                $response->header('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
                $response->header('Pragma', 'no-cache');
                $response->header('Expires', '0');
            }
            return $response;
        }
        return $result;
    }

    public static function verify_request(WP_REST_Request $request) {
        if (is_user_logged_in() && current_user_can('manage_options')) {
            return true;
        }

        $secret = MADECC_Api_Client::get_shared_secret();
        if ($secret === '' || $secret === 'REPLACE_WITH_MADECC_SHARED_HMAC_SECRET') {
            return new WP_Error('madecc_unconfigured', 'MADECC shared HMAC secret is not configured in Settings.', ['status' => 503]);
        }

        $ts    = trim((string)$request->get_header('x-madecc-timestamp'));
        $nonce = trim((string)$request->get_header('x-madecc-nonce'));
        $sig   = strtolower(trim((string)$request->get_header('x-madecc-signature')));
        $now   = time();

        if ($ts === '' || !ctype_digit($ts) || abs($now - (int)$ts) > MADECC_CORE_REPLAY_WINDOW) {
            return new WP_Error('madecc_expired', 'Missing or expired X-MADECC-Timestamp.', ['status' => 401]);
        }
        if ($nonce === '' || !preg_match('/^[a-fA-F0-9]{12,64}$/', $nonce)) {
            return new WP_Error('madecc_bad_nonce', 'Invalid X-MADECC-Nonce header.', ['status' => 401]);
        }

        $transient_key = 'madecc_core_nonce_' . md5($nonce);
        if (get_transient($transient_key)) {
            return new WP_Error('madecc_replay', 'Replay detected: nonce already used.', ['status' => 409]);
        }

        $route     = trim((string)$request->get_route(), '/');
        $parts     = explode('/', $route);
        $action    = end($parts) ?: 'status';
        $method    = strtoupper((string)$request->get_method());
        $body      = (string)$request->get_body();
        $body_hash = hash('sha256', $body);
        $canonical = $ts . '.' . $nonce . '.' . $method . '.' . $action . '.' . $body_hash;
        $expected  = hash_hmac('sha256', $canonical, $secret);

        if ($sig === '' || !hash_equals($expected, $sig)) {
            return new WP_Error('madecc_bad_sig', 'Invalid HMAC signature.', ['status' => 401]);
        }

        set_transient($transient_key, 1, MADECC_CORE_REPLAY_WINDOW);
        return true;
    }

    public static function register_routes(): void {
        // 1. madecc-connector/v1/* (Exact adapter contract for Node Integrations Hub)
        register_rest_route('madecc-connector/v1', '/status', [
            'methods'             => 'GET',
            'permission_callback' => [__CLASS__, 'verify_request'],
            'callback'            => [__CLASS__, 'handle_status'],
        ]);

        register_rest_route('madecc-connector/v1', '/schema', [
            'methods'             => 'GET',
            'permission_callback' => [__CLASS__, 'verify_request'],
            'callback'            => [__CLASS__, 'handle_schema'],
        ]);

        register_rest_route('madecc-connector/v1', '/menus', [
            'methods'             => 'GET',
            'permission_callback' => [__CLASS__, 'verify_request'],
            'callback'            => [__CLASS__, 'handle_menus'],
        ]);

        register_rest_route('madecc-connector/v1', '/content', [
            'methods'             => 'GET',
            'permission_callback' => [__CLASS__, 'verify_request'],
            'callback'            => [__CLASS__, 'handle_content'],
        ]);

        register_rest_route('madecc-connector/v1', '/sync-push', [
            'methods'             => 'POST',
            'permission_callback' => [__CLASS__, 'verify_request'],
            'callback'            => [__CLASS__, 'handle_sync_push'],
        ]);

        // 2. madecc-core/v1/* (ERP & Public Portal endpoints)
        register_rest_route('madecc-core/v1', '/health', [
            'methods'             => 'GET',
            'permission_callback' => '__return_true',
            'callback'            => static function () {
                return new WP_REST_Response([
                    'ok'             => true,
                    'plugin'         => 'madecc-core-business-plugin',
                    'plugin_version' => MADECC_CORE_VERSION,
                    'php_version'    => PHP_VERSION,
                ], 200);
            },
        ]);

        register_rest_route('madecc-core/v1', '/projects', [
            'methods'             => 'GET',
            'permission_callback' => '__return_true',
            'callback'            => [__CLASS__, 'handle_public_projects'],
        ]);

        register_rest_route('madecc-core/v1', '/builder-sync', [
            'methods'             => 'POST',
            'permission_callback' => [__CLASS__, 'verify_request'],
            'callback'            => [__CLASS__, 'handle_sync_push'],
        ]);
    }

    public static function handle_status(): WP_REST_Response {
        global $wp_version;
        return new WP_REST_Response([
            'ok'             => true,
            'plugin_version' => MADECC_CORE_VERSION,
            'wp_version'     => $wp_version,
            'php_version'    => PHP_VERSION,
            'site_name'      => get_bloginfo('name'),
            'site_url'       => home_url('/'),
            'timezone'       => wp_timezone_string(),
            'capabilities'   => ['status', 'schema', 'menus', 'content', 'sync-push', 'builder-sync', 'projects'],
            'timestamp'      => gmdate('c'),
        ], 200);
    }

    public static function handle_schema(): WP_REST_Response {
        $types = get_post_types(['public' => true], 'objects');
        $items = [];
        foreach ($types as $t) {
            $counts = wp_count_posts($t->name);
            $items[] = [
                'id'              => $t->name,
                'title'           => $t->label,
                'slug'            => $t->rest_base ?: $t->name,
                'published_count' => isset($counts->publish) ? (int)$counts->publish : 0,
                'draft_count'     => isset($counts->draft) ? (int)$counts->draft : 0,
                'status'          => 'active',
            ];
        }
        return new WP_REST_Response(['ok' => true, 'items' => $items], 200);
    }

    public static function handle_menus(): WP_REST_Response {
        $menus = wp_get_nav_menus();
        $out = [];
        foreach ($menus as $m) {
            $menu_items = wp_get_nav_menu_items($m->term_id) ?: [];
            $out[] = [
                'id'         => (string)$m->term_id,
                'title'      => $m->name,
                'slug'       => $m->slug,
                'item_count' => count($menu_items),
                'status'     => 'active',
            ];
        }
        return new WP_REST_Response(['ok' => true, 'menus' => $out], 200);
    }

    public static function handle_content(WP_REST_Request $request): WP_REST_Response {
        $raw_type  = (string)$request->get_param('post_type');
        $post_type = in_array($raw_type, ['post', 'page', 'madecc_project'], true) ? $raw_type : 'page';
        $page      = max(1, min(100, (int)($request->get_param('page') ?: 1)));
        $per_page  = max(1, min(50, (int)($request->get_param('per_page') ?: 15)));
        $search    = sanitize_text_field((string)($request->get_param('search') ?: ''));

        $query = new WP_Query([
            'post_type'      => $post_type,
            'post_status'    => ['publish', 'draft', 'pending', 'private'],
            'posts_per_page' => $per_page,
            'paged'          => $page,
            's'              => $search,
            'orderby'        => 'modified',
            'order'          => 'DESC',
        ]);

        $items = [];
        foreach ($query->posts as $p) {
            $items[] = [
                'id'          => (string)$p->ID,
                'title'       => (string)$p->post_title,
                'slug'        => (string)$p->post_name,
                'status'      => (string)$p->post_status,
                'url'         => (string)get_permalink($p->ID),
                'modified'    => (string)$p->post_modified_gmt,
                'contentHash' => substr(hash('sha256', (string)$p->post_content), 0, 32),
            ];
        }
        return new WP_REST_Response([
            'ok'    => true,
            'total' => (int)$query->found_posts,
            'items' => $items,
        ], 200);
    }

    public static function handle_sync_push(WP_REST_Request $request): WP_REST_Response {
        $slug          = sanitize_title((string)$request->get_param('slug'));
        $title         = sanitize_text_field((string)$request->get_param('title'));
        $req_status    = (string)$request->get_param('status');
        $status        = $req_status === 'publish' ? 'publish' : ($req_status === 'private' ? 'private' : 'draft');
        $raw_type      = (string)$request->get_param('post_type');
        $type          = in_array($raw_type, ['post', 'page', 'madecc_project'], true) ? $raw_type : 'page';
        $content       = wp_kses_post((string)$request->get_param('content'));
        $excerpt       = sanitize_textarea_field((string)$request->get_param('excerpt'));
        $expected_hash = trim((string)($request->get_param('expected_remote_hash') ?: ''));

        if ($slug === '' || $title === '') {
            return new WP_REST_Response(['ok' => false, 'message' => 'slug and title are required.'], 400);
        }

        $existing = get_page_by_path($slug, OBJECT, $type);
        if ($existing && $expected_hash !== '') {
            $current_hash = substr(hash('sha256', (string)$existing->post_content), 0, 32);
            if (!hash_equals($current_hash, $expected_hash)) {
                return new WP_REST_Response([
                    'ok'              => false,
                    'conflict'        => true,
                    'remote_id'       => (string)$existing->ID,
                    'remote_url'      => (string)get_permalink($existing->ID),
                    'remote_hash'     => $current_hash,
                ], 409);
            }
        }

        $post_arr = [
            'post_type'    => $type,
            'post_name'    => $slug,
            'post_title'   => $title,
            'post_status'  => $status,
            'post_content' => $content,
            'post_excerpt' => $excerpt,
        ];
        if ($existing) {
            $post_arr['ID'] = $existing->ID;
            $post_id = wp_update_post($post_arr, true);
        } else {
            $post_id = wp_insert_post($post_arr, true);
        }

        if (is_wp_error($post_id)) {
            MADECC_Api_Client::record_sync_log('inbound', $type, $slug, 'error', $post_id->get_error_message());
            return new WP_REST_Response(['ok' => false, 'message' => $post_id->get_error_message()], 500);
        }

        update_post_meta($post_id, '_madecc_synced_at', gmdate('c'));
        $saved_post = get_post($post_id);
        $remote_hash = substr(hash('sha256', $saved_post ? (string)$saved_post->post_content : $content), 0, 32);
        MADECC_Api_Client::record_sync_log('inbound', $type, $slug, 'ok', 'Synced ' . $type . ' "' . $title . '" (' . $status . ')');

        return new WP_REST_Response([
            'ok'          => true,
            'id'          => (int)$post_id,
            'link'        => get_permalink($post_id),
            'status'      => get_post_status($post_id),
            'remote_hash' => $remote_hash,
        ], 200);
    }

    public static function handle_public_projects(WP_REST_Request $request): WP_REST_Response {
        $limit = max(1, min(24, (int)($request->get_param('limit') ?: 6)));
        $q = new WP_Query([
            'post_type'      => 'madecc_project',
            'post_status'    => 'publish',
            'posts_per_page' => $limit,
        ]);
        $projects = [];
        foreach ($q->posts as $p) {
            $projects[] = [
                'id'        => (int)$p->ID,
                'title'     => (string)$p->post_title,
                'slug'      => (string)$p->post_name,
                'excerpt'   => (string)get_the_excerpt($p),
                'url'       => (string)get_permalink($p->ID),
                'image'     => (string)get_the_post_thumbnail_url($p->ID, 'medium_large'),
                'location'  => (string)get_post_meta($p->ID, '_madecc_location', true),
                'budget'    => (string)get_post_meta($p->ID, '_madecc_budget_xaf', true),
            ];
        }
        return new WP_REST_Response(['ok' => true, 'projects' => $projects], 200);
    }
}
