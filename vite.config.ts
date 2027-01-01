import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const API_PORT = process.env.API_PORT ?? '8787'

export default defineConfig({
  plugins: [react()],
  server: {
    port: Number(process.env.WEB_PORT ?? 5173),
    // xfwd: the API sees the browser's host (X-Forwarded-Host), e.g. for time survey links in emails.
    proxy: { '/api': { target: `http://127.0.0.1:${API_PORT}`, xfwd: true } },
  },
})
