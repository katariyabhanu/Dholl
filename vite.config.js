import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: false,
    proxy: {
      '/api/audius/search': {
        target: 'https://discoveryprovider.audius.co',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/audius\/search/, '/v1/tracks/search'),
      },
      '/api': `http://127.0.0.1:${process.env.DHOLL_API_PORT || 3001}`,
    },
  },
})



