import { defineConfig } from 'vite';
import { devApiOrigin } from './src/services/devApi.js';
import vue from '@vitejs/plugin-vue';

export default defineConfig({
  base: '/admin/',
  plugins: [vue()],
  server: {
    port: 5173,
    proxy: {
      '/api': devApiOrigin,
    },
  },
});
