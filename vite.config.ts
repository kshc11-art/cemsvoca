import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import pkg from './package.json' with { type: 'json' };
import { kaiFont } from './tools/kaiFont.ts';
import { serviceWorker } from './tools/serviceWorker.ts';

export default defineConfig({
  root: 'src',
  base: './',
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  plugins: [react(), kaiFont(), serviceWorker()],
  build: {
    outDir: '../app',
    emptyOutDir: true,
    target: 'safari17.5', // light-dark()가 처음 되는 판
    assetsInlineLimit: 0,
    modulePreload: false,
    chunkSizeWarningLimit: 1000,
    rolldownOptions: {
      output: {
        // 파일 하나로 둔다. 열려 있는 옛 화면이 지워진 조각을 찾는 일이 없다.
        codeSplitting: false,
        entryFileNames: 'assets/[name]-[hash].js',
        assetFileNames: ({ names }) => (names[0]?.endsWith('.woff2') ? 'fonts/[name]-[hash][extname]' : 'assets/[name]-[hash][extname]'),
      },
    },
  },
});
