import vue from '@vitejs/plugin-vue'
import path from 'path'
import { defineConfig } from 'vite'
import svgLoader from 'vite-svg-loader'

export default defineConfig({
  plugins: [vue(), svgLoader()],
  test: {
    environment: 'node',
    include: ['tests/**/*.test.js'],
    reporters: ['verbose'],
  },
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src')
    },
  },
  server: {
    port: 6230,
    strictPort: true,
  },
  build: {
    chunkSizeWarningLimit: 1500,
    sourcemap: false,
    minify: 'terser',
    terserOptions: {
      compress: {
        drop_console: true,
        drop_debugger: true,
      },
    },
    rolldownOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('element-plus') || id.includes('@element-plus')) return 'element-plus'
          if (id.includes('vue-router') || id.includes('pinia')) return 'vue-core'
          if (id.includes('node_modules/vue/')) return 'vue-core'
        },
      },
    },
  },
  base: '/'
})
