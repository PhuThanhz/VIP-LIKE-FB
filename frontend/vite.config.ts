import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { readFileSync } from 'fs';

let tauriVersion = 'dev';
try {
  const tauriConf = JSON.parse(readFileSync(path.resolve(__dirname, 'src-tauri/tauri.conf.json'), 'utf-8'));
  tauriVersion = tauriConf.version || '2.0.0';
} catch {}

export default defineConfig(({ command }) => ({
  define: {
    __APP_VERSION__: JSON.stringify(process.env.APP_VERSION || (command === 'build' ? tauriVersion : 'dev')),
    __BUILD_TIME__: JSON.stringify(new Date().toISOString()),
  },
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    host: true,
    port: 5188,
    proxy: {
      '/api': {
        target: process.env.VITE_WORKER_BASE_URL || 'http://localhost:3100',
        changeOrigin: true,
      },
      '/spring-api': {
        target: 'http://localhost:8080',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/spring-api/, '/api'),
      },
    },
  },
  build: {
    chunkSizeWarningLimit: 800,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          const norm = id.replace(/\\/g, '/');
          if (
            norm.includes('/node_modules/react/') ||
            norm.includes('/node_modules/react-dom/') ||
            norm.includes('/node_modules/scheduler/') ||
            norm.includes('/node_modules/react-router') ||
            norm.includes('/node_modules/@tanstack/') ||
            norm.includes('/node_modules/axios/')
          ) {
            return 'react-vendor';
          }
          if (
            norm.includes('/node_modules/@ant-design/icons') ||
            norm.includes('/node_modules/@ant-design/icons-svg')
          ) {
            return 'antd-icons';
          }
          if (norm.includes('/node_modules/antd/')) {
            return 'antd-ui';
          }
          if (
            norm.includes('/node_modules/rc-') ||
            norm.includes('/node_modules/@rc-component/') ||
            norm.includes('/node_modules/@ant-design/') ||
            norm.includes('/node_modules/dayjs/') ||
            norm.includes('/node_modules/async-validator/') ||
            norm.includes('/node_modules/@ctrl/tinycolor/') ||
            norm.includes('/node_modules/stylis/') ||
            norm.includes('/node_modules/@babel/runtime/')
          ) {
            return 'antd-primitives';
          }
          return undefined;
        },
      },
    },
  },
}));

