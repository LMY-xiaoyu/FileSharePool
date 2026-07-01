import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import path from 'path'

export default defineConfig({
  plugins: [vue()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './app')
    }
  },
  server: {
    port: 5173,
    proxy: {
      '/socket.io': {
        target: process.env.VITE_SIGNALING_SERVER || 'http://localhost:3001',
        changeOrigin: true,
        ws: true
      }
    }
  }
})
