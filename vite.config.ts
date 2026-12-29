import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
const single = !!process.env.SINGLE;
export default defineConfig({
  base: './',
  assetsInclude: ['**/*.bin'],
  plugins: single ? [viteSingleFile({ removeViteModuleLoader: true })] : [],
  worker: { format: 'es' },
  build: { target: 'es2022', outDir: single ? 'dist-single' : 'dist', assetsInlineLimit: single ? 1e9 : 0, chunkSizeWarningLimit: 4000 }
});
