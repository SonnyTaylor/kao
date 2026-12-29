import { defineConfig } from 'vite';
const api = process.env.KAO_API ?? 'http://127.0.0.1:8770';
export default defineConfig({
  base: './',
  server: { port: 5180, strictPort: true, host: '127.0.0.1', fs: { allow: ['..'] }, proxy: { '/api': api } },
  build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
});
