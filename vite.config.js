import { defineConfig } from 'vite';

// base './' → zostavená hra (npm run build → dist/) funguje z ľubovoľného priečinka na serveri
export default defineConfig({
  base: './',
  build: { target: 'es2022', chunkSizeWarningLimit: 900 },
});
