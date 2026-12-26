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
        manualChunks: {
          'vendor-react': ['react', 'react-dom'],
          'vendor-supabase': ['@supabase/supabase-js'],
          'vendor-dicebear': ['@dicebear/core', '@dicebear/notionists'],
          'vendor-motion': ['motion'],
          'vendor-gsap': ['gsap'],
          'vendor-jspdf': ['jspdf'],
          'vendor-html2canvas': ['html2canvas'],
          'vendor-pdf-lib': ['pdf-lib'],
          'vendor-ui': ['lucide-react'],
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
