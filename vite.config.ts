import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

const BUILD_INFO_PATH = path.resolve(__dirname, 'build-info.json');
const PACKAGE_JSON_PATH = path.resolve(__dirname, 'package.json');
let buildIncrementedThisRun = false;

function formatBuildVersion(buildNumber: number, majorMinor = '1.0'): string {
  return `${majorMinor}.${buildNumber}`;
}

function readAndUpdateBuildInfo(shouldIncrement: boolean): {
  buildNumber: number;
  version: string;
  builtAt: string;
} {
  let currentNumber = 0;
  let majorMinor = '1.0';
  let builtAt = new Date().toISOString();

  try {
    if (fs.existsSync(BUILD_INFO_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(BUILD_INFO_PATH, 'utf8')) as {
        buildNumber?: unknown;
        version?: unknown;
        builtAt?: unknown;
      };
      if (typeof parsed.buildNumber === 'number' && Number.isFinite(parsed.buildNumber)) {
        currentNumber = parsed.buildNumber;
      }
      if (typeof parsed.version === 'string') {
        const match = /^(\d+\.\d+)\.\d+$/.exec(parsed.version.trim());
        if (match && match[1] !== '0.0') {
          majorMinor = match[1];
        }
      }
      if (typeof parsed.builtAt === 'string' && parsed.builtAt) {
        builtAt = parsed.builtAt;
      }
    }
  } catch {
    // Recover safely if build-info.json is unreadable
  }

  if (shouldIncrement && !buildIncrementedThisRun) {
    buildIncrementedThisRun = true;
    currentNumber = Math.max(1, currentNumber + 1);
    builtAt = new Date().toISOString();
    const nextVersion = formatBuildVersion(currentNumber, majorMinor);

    fs.writeFileSync(
      BUILD_INFO_PATH,
      `${JSON.stringify({ buildNumber: currentNumber, version: nextVersion, builtAt }, null, 2)}\n`,
      'utf8'
    );

    try {
      if (fs.existsSync(PACKAGE_JSON_PATH)) {
        const pkg = JSON.parse(fs.readFileSync(PACKAGE_JSON_PATH, 'utf8')) as Record<
          string,
          unknown
        >;
        if (pkg.version !== nextVersion) {
          pkg.version = nextVersion;
          fs.writeFileSync(PACKAGE_JSON_PATH, `${JSON.stringify(pkg, null, 2)}\n`, 'utf8');
        }
      }
    } catch {
      // Do not fail Vite build if package.json cannot be synced
    }
  } else if (currentNumber < 1) {
    currentNumber = 1;
  }

  const version = formatBuildVersion(currentNumber, majorMinor);
  return { buildNumber: currentNumber, version, builtAt };
}

export default defineConfig(({ command }) => {
  const buildInfo = readAndUpdateBuildInfo(command === 'build');

  return {
    define: {
      __APP_BUILD_NUMBER__: JSON.stringify(buildInfo.buildNumber),
      __APP_BUILD_VERSION__: JSON.stringify(buildInfo.version),
      __APP_BUILD_TIME__: JSON.stringify(buildInfo.builtAt),
    },
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['icon.svg', 'apple-touch-icon.png'],
        manifest: {
          id: '/',
          name: 'TravelLog — Offline Travel Journal',
          short_name: 'TravelLog',
          description:
            'Offline-first travel journal with CSV itinerary import, CARTO map, calendar, agenda, Wi-Fi media sync, and searchable PDF attachments.',
          theme_color: '#0F766E',
          background_color: '#F8FAFC',
          display: 'standalone',
          start_url: '/',
          scope: '/',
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
        },
        workbox: {
          globPatterns: ['**/*.{js,mjs,css,html,ico,png,svg,woff,woff2}'],
          maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
          navigateFallbackDenylist: [/^\/api\//],
          runtimeCaching: [
            {
              urlPattern: ({ url }) => url.pathname.startsWith('/api/tiles/'),
              handler: 'CacheFirst',
              options: {
                cacheName: 'carto-map-tiles',
                expiration: {
                  maxEntries: 800,
                  maxAgeSeconds: 60 * 60 * 24 * 30,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/[a-d]\.basemaps\.cartocdn\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'carto-map-tiles-direct',
                expiration: {
                  maxEntries: 800,
                  maxAgeSeconds: 60 * 60 * 24 * 30,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 10,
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
                  maxEntries: 20,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: true,
          type: 'module',
        },
      }),
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
