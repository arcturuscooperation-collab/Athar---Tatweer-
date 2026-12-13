import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
// @ts-expect-error Pure JS Vite plugin file (no @types/node required in tsconfig)
import { sameOriginMapTileProxyPlugin } from './scripts/vite-tile-proxy.mjs';

export default defineConfig({
  base: './',
  plugins: [react(), sameOriginMapTileProxyPlugin()],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('googlePlacesSnapshot.json')) return 'google-places-data';
          if (id.includes('node_modules/maplibre-gl')) return 'maplibre';
          if (id.includes('node_modules/@supabase')) return 'supabase';
          if (id.includes('node_modules/react') || id.includes('node_modules/lucide-react')) return 'vendor';
          return undefined;
        },
      },
    },
  },
  server: {
    host: '0.0.0.0',
    port: 8080,
    strictPort: true,
    allowedHosts: true,
  },
  preview: {
    host: '0.0.0.0',
    port: 8080,
    strictPort: true,
    allowedHosts: true,
  },
});
