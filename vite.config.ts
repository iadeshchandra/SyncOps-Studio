import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      output: {
        manualChunks: {
          vendor: ['react', 'react-dom', 'react-router-dom'],
          // Firebase is deliberately NOT a manual chunk: app, auth and
          // firestore must stay separately loadable so the public config
          // fetch (app+firestore) never drags the Auth SDK with it.
        },
      },
    },
  },
});
