import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

const rawCommitSha = (
  process.env.VERCEL_GIT_COMMIT_SHA ||
  process.env.COMMIT_REF ||
  process.env.GITHUB_SHA ||
  process.env.SOURCE_VERSION ||
  ''
).trim();
const shortCommit = rawCommitSha ? rawCommitSha.slice(0, 12) : 'local';
const buildTimestamp = new Date().toISOString();
const buildId = `${shortCommit}-${Date.now().toString(36)}`;

function madeccVersionManifestPlugin() {
  return {
    name: 'madecc-version-manifest',
    generateBundle(this: { emitFile: (file: { type: 'asset'; fileName: string; source: string }) => void }) {
      this.emitFile({
        type: 'asset',
        fileName: 'version.json',
        source: JSON.stringify(
          {
            buildId,
            commit: rawCommitSha || 'unknown',
            shortCommit,
            builtAt: buildTimestamp,
          },
          null,
          2
        ),
      });
    },
  };
}

export default defineConfig(() => {
  return {
    define: {
      __APP_BUILD_ID__: JSON.stringify(buildId),
    },
    plugins: [
      react(),
      tailwindcss(),
      madeccVersionManifestPlugin(),
      VitePWA({
        registerType: 'autoUpdate',
        injectRegister: 'auto',
        includeAssets: [
          'favicon.ico',
          'apple-touch-icon.png',
          'icon.svg',
          'logo.webp',
          'pwa-192x192.png',
          'pwa-512x512.png',
          'screenshot-wide.png',
          'screenshot-narrow.png',
          'sw-extra.js',
          'widget-template.json',
          'robots.txt',
          'sitemap.xml',
          'ads.txt',
          'llms.txt',
          'ai-catalog.json',
          '.well-known/assetlinks.json'
        ],
        manifest: {
          id: '/',
          name: 'MADECC GROUP - Engineering, Construction & Tech',
          short_name: 'MADECC Group',
          description: 'Cameroon premier civil engineering, construction management, and architectural enterprise.',
          theme_color: '#0f172a',
          background_color: '#0f172a',
          display: 'standalone',
          display_override: [
            'tabbed',
            'window-controls-overlay',
            'standalone',
            'minimal-ui',
            'browser'
          ],
          tab_strip: {
            home_tab: {
              scope_url: '/'
            },
            new_tab_button: {
              url: '/budget-calculator'
            }
          },
          orientation: 'portrait-primary',
          start_url: '/',
          scope: '/',
          iarc_rating_id: 'e84b072d-71b3-4d3e-86ae-31a8ec4e53b7',
          launch_handler: {
            client_mode: ['navigate-existing', 'auto']
          },
          scope_extensions: [
            { origin: 'https://*.madeccgroup.online' },
            { origin: 'https://madeccgroup.online' },
            { origin: 'https://www.madeccgroup.online' },
            { origin: 'https://app.madeccgroup.online' }
          ],
          file_handlers: [
            {
              action: '/services',
              name: 'Civil Engineering & CAD Documents',
              icons: [
                {
                  src: '/pwa-192x192.png',
                  sizes: '192x192',
                  type: 'image/png'
                }
              ],
              accept: {
                'application/pdf': ['.pdf'],
                'application/json': ['.json'],
                'text/csv': ['.csv'],
                'image/*': ['.png', '.jpg', '.jpeg', '.webp', '.svg']
              }
            }
          ],
          protocol_handlers: [
            {
              protocol: 'web+madecc',
              url: '/?protocol=%s'
            },
            {
              protocol: 'web+boq',
              url: '/budget-calculator?boq=%s'
            },
            {
              protocol: 'web+tender',
              url: '/tenders?tender=%s'
            }
          ],
          share_target: {
            action: '/request-a-quote',
            method: 'GET',
            enctype: 'application/x-www-form-urlencoded',
            params: {
              title: 'title',
              text: 'text',
              url: 'url'
            }
          },
          widgets: [
            {
              name: 'MADECC Cost Estimator Widget',
              short_name: 'Cost Estimator',
              description: 'Live construction cost calculator and regional material price benchmarks',
              tag: 'madecc-estimator-widget',
              template: 'widget-template',
              ms_ac_template: '/widget-template.json',
              data: '/api/widget/data',
              type: 'application/json',
              screenshots: [
                {
                  src: '/screenshot-narrow.png',
                  sizes: '720x1280',
                  label: 'Estimator Widget Preview'
                }
              ],
              icons: [
                {
                  src: '/pwa-192x192.png',
                  sizes: '192x192'
                }
              ],
              auth: false,
              update: 86400
            }
          ],
          note_taking: {
            new_note_url: '/booking?type=site_notes'
          },
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
          screenshots: [
            {
              src: '/screenshot-wide.png',
              sizes: '1280x720',
              type: 'image/png',
              form_factor: 'wide',
              label: 'MADECC GROUP Civil Engineering & Construction Management Dashboard'
            },
            {
              src: '/screenshot-narrow.png',
              sizes: '720x1280',
              type: 'image/png',
              form_factor: 'narrow',
              label: 'MADECC Mobile Project Budget Estimator & Services Portal'
            }
          ],
          related_applications: [
            {
              platform: 'play',
              url: 'https://play.google.com/store/apps/details?id=online.madeccgroup.twa',
              id: 'online.madeccgroup.twa'
            },
            {
              platform: 'webapp',
              url: 'https://madeccgroup.online/manifest.json'
            }
          ],
          prefer_related_applications: false,
          handle_links: 'preferred',
          edge_side_panel: {
            preferred_width: 480
          }
        } as any,
        workbox: {
          maximumFileSizeToCacheInBytes: 6 * 1024 * 1024, // 6 MB limit to support admin studio bundle
          skipWaiting: true,
          clientsClaim: true,
          cleanupOutdatedCaches: true,
          globPatterns: ['**/*.{js,css,ico,svg,woff,woff2,webp}'],
          globIgnores: [
            '**/madecc_logo_*.jpg',
            '**/madecc_favicon_*.jpg',
            '**/madecc_premium_logo_*.jpg',
            '**/logo.png',
            '**/pwa-*.png',
            '**/screenshot-*.png',
            '**/apple-touch-icon*.png',
            '**/version.json',
            '**/manifest.json',
            '**/manifest.webmanifest',
            '**/sw.js',
            '**/sw-extra.js',
            '**/registerSW.js',
            '**/ai-catalog.json',
            '**/widget-template.json'
          ],
          navigateFallback: null,
          importScripts: ['/sw-extra.js'],
          runtimeCaching: [
            {
              urlPattern: /\/(?:api\/.*|\.netlify\/.*|version\.json|sw\.js|sw-extra\.js|registerSW\.js)(?:\?.*)?$/i,
              handler: 'NetworkOnly',
            },
            {
              urlPattern: ({ request }) => request.mode === 'navigate',
              handler: 'NetworkFirst',
              options: {
                cacheName: 'madecc-html-cache',
                networkTimeoutSeconds: 4,
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /\/(?:manifest\.(?:json|webmanifest)|ai-catalog\.json|widget-template\.json|sitemap\.xml|robots\.txt|ads\.txt|llms\.txt)(?:\?.*)?$/i,
              handler: 'NetworkFirst',
              options: {
                cacheName: 'madecc-meta-cache',
                networkTimeoutSeconds: 3,
                expiration: {
                  maxEntries: 12,
                  maxAgeSeconds: 60 * 60,
                },
                cacheableResponse: {
                  statuses: [200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 15,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {
                  maxEntries: 15,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/(?:res\.cloudinary\.com|[^/]+\.(?:storage\.)?supabase\.co)\/.*/i,
              handler: 'StaleWhileRevalidate',
              options: {
                cacheName: 'cloud-media-cache',
                expiration: {
                  maxEntries: 60,
                  maxAgeSeconds: 60 * 60 * 24 * 14,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/images\.unsplash\.com\/.*/i,
              handler: 'StaleWhileRevalidate',
              options: {
                cacheName: 'unsplash-images-cache',
                expiration: {
                  maxEntries: 40,
                  maxAgeSeconds: 60 * 60 * 24 * 30,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: false,
          type: 'module',
        },
      }),
    ],
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    optimizeDeps: {
      include: [
        'react',
        'react-dom',
        'react-dom/client',
        'react/jsx-runtime',
        'react/jsx-dev-runtime',
        'lucide-react',
        'motion/react',
        'recharts',
        'firebase/app',
        'firebase/auth',
        '@tiptap/core',
        '@tiptap/react',
        '@tiptap/starter-kit',
        '@tiptap/extension-image',
        '@tiptap/extension-placeholder',
        '@tiptap/extension-table',
        '@tiptap/extension-text-align',
        '@tiptap/extension-text-style',
        'docx',
        'file-saver',
        'html2canvas',
        'html5-qrcode',
        'jsbarcode',
        'jspdf',
        'jspdf-autotable',
        'qrcode',
        'qrcode.react',
        'xlsx',
      ],
    },
    esbuild: {
      legalComments: 'none',
      drop: process.env.NODE_ENV === 'production' ? ['console', 'debugger'] : [],
    },
    build: {
      target: 'es2020',
      minify: 'esbuild',
      cssMinify: true,
      sourcemap: false,
      chunkSizeWarningLimit: 800,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('vite/preload-helper') || id.includes('commonjsHelpers')) {
              return 'vendor-react';
            }
            if (!id.includes('node_modules')) return;

            const parts = id.split(/node_modules[\\/]/);
            const modPath = parts[parts.length - 1];
            const pkgName = modPath.startsWith('@')
              ? modPath.split(/[\\/]/).slice(0, 2).join('/')
              : modPath.split(/[\\/]/)[0];

            // Keep core React runtime strictly isolated so it never depends on UI/chart chunks
            if (pkgName === 'react' || pkgName === 'react-dom' || pkgName === 'scheduler') {
              return 'vendor-react';
            }
            if (
              pkgName === 'jspdf' ||
              pkgName === 'jspdf-autotable' ||
              pkgName === 'html2canvas' ||
              pkgName === 'docx' ||
              pkgName === 'xlsx' ||
              pkgName === 'mammoth' ||
              pkgName === 'pdf-parse'
            ) {
              return 'vendor-docs-export';
            }
            if (pkgName === 'firebase' || pkgName.startsWith('@firebase/')) {
              return 'vendor-firebase';
            }
            if (
              pkgName === 'motion' ||
              pkgName === 'framer-motion' ||
              pkgName === 'motion-dom' ||
              pkgName === 'motion-utils'
            ) {
              return 'vendor-motion';
            }
            if (pkgName === 'recharts' || pkgName === 'victory-vendor' || pkgName.startsWith('d3-')) {
              return 'vendor-charts';
            }
          },
        },
      },
    },
    server: {
      hmr: false,
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
