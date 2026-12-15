import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import path from 'node:path';

// Fecha y hora de la compilación (hora de Chile), visible en Impresora y en
// el menú para saber qué versión tiene cada equipo (soporte 15-12).
const BUILD_LABEL = new Date().toLocaleString('es-CL', { timeZone: 'America/Santiago', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).replace(',', '');

export default defineConfig({
  define: { __BUILD_LABEL__: JSON.stringify(BUILD_LABEL) },
  plugins: [
    react(),
    VitePWA({
      // 'prompt' lets us show a toast when a new SW is waiting, instead of
      // silently replacing the bundle (which surfaces as "still serving the
      // old build on the first navigation after a deploy").
      registerType: 'prompt',
      injectRegister: 'auto',
      workbox: {
        // Only cache the app shell — Firestore data flows through onSnapshot
        // and its own offline persistence, not the service worker.
        globPatterns: ['**/*.{js,css,html,ico,svg,png,webmanifest}'],
        navigateFallback: '/index.html',
        cleanupOutdatedCaches: true,
      },
      manifest: {
        name: 'Comandas — La Charcutería',
        short_name: 'Comandas',
        description: 'Pedidos y fulfillment para La Charcutería Artesanal',
        lang: 'es-CL',
        dir: 'ltr',
        display: 'standalone',
        orientation: 'portrait',
        start_url: '/',
        scope: '/',
        background_color: '#faf7f2',
        theme_color: '#221c17',
        // PNG: Android only offers installation with raster icons.
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: '/icons/icon-512.svg', sizes: '512x512', type: 'image/svg+xml', purpose: 'any' },
        ],
      },
    }),
  ],
  resolve: {
    alias: { '@': path.resolve(__dirname, 'src') },
  },
  // Split los dos módulos más pesados: recharts (Panel de dueños) y @firebase/ai
  // (Pedido IA / Producción IA). Así el bundle principal baja y se descargan on
  // demand cuando alguien abre esas rutas.
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          recharts: ['recharts'],
          'firebase-ai': ['@firebase/ai'],
          // Firebase core changes rarely: its own chunk stays cached across deploys.
          firebase: ['firebase/app', 'firebase/auth', 'firebase/firestore', 'firebase/functions', 'firebase/app-check'],
          react: ['react', 'react-dom', 'react-router-dom'],
        },
      },
    },
  },
  server: { port: 5173 },
});
