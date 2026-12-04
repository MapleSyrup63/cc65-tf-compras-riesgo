import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// En desarrollo (npm run dev) el proxy reenvía /api (incluido el WebSocket) a la API en :8080,
// de modo que el navegador solo habla con un origen y no hay CORS que configurar.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: { '/api': { target: process.env.API_URL || 'http://localhost:8080', ws: true, changeOrigin: false } },
  },
  build: { sourcemap: false, chunkSizeWarningLimit: 700 },
})
