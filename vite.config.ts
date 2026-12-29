import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import { copyFileSync, mkdirSync } from 'node:fs'

// Stockfish for in the browser, taken straight from its package. The two files must sit side by side.
mkdirSync('public/engine', { recursive: true })
for (const ext of ['js', 'wasm']) copyFileSync(`node_modules/stockfish/bin/stockfish-19-lite-single.${ext}`, `public/engine/stockfish-19-lite-single.${ext}`)

export default defineConfig({
  base: './', // works at any web address, including a GitHub Pages subfolder
  plugins: [
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['apple-touch-icon.png', 'favicon.svg'],
      manifest: {
        name: 'Opening Trainer',
        short_name: 'Openings',
        description: 'Learn chess openings through short, repeated exercises.',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#12141a',
        theme_color: '#12141a',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: { globPatterns: ['**/*.{js,css,html,svg,png,woff2,wasm}'] },
    }),
  ],
})
