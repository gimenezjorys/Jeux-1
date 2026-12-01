import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };

/**
 * One config, three platform builds selected by `--mode` (web | crazygames | itch).
 * The out dir is passed on the CLI by the npm scripts; `import.meta.env.MODE` carries the platform.
 * `base: './'` keeps every URL relative so the build works on GitHub Pages (/Jeux-1/),
 * inside itch.io and CrazyGames iframes, and from a zip root.
 */
export default defineConfig(({ command }) => ({
  base: './',
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __BUILD_TIME__: JSON.stringify(command === 'build' ? new Date().toISOString() : 'dev'),
  },
  build: {
    target: 'es2020',
    sourcemap: false,
    // Small icons/sounds inline as data URIs; anything bigger stays a cacheable file.
    assetsInlineLimit: 4096,
    chunkSizeWarningLimit: 1024,
    reportCompressedSize: false,
    emptyOutDir: true,
    rolldownOptions: {
      output: {
        entryFileNames: 'assets/[name]-[hash].js',
        chunkFileNames: 'assets/[name]-[hash].js',
        assetFileNames: 'assets/[name]-[hash][extname]',
      },
    },
  },
  server: {
    host: true,
    port: 5173,
  },
  preview: {
    host: true,
    port: 4173,
    strictPort: true,
  },
}));
