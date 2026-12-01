import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { clipDev } from './dev/clipDev.js'

export default defineConfig(({ mode }) => ({
  plugins: [react(), clipDev(loadEnv(mode, process.cwd(), ''))],
}))
