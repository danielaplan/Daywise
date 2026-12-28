import { reserveOpenMeteo, type WeatherQuota } from './quota.ts'
import { fetchWeather, fetchNorway } from './providers.ts'

interface KV {
  get(key: string): Promise<string | null>
  put(key: string, value: string, options: {expirationTtl: number}): Promise<void>
}
interface Edge {
  match(url: string): Promise<Response | undefined>
  put(url: string, response: Response): Promise<void>
}
type Source = 'Open-Meteo' | 'MET Norway'
type Reading = Awaited<ReturnType<typeof fetchWeather>> & {source: Source; at: number}
type Store = { quota?: WeatherQuota; kv?: KV; edge?: Edge; origin: string; client: string }
const fresh = 1800
const lifetime = 7200
const memory = new Map<string, Reading>()
const requests = new Map<string, {until:number; count:number}>()
const cooldown = new Map<string, number>()
const pending = new Map<string, Promise<Reading | null>>()

function bounded<T>(map: Map<string,T>, key:string, value:T) {
  if (map.size >= 2048) map.delete(map.keys().next().value!)
  map.set(key,value)
}

// Local burst guard. Never store an IP in KV, cache keys or weather logs.
function permit(id: string, limit:number, windowMs=60000) {
  let bucket = requests.get(id)
  if (!bucket || bucket.until <= Date.now()) {
    bucket = {until:Date.now()+windowMs,count:0}
    bounded(requests,id,bucket)
  }
  return ++bucket.count <= limit
}

function log(event:string, source?:Source) {
  console.info(JSON.stringify({service:'daywise-weather',event,source}))
}

function reply(code:number, body:object, state:string) {
  log(state)
  return Response.json(body, {status:code, headers:{
    'Cache-Control':'private, no-store', 'X-Weather-Cache':state,
    'X-Content-Type-Options':'nosniff',
    ...(code===429 ? {'Retry-After':'60'} : {})
  }})
}

function age(data:Reading) { return (Date.now()-data.at)/1000 }

async function edgeWrite(store:Store, url:string, data:Reading) {
  const ttl = Math.floor(fresh-age(data))
  if (!store.edge || ttl<1) return
  try {
    await store.edge.put(url,Response.json(data,{headers:{'Cache-Control':'public, max-age='+ttl}}))
  } catch { log('edge-write-error') }
}

async function refresh(store:Store, key:string, url:string, lat:number, lon:number) {
  for (const source of ['Open-Meteo','MET Norway'] as const) {
    const pause = 'pause:'+source
    if ((cooldown.get(pause) || 0)>Date.now()) continue
    try {
      const until = Number(await store.kv?.get(pause))
      if (until>Date.now()) { cooldown.set(pause,until); continue }
    } catch { log('kv-read-error') }
    if (!permit('upstream',24) || !permit('hour:'+source,300,3600000)) { log('upstream-throttled',source); continue }
    if (source === 'Open-Meteo') {
      const reservation = await reserveOpenMeteo(store.quota)
      if (reservation !== 'reserved') {
        log(reservation,source)
        // Avoid hammering D1 when full. The provider fallback remains available.
        cooldown.set(pause,Date.now()+60000)
        continue
      }
    }
    const controller = new AbortController()
    const timeout = setTimeout(()=>controller.abort(),4500)
    let data:Reading
    try {
      log('upstream-request',source)
      const load = source==='Open-Meteo' ? fetchWeather : fetchNorway
      const result = await load(lat,lon,controller.signal)
      data = {...result,source,at:Date.now()}
    } catch (error) {
      const limited = error instanceof Error && error.message.includes('limit reached')
      const seconds = limited ? 1800 : 60
      const until = Date.now()+seconds*1000
      cooldown.set(pause,until)
      log(limited?'provider-limited':'provider-error',source)
      if (limited) {
        try { await store.kv?.put(pause,String(until),{expirationTtl:seconds}) }
        catch { log('kv-write-error') }
      }
      continue
    } finally { clearTimeout(timeout) }
    log('provider-success',source)
    bounded(memory,key,data)
    await Promise.all([
      edgeWrite(store,url,data),
      store.kv?.put(key,JSON.stringify(data),{expirationTtl:lifetime}).catch(()=>log('kv-write-error'))
    ])
    return data
  }
  return null
}

export async function weather(request:Request,store:Store) {
  if (request.method!=='POST') return reply(405,{},'method')
  if (!permit('client:'+store.client,12)) return reply(429,{},'rate-limited')
  const origin=request.headers.get('origin')
  if (origin && origin!==store.origin) return reply(403,{},'origin')
  if (request.headers.get('content-type')?.split(';')[0]!=='application/json' ||
      Number(request.headers.get('content-length') || 0)>128) return reply(400,{},'invalid')
  // Chunked requests can omit Content-Length. Bound those before parsing too.
  const reader=request.body?.getReader()
  if (!reader) return reply(400,{},'invalid')
  const bytes=new Uint8Array(128)
  let size=0
  let body:unknown
  try {
    while (true) {
      const chunk=await reader.read()
      if (chunk.done) break
      if (size+chunk.value.length>bytes.length) {
        await reader.cancel()
        return reply(413,{},'oversize')
      }
      bytes.set(chunk.value,size)
      size+=chunk.value.length
    }
    body=JSON.parse(new TextDecoder().decode(bytes.subarray(0,size)))
  } catch { return reply(400,{},'invalid') }
  if (!Array.isArray(body) || body.length!==2 || !body.every(Number.isFinite) ||
      Math.abs(body[0])>90 || Math.abs(body[1])>180) return reply(400,{},'invalid')
  const [lat,lon] = body.map(v=>Math.round(v*10)/10)
  const key='weather-v1:'+lat+':'+lon
  const url=store.origin+'/_weather-cache/'+key
  const send=(data:Reading,state:string)=>reply(200,{...data,stale:state==='stale'},state)
  let data=memory.get(key)
  if (data && age(data)<fresh) return send(data,'memory')
  try {
    const hit=await store.edge?.match(url)
    if (hit) {
      const record=await hit.json() as Reading
      if (age(record)<fresh) return send(record,'edge')
    }
  } catch { log('edge-read-error') }
  try {
    const shared=await store.kv?.get(key)
    if (shared) {
      const record=JSON.parse(shared) as Reading
      if (!data || record.at>data.at) data=record
      if (age(data)<fresh) {
        bounded(memory,key,data)
        await edgeWrite(store,url,data)
        return send(data,'kv')
      }
    }
  } catch { log('kv-read-error') }
  const running=pending.get(key)
  if (!running && permit('miss:'+store.client,4) && permit('hourly-miss:'+store.client,20,3600000)) {
    pending.set(key,refresh(store,key,url,lat,lon).finally(()=>pending.delete(key)))
  }
  const result=await (running || pending.get(key))
  if (result) return send(result,running?'joined':'miss')
  if (result===undefined) log('client-miss-throttled')
  if (data && age(data)<lifetime) return send(data,'stale')
  return result===undefined ? reply(429,{},'miss-limited') : reply(503,{},'unavailable')
}
