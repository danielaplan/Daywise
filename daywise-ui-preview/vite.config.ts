import { weather } from './weather/service.ts'
import type { Connect } from 'vite'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

import { endpoints } from './scripts/endpoints.mts'

// Keep the browser same-origin. Forward only public weather inputs, never app headers.
const sharedEndpoint = 'https://daywise-5fe.pages.dev/api/weather'
async function sharedWeather(body:string) {
  let input:unknown
  try { input = JSON.parse(body) } catch { return }
  const coords = Array.isArray(input) && (input.length===2 || (input.length===3 && input[2]==='air'))
  if (coords && Array.isArray(input)) {
    if (!input.slice(0,2).every(Number.isFinite) || Math.abs(input[0])>90 || Math.abs(input[1])>180) return
    input = [Math.round(input[0]*10)/10, Math.round(input[1]*10)/10, ...input.slice(2)]
  } else if (typeof input !== 'string' || !/^[\p{L}\p{M} .’'-]{2,48}$/u.test(input)) return
  try {
    const response = await fetch(sharedEndpoint, {
      method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify(input),
      redirect:'error', signal:AbortSignal.timeout(8500)
    })
    if (response.status===429) return Response.json({}, {status:429,headers:{'Retry-After':'60'}})
    if (!response.ok || !response.headers.get('content-type')?.includes('application/json')) return
    const data = await response.json() as {days?:unknown;hours?:unknown;atmosphere?:unknown;cities?:unknown;aqi?:number}
    if (typeof input==='string' ? !Array.isArray(data.cities) :
        Array.isArray(input) && input.length===3 ? !Number.isFinite(data.aqi) :
        !Array.isArray(data.days) || !Array.isArray(data.hours) || !data.atmosphere) return
    return Response.json(data,{headers:{'Cache-Control':'private, no-store','X-Weather-Cache':response.headers.get('X-Weather-Cache') || 'shared'}})
  } catch { return }
}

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
    if ((req.headers.origin && req.headers.origin !== origin) || req.headers['content-type']?.split(';')[0] !== 'application/json') {
      res.writeHead(403).end()
      return
    }
    const response = await sharedWeather(body) ?? await weather(new Request(origin+'/api/weather', {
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
    // The release policy permits only same-origin fonts, including small subsets.
    build: {
      assetsInlineLimit: file => /\.woff2?$/i.test(file) ? false : undefined,
      // Allow repeat visits to reuse React when only application code changes.
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [{ name: 'react-runtime', test: /[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/ }],
          },
        },
      },
    },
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
