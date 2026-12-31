import { endpoints } from './endpoints.mts'
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { loadEnv } from 'vite'

const read = path => readFileSync('dist/' + path, 'utf8')
const files = readdirSync('dist', { recursive: true, withFileTypes: true })
const env = loadEnv('production', process.cwd(), 'VITE_')
endpoints(env)
const allowed = [env.VITE_NEON_AUTH_URL, env.VITE_NEON_DATA_API_URL]
const rules = read('_headers')
const expected = [
  '/*',
  "  Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' " +
    allowed.map(url => new URL(url).origin).join(' ') +
    "; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
  '  X-Content-Type-Options: nosniff',
  '  X-Frame-Options: DENY',
  '  Referrer-Policy: no-referrer',
  '  Permissions-Policy: camera=(), microphone=(), geolocation=(self)',
]
assert.ok(rules.trimEnd().replaceAll('\r', '') === expected.join('\n'), 'Unexpected release header policy')

const html = read('index.html')
const entry = html.match(/<script\b(?=[^>]*\btype="module")(?=[^>]*\bsrc="\/(assets\/[^"]+\.js)")[^>]*>/)?.[1]
assert.ok(entry && entry.startsWith('assets/'), 'Missing bundled module script')
assert.ok(existsSync('dist/' + entry), 'Bundled script file does not exist')
const js = read(entry)
for (const url of allowed) assert.ok(js.includes(url), 'Wrong endpoint in browser build')
for (const file of files) {
  if (file.isDirectory()) continue
  assert.doesNotMatch(file.name, /^(?:\.env|\.npmrc)|\.(?:map|key|pem|pfx|p12|sql(?:\.gz)?|zip|dump)$/i)
  if (!/\.(?:css|html|js)$/.test(file.name)) continue
  const contents = readFileSync(file.parentPath + '/' + file.name, 'utf8')
  if (file.name.endsWith('.css')) {
    assert.doesNotMatch(contents, /@font-face\s*\{[^}]*url\(\s*["']?data:/i,
      'Embedded font blocked by the release policy in ' + file.name)
    for (const [, asset] of contents.matchAll(/url\(\s*["']?\/(assets\/[\w.-]+\.woff2?)\b/gi)) {
      assert.ok(existsSync('dist/' + asset), 'Missing font file ' + asset)
    }
  }
  if (/Development security tests|Invalid\/Daywise_QA|df-test-panel|ds-test-panel|sourceMappingURL|-----BEGIN .*PRIVATE KEY|postgres(?:ql)?:\/\//i.test(contents)) {
    throw new Error('Unexpected debug or sensitive content in ' + file.name)
  }
}
console.log('PASS release headers, endpoints, entry point and artifact exclusions')
