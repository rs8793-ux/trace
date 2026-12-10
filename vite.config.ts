import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // '/' for the local server and Vercel; GitHub Pages builds set TRACE_BASE=/trace/
  base: process.env.TRACE_BASE || '/',
  server: {
    host: '127.0.0.1',
    port: 5173,
    proxy: {
      '/api': 'http://127.0.0.1:4310',
      '/uploads': 'http://127.0.0.1:4310',
    },
  },
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    sourcemap: false,
  },
});
