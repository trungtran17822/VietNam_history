import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { tanstackRouter } from '@tanstack/router-plugin/vite';
import { cpSync, existsSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

/** Copy content/compiled/ into frontend/dist/compiled/ on production build for SHA-256 Offline PWA fetches. */
function copyCompiledContentPlugin() {
  return {
    name: 'cham-su-copy-compiled-content',
    closeBundle() {
      const src = here('../content/compiled');
      const dest = here('dist/compiled');
      if (!existsSync(src)) return;
      mkdirSync(dest, { recursive: true });
      cpSync(src, dest, { recursive: true });
    }
  };
}

export default defineConfig({
  root: here('.'),
  base: './',
  resolve: {
    alias: {
      '@schemas': here('../schemas'),
      '@packages': here('../packages'),
      '@content': here('../content')
    }
  },
  plugins: [
    tanstackRouter({ target: 'react', autoCodeSplitting: true, routesDirectory: here('src/routes'), generatedRouteTree: here('src/routeTree.gen.ts') }),
    react(),
    tailwindcss(),
    copyCompiledContentPlugin()
  ],
  server: { port: 8080, strictPort: true },
  preview: { port: 8080, strictPort: true },
  build: {
    outDir: here('dist'),
    emptyOutDir: true,
    chunkSizeWarningLimit: 700,
    rollupOptions: {
      input: { landing: here('index.html'), classroom: here('classroom.html') },
      output: {
        manualChunks(id) {
          const normalized = id.replace(/\\/g, '/');
          if (normalized.includes('/node_modules/three/')) return 'vendor-three';
          if (
            normalized.includes('/node_modules/react/') ||
            normalized.includes('/node_modules/react-dom/') ||
            normalized.includes('/node_modules/scheduler/')
          ) {
            return 'vendor-react';
          }
          if (normalized.includes('/node_modules/@tanstack/')) return 'vendor-router';
          if (normalized.includes('/node_modules/zod/')) return 'vendor-zod';
          // The full-detail relief lines load only when the reader zooms in (ReliefMap.tsx): their own chunk.
          if (normalized.endsWith('/frontend/src/content/atlas/vector-paths.json')) return 'atlas-vectors-full';
          if (normalized.includes('/frontend/src/content/atlas/')) return 'atlas-geo-data';
          return undefined;
        }
      }
    }
  },
  test: { root: here('.'), include: ['src/**/*.test.ts'], environment: 'node' }
});
