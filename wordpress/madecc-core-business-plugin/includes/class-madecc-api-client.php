<?php
/**
 * HMAC-SHA256 Signed Client for MADECC Node/Neon Central Platform
 *
 * @package MADECC_Core
 */

if (!defined('ABSPATH')) {
    exit;
}

class MADECC_Api_Client {
    public static function get_base_url(): string {
        return rtrim((string)get_option('madecc_core_api_base', 'https://madeccgroup.online'), '/');
    }

    public static function get_shared_secret(): string {
        if (defined('MADECC_CONNECTOR_SECRET') && is_string(MADECC_CONNECTOR_SECRET) && MADECC_CONNECTOR_SECRET !== '') {
            return MADECC_CONNECTOR_SECRET;
        }
        return trim((string)get_option('madecc_core_hmac_secret', ''));
    }

    public static function record_sync_log(string $direction, string $domain, string $reference_id, string $status, string $summary): void {
        global $wpdb;
        $table = $wpdb->prefix . 'madecc_sync_logs';
        $wpdb->insert(
            $table,
            [
                'direction'    => sanitize_key($direction),
                'domain'       => sanitize_key($domain),
                'reference_id' => sanitize_text_field(substr($reference_id, 0, 128)),
                'status'       => sanitize_key($status),
                'summary'      => sanitize_text_field(substr($summary, 0, 500)),
            ],
            ['%s', '%s', '%s', '%s', '%s']
        );
    }

    public static function request_public(string $path, string $method = 'GET', ?array $body = null): array {
        $base = self::get_base_url();
        if ($base === '') {
            return ['ok' => false, 'error' => 'MADECC Platform Base URL is not configured.'];
        }
        $url = $base . '/' . ltrim($path, '/');
        $args = [
            'method'  => strtoupper($method),
            'timeout' => 12,
            'headers' => [
                'Accept'       => 'application/json',
                'Content-Type' => 'application/json',
            ],
        ];
        if ($body !== null && ($args['method'] === 'POST' || $args['method'] === 'PUT')) {
            $args['body'] = wp_json_encode($body);
        }
        $res = wp_remote_request($url, $args);
        if (is_wp_error($res)) {
            return ['ok' => false, 'error' => $res->get_error_message()];
        }
        $code = (int)wp_remote_retrieve_response_code($res);
        $raw  = (string)wp_remote_retrieve_body($res);
        $json = json_decode($raw, true);
        return [
            'ok'     => $code >= 200 && $code < 300,
            'status' => $code,
            'data'   => is_array($json) ? $json : $raw,
        ];
    }
}
