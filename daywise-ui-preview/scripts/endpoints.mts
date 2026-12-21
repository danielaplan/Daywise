// Daywise supports the paired Neon service hosts used by this application.
function parseEndpoint(value: string | undefined, service: string, suffix: string) {
  const url = value && URL.parse(value)
  if (!url || value !== url.href || url.protocol !== 'https:' ||
      url.port || url.username || url.password || /[?#]/.test(value)) {
    throw new Error('Expected a canonical public HTTPS Neon URL')
  }
  const [id, label, ...region] = url.hostname.split('.')
  const domain = region.join('.')
  const path = url.pathname.replace(/\/$/, '')
  const db = path.slice(0, -suffix.length)
  if (!/^ep-[a-z0-9-]+$/.test(id) || label !== service ||
      !/^(?:[a-z0-9-]+\.)+neon\.tech$/.test(domain) ||
      !path.endsWith(suffix) || !/^\/[A-Za-z0-9_-]+$/.test(db)) {
    throw new Error('Unexpected Neon service, domain or database path')
  }
  return { id, domain, db, origin: url.origin }
}

export function endpoints(env: Record<string, string>) {
  const { VITE_NEON_AUTH_URL, VITE_NEON_DATA_API_URL, ...extra } = env
  if (Object.keys(extra).length) throw new Error('Only the two public Neon URLs may use the VITE_ prefix.')
  const auth = parseEndpoint(VITE_NEON_AUTH_URL, 'neonauth', '/auth')
  const data = parseEndpoint(VITE_NEON_DATA_API_URL, 'apirest', '/rest/v1')
  if (auth.id !== data.id || auth.domain !== data.domain || auth.db !== data.db) {
    throw new Error('Neon services must share an endpoint, region and database')
  }
  return { auth: auth.origin, data: data.origin }
}
