import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { endpoints } from './endpoints.mts'

const auth = 'https://ep-alpha.neonauth.c-3.ap-southeast-1.aws.neon.tech/test/auth'
const data = auth.replace('.neonauth.', '.apirest.').replace('/auth', '/rest/v1')
const pair = { VITE_NEON_AUTH_URL: auth, VITE_NEON_DATA_API_URL: data }
endpoints(pair)
endpoints({ VITE_NEON_AUTH_URL: auth + '/', VITE_NEON_DATA_API_URL: data + '/' })
const invalid = [
  { VITE_NEON_AUTH_URL: '' }, { VITE_NEON_AUTH_URL: auth.replace('https:', 'http:') },
  { VITE_NEON_AUTH_URL: auth.replace('//', '//demo:demo@') },
  { VITE_NEON_AUTH_URL: auth.replace('neonauth', 'apirest') },
  { VITE_NEON_AUTH_URL: auth.replace('neon.tech', 'example.com') },
  { VITE_EXTRA: 'demo' },
  ...[data.replace('alpha', 'beta'), data.replace('c-3', 'c-4'),
    data.replace('test', 'different'), data.replace('apirest', 'neonauth'),
    data.replace('rest/v1', 'auth'), data + '?test', data + '#test',
    data.replace('tech/', 'tech:1234/'), data.replace('test', 'extra/test'),
  ].map(VITE_NEON_DATA_API_URL => ({ VITE_NEON_DATA_API_URL })),
]
for (const change of invalid) assert.throws(() => endpoints({ ...pair, ...change }))
console.log('PASS matched endpoints and', invalid.length, 'invalid configurations')

// Exercise the real checker on a synthetic distribution without modifying dist.
const cwd = mkdtempSync(join(tmpdir(), 'daywise-check-'))
const dir = join(cwd, 'dist')
const file = join(dir, '_headers')
const policy = [
  '/*',
  "  Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' " +
    new URL(auth).origin + ' ' + new URL(data).origin +
    "; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
  '  X-Content-Type-Options: nosniff',
  '  X-Frame-Options: DENY',
  '  Referrer-Policy: no-referrer',
  '  Permissions-Policy: camera=(), microphone=(), geolocation=(self)',
]
function run(reason) {
  const r = spawnSync(process.execPath, [resolve('scripts/check-release.mjs')], {
    cwd, env: { ...process.env, ...pair }, encoding: 'utf8',
  })
  assert.equal(r.status, reason ? 1 : 0, r.stderr)
  if (reason) assert.match(r.stderr, reason)
}
try {
  mkdirSync(join(dir, 'assets/nested'), { recursive: true })
  writeFileSync(join(dir, 'index.html'), '<script type="module" crossorigin src="/assets/main.js"></script>')
  writeFileSync(join(dir, 'assets/main.js'), JSON.stringify(pair))
  writeFileSync(file, policy.join('\n'))
  run()
  const css = join(dir, 'assets/nested/fonts.css')
  writeFileSync(css, '@font-face{font-family:Timer;src:url("data:font/woff2;base64,AAAA")}')
  run(/Embedded font blocked/)
  writeFileSync(css, '@font-face{font-family:Timer;src:url("/assets/timer.woff2")}')
  run(/Missing font file/)
  writeFileSync(join(dir, 'assets/timer.woff2'), 'fixture')
  run()
  for (const name of ['example.p12', 'example.sql.gz', 'EXAMPLE.P12', 'dump.SQL.GZ', 'key.pem', '.env.local']) {
    const path = join(dir, 'assets/nested', name)
    writeFileSync(path, 'synthetic marker')
    run(/doesNotMatch|not to match/)
    rmSync(path)
  }
  for (const line of policy) {
    writeFileSync(file, policy.filter(x => x !== line).join('\n'))
    run(/Unexpected release header policy/)
  }
  writeFileSync(file, policy.join('\n/private/*\n'))
  run(/Unexpected release header policy/)
  console.log('PASS six private file cases and seven header cases')
} finally {
  rmSync(cwd, { recursive: true, force: true })
}
