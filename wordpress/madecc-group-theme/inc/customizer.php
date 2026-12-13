<?php
/**
 * WordPress Theme Customizer Settings for MADECC GROUP
 *
 * @package MADECC_Group
 */

if (!defined('ABSPATH')) {
    exit;
}

add_action('customize_register', static function (WP_Customize_Manager $wp_customize): void {
    $wp_customize->add_section('madecc_corporate_identity', [
        'title'       => __('MADECC Corporate Identity & Contacts', 'madecc-group'),
        'priority'    => 30,
        'description' => __('Configure MADECC GROUP official contact channels, accent palette, and hero media using WordPress Media Library.', 'madecc-group'),
    ]);

    $fields = [
        'madecc_tagline' => [
            'label'   => __('Corporate Tagline', 'madecc-group'),
            'default' => "Building Cameroon's Future",
            'type'    => 'text',
        ],
        'madecc_phone_primary' => [
            'label'   => __('Primary Phone / WhatsApp', 'madecc-group'),
            'default' => '+237 671 063 511',
            'type'    => 'text',
        ],
        'madecc_phone_secondary' => [
            'label'   => __('Secondary Engineering Desk', 'madecc-group'),
            'default' => '+237 683 316 486',
            'type'    => 'text',
        ],
        'madecc_email' => [
            'label'   => __('Official Email', 'madecc-group'),
            'default' => 'contact@madeccgroup.online',
            'type'    => 'email',
        ],
        'madecc_address' => [
            'label'   => __('Headquarters Address', 'madecc-group'),
            'default' => 'Mbankolo, Yaoundé, Centre Region, Cameroon',
            'type'    => 'text',
        ],
        'madecc_portal_url' => [
            'label'   => __('MADECC Platform / Client Portal URL', 'madecc-group'),
            'default' => 'https://madeccgroup.online',
            'type'    => 'url',
        ],
    ];

    foreach ($fields as $id => $cfg) {
        $sanitize_cb = $cfg['type'] === 'url'
            ? 'esc_url_raw'
            : ($cfg['type'] === 'email' ? 'sanitize_email' : 'sanitize_text_field');

        $wp_customize->add_setting($id, [
            'default'           => $cfg['default'],
            'sanitize_callback' => $sanitize_cb,
        ]);
        $wp_customize->add_control($id, [
            'label'   => $cfg['label'],
            'section' => 'madecc_corporate_identity',
            'type'    => $cfg['type'],
        ]);
    }

    $wp_customize->add_setting('madecc_hero_image', [
        'default'           => '',
        'sanitize_callback' => 'esc_url_raw',
    ]);
    $wp_customize->add_control(new WP_Customize_Image_Control($wp_customize, 'madecc_hero_image', [
        'label'    => __('Homepage Hero Image (WordPress Media Library)', 'madecc-group'),
        'section'  => 'madecc_corporate_identity',
        'settings' => 'madecc_hero_image',
    ]));

    $wp_customize->add_setting('madecc_accent_color', [
        'default'           => '#C9A24A',
        'sanitize_callback' => 'sanitize_hex_color',
    ]);
    $wp_customize->add_control(new WP_Customize_Color_Control($wp_customize, 'madecc_accent_color', [
        'label'    => __('Primary Gold Accent', 'madecc-group'),
        'section'  => 'madecc_corporate_identity',
        'settings' => 'madecc_accent_color',
    ]));
});
