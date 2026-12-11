import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

export default defineConfig({
  root: resolve(process.cwd(), 'src/frontend'),
  base: './',
  plugins: [react()],
  resolve: {
    extensions: ['.tsx', '.ts', '.mts', '.cts', '.js', '.mjs', '.cjs'],
  },
  build: {
    outDir: resolve(process.cwd(), 'dist/frontend'),
    emptyOutDir: true,
    sourcemap: false,
    target: 'es2022',
    rollupOptions: {
      output: {
        manualChunks: {
          'react-vendor': ['react', 'react-dom'],
          'mui-vendor': ['@mui/material', '@mui/icons-material', '@emotion/react', '@emotion/styled'],
        },
      },
    },
  },
});
