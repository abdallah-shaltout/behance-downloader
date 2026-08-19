import { resolve } from 'node:path';
import { defineConfig, externalizeDepsPlugin } from 'electron-vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// Main and preload are built as CJS even though the project is "type": "module".
// Electron's main-process ESM loader cannot `import` the built-in `electron`
// module or native (.node) addons like better-sqlite3 — it throws
// "Cannot read properties of undefined (reading 'exports')" — reproduced here
// across Electron 33/35/43. CJS output sidesteps that entirely; only the
// renderer (plain web code, no native modules) needs to be ESM.
// Packages excluded from externalization are bundled directly into the CJS
// output instead of left as a raw `require()`. Needed for any dependency
// that is pure ESM (no CJS build at all, e.g. p-queue) or whose CJS build
// exports its main value as `exports.default` rather than `module.exports`
// itself — externalizeDepsPlugin's plain require() can't correctly unwrap
// either shape at runtime, which surfaced as "PQueue is not a constructor"
// and "checkDiskSpace is not a function". Bundling them lets Rollup's own
// interop handle the unwrap correctly at build time instead.
const bundledDeps = ['p-queue', 'check-disk-space'];

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin({ exclude: bundledDeps })],
    build: {
      rollupOptions: {
        input: {
          index: resolve(__dirname, 'src/main/index.ts'),
          'exif.worker': resolve(__dirname, 'src/main/engine/pipeline/exif.worker.ts'),
        },
        output: { format: 'cjs', entryFileNames: '[name].cjs' },
      },
    },
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    build: {
      rollupOptions: {
        input: resolve(__dirname, 'src/preload/index.ts'),
        output: { format: 'cjs', entryFileNames: '[name].cjs' },
      },
    },
  },
  renderer: {
    root: resolve(__dirname, 'src/renderer'),
    plugins: [react(), tailwindcss()],
    build: {
      rollupOptions: {
        input: resolve(__dirname, 'src/renderer/index.html'),
      },
    },
  },
});
