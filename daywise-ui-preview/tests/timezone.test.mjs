// Run with Node 24: node --test tests/timezone.test.mjs
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import test from 'node:test'
import { dateInTimeZone, timeGreeting } from '../src/types/daywise.ts'

// Intercept imports before loading the API so tests never construct a real client.
let client
export const neon = {
  from: table => client.from(table),
  rpc: (...args) => client.rpc(...args),
}
const hooks = registerHooks({
  resolve(name, context, next) {
    if (name === './neon') return { shortCircuit: true, url: 'data:text/javascript,export const neon = globalThis.timezoneTestClient' }
    if (name === '../types/daywise') return next(name + '.ts', context)
    return next(name, context)
  },
})
globalThis.timezoneTestClient = neon
const { loadWorkspace } = await import('../src/lib/daywiseApi.ts')
delete globalThis.timezoneTestClient
hooks.deregister()

const manila = { timezone: 'Asia/Manila', week_starts_on: 1 }
const utc = { timezone: 'UTC', week_starts_on: 7 }

function setup(t, rows, zone = 'Asia/Manila', rpc = () => ({})) {
  t.mock.method(Intl.DateTimeFormat.prototype, 'resolvedOptions', () => ({ timeZone: zone }))
  client = {
    from: table => ({
      select: () => table === 'user_settings'
        ? { maybeSingle: async () => {
            const row = rows.shift()
            if (row instanceof Error) throw row
            return row?.error ? row : { data: row }
          } }
        : { data: [] },
    }),
    rpc: t.mock.fn(rpc),
  }
  return client.rpc.mock
}

test('fresh account initializes once and uses Manila for the evening greeting', async t => {
  const calls = setup(t, [null, manila])
  const data = await loadWorkspace(() => true)
  assert.deepEqual(calls.calls.map(c => c.arguments), [
    ['initialize_user_settings', { p_timezone: 'Asia/Manila', p_week_starts_on: 1 }],
  ])
  assert.equal(data.hasSettings, true)
  const instant = new Date('2026-12-23T10:00:00Z')
  assert.equal(timeGreeting('UTC', instant), 'Good morning')
  assert.equal(timeGreeting(data.timezone, instant), 'Good evening')
})

test('saved UTC and Sunday are preserved', async t => {
  const calls = setup(t, [utc])
  const data = await loadWorkspace(() => true)
  assert.equal(calls.callCount(), 0)
  assert.equal(data.timezone, 'UTC')
  assert.equal(data.weekStartsOn, 7)
})

test('a concurrent save wins even after a lost RPC response', async t => {
  setup(t, [null, utc], 'Asia/Manila', () => { throw Error('offline') })
  const data = await loadWorkspace(() => true)
  assert.equal(data.timezone, 'UTC')
  assert.equal(data.weekStartsOn, 7)
})

test('a stale request cannot initialize settings', async t => {
  const calls = setup(t, [null])
  await loadWorkspace(() => false)
  assert.equal(calls.callCount(), 0)
})

for (const zone of ['', 'Invalid/Zone', '+08:00']) {
  test('never save an invalid device zone or invented UTC: ' + zone, async t => {
    const calls = setup(t, [null], zone)
    const data = await loadWorkspace(() => true)
    assert.equal(calls.callCount(), 0)
    assert.equal(data.hasSettings, false)
    assert.equal(data.timezone, 'UTC')
  })
}

for (const result of [null, new Error('offline'), { error: { message: 'retry' } }]) {
  test('temporary device time after failed initialization and reread ' + String(result), async t => {
    setup(t, [null, result], 'Asia/Manila', () => ({ error: { message: 'retry' } }))
    const data = await loadWorkspace(() => true)
    assert.equal(data.hasSettings, false)
    assert.equal(data.timezone, 'Asia/Manila')
  })
}

test('Manila greeting boundaries and date rollover', () => {
  for (const [time, greeting] of [
    ['03:59', 'morning'], ['04:00', 'afternoon'], ['08:59', 'afternoon'],
    ['09:00', 'evening'], ['15:59', 'evening'], ['16:00', 'morning'],
  ]) {
    const now = new Date('2026-12-23T' + time + ':00Z')
    assert.equal(timeGreeting(manila.timezone, now), 'Good ' + greeting)
    assert.equal(dateInTimeZone(manila.timezone, now), time === '16:00' ? '2026-12-24' : '2026-12-23')
  }
})
