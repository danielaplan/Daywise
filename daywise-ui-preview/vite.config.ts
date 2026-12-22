import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

import { endpoints } from './scripts/endpoints.mts'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  const { auth, data } = endpoints(env)
  const headers = {
    'Content-Security-Policy': [
      "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data:", `connect-src 'self' ${auth} ${data}`,
      "object-src 'none'", "base-uri 'none'", "frame-ancestors 'none'", "form-action 'self'",
    ].join('; '),
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  }

  return {
    preview: { headers },
    plugins: [
      react(),
      {
        name: 'daywise-legal-pages',
        // Vite dev falls back to the SPA for directories inside public.
        configureServer(server) {
          server.middlewares.use((req, _res, next) => {
            req.url = req.url?.replace(/^\/(privacy|terms)\/(?=\?|$)/, '/$1/index.html')
            next()
          })
        },
      },
      {
        name: 'daywise-pages-headers',
        apply: 'build',
        generateBundle() {
          const rules = Object.entries(headers).map(([key, value]) => `  ${key}: ${value}`)
          this.emitFile({ type: 'asset', fileName: '_headers', source: ['/*', ...rules, ''].join('\n') })
        },
      },
    ],
  }
})
