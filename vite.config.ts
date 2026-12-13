import { defineConfig } from 'vite'
import preact from '@preact/preset-vite'

// relative asset paths: the same build is served from GitHub Pages at /kalka/ (folder version)
// and from the Worker's root (server version, `vite build --mode api`)
export default defineConfig({
  base: './',
  plugins: [preact()],
})
