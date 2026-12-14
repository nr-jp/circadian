import { execSync } from 'node:child_process';
import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { defineConfig } from 'vitest/config';

/**
 * The access token lives in this browser, so the built app refuses to load scripts from anywhere but itself
 * and may only talk to GitHub. Applied to production builds; the dev server needs inline scripts.
 */
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self' https://api.github.com",
  "worker-src 'self'",
  "manifest-src 'self'",
  "base-uri 'self'",
  "form-action 'none'",
].join('; ');

function contentSecurityPolicy(): Plugin {
  return {
    name: 'circadian-csp',
    apply: 'build',
    transformIndexHtml: (html) =>
      html.replace(
        '<meta charset="UTF-8" />',
        `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${CONTENT_SECURITY_POLICY}" />`,
      ),
  };
}

/** The commit this build was made from and the day it was made, for the version line in Settings. */
function version(): string {
  if (process.env.CIRCADIAN_VERSION) return process.env.CIRCADIAN_VERSION;
  const day = new Date().toISOString().slice(0, 10);
  try {
    return `${execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim()}, ${day}`;
  } catch {
    return day;
  }
}

export default defineConfig({
  // Relative paths, so the same build works at a domain root or under /repository-name/ on GitHub Pages.
  base: './',
  define: { __APP_VERSION__: JSON.stringify(version()) },
  plugins: [
    react(),
    contentSecurityPolicy(),
    VitePWA({
      // The new version takes over as soon as it is fetched. The app registers it itself and decides when
      // to reload: see src/app/update.ts.
      registerType: 'autoUpdate',
      injectRegister: false,
      includeAssets: ['icon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: 'Circadian',
        short_name: 'Circadian',
        description: 'A to-do list and second brain that runs on your day.',
        start_url: './',
        scope: './',
        display: 'standalone',
        background_color: '#0E0E12',
        theme_color: '#0E0E12',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        // A freshly fetched version takes charge of open pages at once, old copies of the app included.
        skipWaiting: true,
        clientsClaim: true,
      },
    }),
  ],
  test: { include: ['src/**/*.test.ts'] },
});
