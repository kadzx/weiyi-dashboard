import { defineConfig } from 'electron-vite'
import vue from '@vitejs/plugin-vue'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  main: {},
  preload: {
    build: {
      externalizeDeps: false
    }
  },
  renderer: {
    root: 'src/renderer',
    plugins: [vue(), tailwindcss()]
  }
})
