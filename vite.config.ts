import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const contentSecurityPolicy = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:",
  "connect-src 'self' blob:",
  "worker-src 'self' blob:",
  "font-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
  "frame-src 'none'",
].join('; ');

export default defineConfig({
  plugins: [
    react(),
    {
      name: 'inject-production-csp',
      apply: 'build',
      transformIndexHtml(html) {
        return html.replace(
          '</head>',
          `    <meta http-equiv="Content-Security-Policy" content="${contentSecurityPolicy}" />\n  </head>`,
        );
      },
    },
  ],
  base: './',
  build: {
    target: 'es2022',
    sourcemap: false,
  },
  worker: {
    // Both workers use the same local runtime configured by ortRuntime.
    rollupOptions: {
      output: {
        assetFileNames: asset => asset.names.includes('ort-wasm-simd-threaded.wasm')
          ? 'ort/[name][extname]'
          : 'assets/[name]-[hash][extname]',
      },
    },
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
  },
  preview: {
    host: '127.0.0.1',
    port: 4173,
  },
});
