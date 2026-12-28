import { weather } from './weather/service.ts'
import type { Connect } from 'vite'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

import { endpoints } from './scripts/endpoints.mts'

// Local Vite uses the same provider policy and memory cache without Cloudflare bindings.
const localWeather: Connect.NextHandleFunction = async (req,res,next) => {
  if (req.url?.split('?')[0] !== '/api/weather') return next()
  try {
    const origin = (req.headers.origin?.startsWith('https:') ? 'https://' : 'http://') + req.headers.host
    if (req.method !== 'POST') { res.writeHead(405).end(); return }
    let body = ''
    for await (const chunk of req) {
      body += chunk
      if (body.length > 128) { res.writeHead(400).end(); return }
    }
    const response = await weather(new Request(origin+'/api/weather', {
      method:'POST',body,headers:{'content-type':req.headers['content-type'] || '',origin:req.headers.origin || origin}
    }),{origin, client:req.socket.remoteAddress || 'local'})
    response.headers.forEach((value,name)=>res.setHeader(name,value))
    res.writeHead(response.status).end(await response.text())
  } catch (error) { next(error) }
}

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
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(self)',
  }

  return {
    preview: { headers },
    plugins: [
      react(),
      {
        name: 'daywise-local-weather',
        configureServer(server) { server.middlewares.use(localWeather) },
        configurePreviewServer(server) { server.middlewares.use(localWeather) },
      },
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
