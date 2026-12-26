import path from "path";
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

async function mountLocalApi(server) {
  const { createStudyHandler } = await import('./server/handler.js');
  const { createLoginHandler } = await import('./server/login.js');
  const env=loadEnv(server.config.mode, server.config.envDir, '');
  server.middlewares.use('/api/login', createLoginHandler(env));
  server.middlewares.use('/api/chat',createStudyHandler(env));
}

export default defineConfig({
  envPrefix: ['VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY'],
  plugins: [react(), {
    name: 'local-space-api',
    configureServer: mountLocalApi,
    configurePreviewServer: mountLocalApi,
  }],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          if (/[\\/](react|react-dom|scheduler)[\\/]/.test(id)) return 'vendor-react';
          if (id.includes('@supabase')) return 'vendor-supabase';
          if (id.includes('lucide-react')) return 'vendor-ui';
          return undefined;
        },
      },
    },
    chunkSizeWarningLimit: 600,
  },
  server: {
    port: 3000,
    open: false,
  },
});
