<?php
/**
 * Bilingual EN / FR Language Switcher Helper
 *
 * @package MADECC_Group
 */

if (!defined('ABSPATH')) {
    exit;
}

function madecc_get_lang(): string {
    if (isset($_GET['lang'])) {
        $q = strtolower(sanitize_key((string)$_GET['lang']));
        if ($q === 'fr' || $q === 'en') {
            return $q;
        }
    }
    if (isset($_COOKIE['madecc_lang'])) {
        $c = strtolower(sanitize_key((string)$_COOKIE['madecc_lang']));
        if ($c === 'fr' || $c === 'en') {
            return $c;
        }
    }
    $locale = strtolower((string)get_locale());
    return strpos($locale, 'fr') === 0 ? 'fr' : 'en';
}

add_action('init', static function (): void {
    if (isset($_GET['lang'])) {
        $lang = strtolower(sanitize_key((string)$_GET['lang']));
        if (($lang === 'fr' || $lang === 'en') && !headers_sent()) {
            setcookie('madecc_lang', $lang, [
                'expires'  => time() + (30 * DAY_IN_SECONDS),
                'path'     => '/',
                'secure'   => is_ssl(),
                'httponly' => false,
                'samesite' => 'Lax',
            ]);
        }
    }
});

function madecc_t(string $key): string {
    $lang = madecc_get_lang();
    $dict = [
        'en' => [
            'tagline'              => "Building Cameroon's Future",
            'nav_home'             => 'Home',
            'nav_about'            => 'About Us',
            'nav_services'         => 'Services',
            'nav_infrastructure'   => 'Infrastructure',
            'nav_real_estate'      => 'Real Estate',
            'nav_technology'       => 'Technology',
            'nav_quote'            => 'Request Quote',
            'nav_contact'          => 'Contact',
            'nav_portal'           => 'Client Portal',
            'hero_eyebrow'         => 'YAOOUNDÉ · DOUALA · CENTRAL AFRICA',
            'hero_title'           => "Building Cameroon's Future Through Precision Engineering & Turnkey Delivery",
            'hero_subtitle'        => 'Civil engineering, structural contracting, public infrastructure, commercial real estate, and digital construction delivery governed by transparent milestones.',
            'cta_quote'            => 'Request Engineering Quote',
            'cta_portal'           => 'Open Client Portal',
            'sec_pillars_eyebrow'  => 'CORE DIVISIONS',
            'sec_pillars_title'    => 'Integrated Execution Across Four Sectors',
            'pillar_1_title'       => 'Construction & Civil Engineering',
            'pillar_1_desc'        => 'Reinforced concrete superstructures, villas, multi-storey complexes, industrial slabs, and Eurocode-compliant structural delivery.',
            'pillar_2_title'       => 'Public Infrastructure',
            'pillar_2_desc'        => 'Earthworks, asphalt and concrete road corridors, hydraulic box culverts, retention basins, and municipal utility networks.',
            'pillar_3_title'       => 'Real Estate Development',
            'pillar_3_desc'        => 'Turnkey residential estates, land servicing, architectural engineering, commercial plazas, and institutional asset delivery.',
            'pillar_4_title'       => 'Construction Technology',
            'pillar_4_desc'        => 'Digital BOQ quantity surveying, milestone-tracked client portals, automated drawing takeoffs, and real-time site governance.',
            'footer_rights'        => 'MADECC GROUP S.A.R.L. All rights reserved.',
            'hq_label'             => 'Headquarters',
        ],
        'fr' => [
            'tagline'              => "Bâtir l'Avenir du Cameroun",
            'nav_home'             => 'Accueil',
            'nav_about'            => 'À Propos',
            'nav_services'         => 'Services',
            'nav_infrastructure'   => 'Infrastructures',
            'nav_real_estate'      => 'Immobilier',
            'nav_technology'       => 'Technologie',
            'nav_quote'            => 'Demander un Devis',
            'nav_contact'          => 'Contact',
            'nav_portal'           => 'Portail Client',
            'hero_eyebrow'         => 'YAOUNDÉ · DOUALA · AFRIQUE CENTRALE',
            'hero_title'           => "Bâtir l'Avenir du Cameroun par l'Ingénierie de Précision & la Maîtrise d'Œuvre",
            'hero_subtitle'        => 'Génie civil, bâtiment structurel, infrastructures routières et hydrauliques, promotion immobilière et pilotage numérique par jalons certifiés.',
            'cta_quote'            => 'Demander une Étude / Devis',
            'cta_portal'           => 'Accéder au Portail Client',
            'sec_pillars_eyebrow'  => 'PÔLES D’EXPERTISE',
            'sec_pillars_title'    => 'Exécution Intégrée sur Quatre Secteurs',
            'pillar_1_title'       => 'Bâtiment & Génie Civil',
            'pillar_1_desc'        => 'Ouvrages en béton armé, résidences, immeubles R+N, dalles industrielles et structures conformes aux normes Eurocodes.',
            'pillar_2_title'       => 'Infrastructures Publiques',
            'pillar_2_desc'        => 'Terrassements généraux, voiries revêtues, dalots hydrauliques, bassins de rétention et réseaux VRD.',
            'pillar_3_title'       => 'Promotion Immobilière',
            'pillar_3_desc'        => 'Ensembles résidentiels clés en main, viabilisation foncière, conception architecturale et complexes commerciaux.',
            'pillar_4_title'       => 'Technologie de Construction',
            'pillar_4_desc'        => 'Métrés numériques, devis quantitatifs DQE, suivi de chantier transparent sur portail client et gouvernance temps réel.',
            'footer_rights'        => 'MADECC GROUP S.A.R.L. Tous droits réservés.',
            'hq_label'             => 'Siège Social',
        ],
    ];
    return $dict[$lang][$key] ?? $dict['en'][$key] ?? $key;
}
