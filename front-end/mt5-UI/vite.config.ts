import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Bind 0.0.0.0 so the sandbox live-preview proxy can reach the dev server.
// base '/' — the production build is served by the FastAPI bridge at the origin root.
export default defineConfig({
  base: '/',
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: 5173,
    allowedHosts: true,
  },
  preview: {
    host: '0.0.0.0',
    port: 4173,
    allowedHosts: true,
  },
})