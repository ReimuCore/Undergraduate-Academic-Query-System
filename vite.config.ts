import { fileURLToPath, URL } from 'node:url'
import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'
import { curriculumImportPlugin } from './scripts/llm/api.mjs'

export default defineConfig({
  plugins: [vue(), curriculumImportPlugin()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    port: 5173,
    fs: {
      deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/llm.config.local.json', '**/.local/**'],
    },
  },
})
