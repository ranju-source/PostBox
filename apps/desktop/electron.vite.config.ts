import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'electron-vite';

const root = import.meta.dirname;

export default defineConfig({
  main: {
    build: {
      rollupOptions: { input: path.join(root, 'src/main/index.ts') },
    },
  },
  preload: {
    build: {
      externalizeDeps: false,
      rollupOptions: {
        input: path.join(root, 'src/preload/index.ts'),
        // Sandboxed preload scripts have to be a single CommonJS file.
        output: { format: 'cjs', entryFileNames: 'index.cjs' },
      },
    },
  },
  renderer: {
    root: path.join(root, 'src/renderer'),
    resolve: { alias: { '@': path.join(root, 'src/renderer') } },
    plugins: [react(), tailwindcss()],
    build: {
      rollupOptions: { input: path.join(root, 'src/renderer/index.html') },
      chunkSizeWarningLimit: 5000,
    },
  },
});
