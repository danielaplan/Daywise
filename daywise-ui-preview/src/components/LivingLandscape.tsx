import type { Sky } from './LocalWeather'
import { getMoonPosition, getMoonIllumination, getMoonTimes } from 'suncalc'
import { useEffect, useRef, useState } from 'react'
import { useAppearance } from '../lib/appearance'
import './LivingLandscape.css'

// NOAA fractional-year solar equations, east-positive longitude and standard refraction.
// https://gml.noaa.gov/grad/solcalc/solareqns.PDF
function solarWindow(date: Date, lat: number, lon: number) {
  const rad = Math.PI / 180
  const day = 86400000
  const local = new Date(date.getTime() + lon * day / 360)
  const year = local.getUTCFullYear()
  const midnight = Math.floor(local.getTime() / day) * day
  const start = Date.UTC(year, 0, 1)
  const g = 2 * Math.PI * (midnight - start) / (Date.UTC(year + 1, 0, 1) - start)
  const { sin, cos, acos } = Math
  const eq = 229.18 * (.000075 + .001868*cos(g) - .032077*sin(g) - .014615*cos(2*g) - .040849*sin(2*g))
  const dec = .006918 - .399912*cos(g) + .070257*sin(g) - .006758*cos(2*g)
    + .000907*sin(2*g) - .002697*cos(3*g) + .00148*sin(3*g)
  const angle = (cos(90.833*rad) - sin(lat*rad)*sin(dec)) / (cos(lat*rad)*cos(dec))
  const noon = midnight + (720 - 4*lon - eq)*60000
  const half = acos(Math.max(-1, Math.min(1, angle))) / rad * 240000
  return { rise: noon-half, set: noon+half, polar: angle >= 1 ? -1 : angle <= -1 ? 1 : 0 }
}

// Map actual daylight and the adjacent night onto the existing artwork timeline.
function skyHour(date: Date, lat: number, lon: number) {
  const now = date.getTime()
  const { rise, set, polar } = solarWindow(date, lat, lon)
  if (polar) return polar > 0 ? 12 : 0
  if (now >= rise && now < set) return 5 + 14 * (now-rise)/(set-rise)
  const before = now < rise
  const adjacent = solarWindow(new Date(now + (before ? -86400000 : 86400000)), lat, lon)
  const dusk = before ? adjacent.set : set
  const dawn = before ? rise : adjacent.rise
  return (19 + 10 * (now-dusk)/(dawn-dusk)) % 24
}

const solarKey = 'daywise.solarLocation'
const solarEvent = 'daywise-solar-change'
export function readLocation(): [number, number] | null {
  try {
    const pair = JSON.parse(sessionStorage.getItem(solarKey) || 'null')
    if (Array.isArray(pair) && pair.length === 2 && pair.every(Number.isFinite)
      && Math.abs(pair[0]) <= 90 && Math.abs(pair[1]) <= 180) return [pair[0], pair[1]]
  } catch { /* Session storage may be disabled. */ }
  return null
}

export function SolarLocation() {
  const [location, setLocation] = useState(readLocation)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  function save(pair: [number, number] | null) {
    setBusy(false)
    try {
      if (pair) sessionStorage.setItem(solarKey, JSON.stringify(pair))
      else sessionStorage.removeItem(solarKey)
      setLocation(pair)
      setError('')
      window.dispatchEvent(new Event(solarEvent))
    } catch { setError('Allow session storage to use local daylight.') }
  }
  function locate() {
    const failed = () => { setBusy(false); setError('Location unavailable. Check browser permissions and try again.') }
    if (!navigator.geolocation) return failed()
    setBusy(true)
    navigator.geolocation.getCurrentPosition(({ coords }) => save([
      Number(coords.latitude.toFixed(2)), Number(coords.longitude.toFixed(2)),
    ]), failed, { timeout: 12000, maximumAge: 300000 })
  }
  const today = new Date()
  const sun = location && solarWindow(today, ...location)
  const moon = location && getMoonTimes(today, ...location, -today.getTimezoneOffset())
  const time = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  return <div className="ds-field">
    <strong>Local daylight</strong>
    <p className="ds-muted" role="status">{error || (sun
      ? sun.polar ? (sun.polar > 0 ? 'Continuous daylight' : 'Continuous night')
        : 'Sunrise ' + time(sun.rise) + ' · Sunset ' + time(sun.set) + ' (device time)'
      : 'Use sunrise and sunset for the landscape. Approximate location stays in this tab for this session.')}</p>
    {moon && <p className="ds-muted">
      Moonrise {moon.rise ? time(moon.rise.getTime()) : 'none today'} · Moonset {moon.set ? time(moon.set.getTime()) : 'none today'} · {Math.round(getMoonIllumination(today).fraction * 100)}% lit
    </p>}
    <button type="button" className="btn btn-secondary" disabled={busy} onClick={locate}>
      {busy ? 'Locating…' : location ? 'Update location' : 'Use my location'}
    </button>
    {location && <button type="button" className="text-link" disabled={busy} onClick={() => save(null)}>Forget location</button>}
  </div>
}

function localHour(date: Date, timezone?: string) {
  const location = readLocation()
  if (location) return skyHour(date, ...location)
  if (timezone) {
    try {
      const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
      }).formatToParts(date)
      return Number(parts.find(p => p.type === 'hour')?.value)
        + Number(parts.find(p => p.type === 'minute')?.value) / 60 + date.getSeconds() / 3600
    } catch { /* Fall back to device time for an unavailable timezone. */ }
  }
  return date.getHours() + date.getMinutes() / 60 + date.getSeconds() / 3600
}

export function landscapePeriod(date: Date, timezone?: string) {
  const hour = localHour(date, timezone)
  return hour < 5 || hour >= 19 ? 'night' : hour < 7 ? 'dawn' : hour < 11 ? 'morning' : hour < 14 ? 'midday' : hour < 17 ? 'afternoon' : 'evening'
}
const key = 'daywise.landscapeAnimation'
const eventName = 'daywise-landscape-change'
function readMotion() {
  try { return localStorage.getItem(key) !== 'off' } catch { return true }
}
export function useLandscapeMotion() {
  const [enabled, setEnabled] = useState(readMotion)
  useEffect(() => {
    const sync = () => setEnabled(readMotion())
    const custom = (event: Event) => setEnabled((event as CustomEvent<boolean>).detail)
    window.addEventListener('storage', sync)
    window.addEventListener(eventName, custom)
    return () => { window.removeEventListener('storage', sync); window.removeEventListener(eventName, custom) }
  }, [])
  function update(value: boolean) {
    setEnabled(value)
    try { localStorage.setItem(key, value ? 'on' : 'off') } catch { /* Session preference remains available. */ }
    window.dispatchEvent(new CustomEvent(eventName, { detail: value }))
  }
  return { enabled, update }
}
export function LandscapeMotionToggle() {
  const { enabled, update } = useLandscapeMotion()
  const isStatic = !enabled
  return (
    <label className="dw-landscape-toggle">
      Static landscape
      <span className="motion-state" aria-hidden="true">{isStatic ? 'On' : 'Off'}</span>
      <input type="checkbox" role="switch" checked={isStatic} onChange={e => update(!e.target.checked)} />
    </label>
  )
}
export default function LivingLandscape({ timezone, weather }: { timezone?: string; weather?: Sky }) {
  const { appearance } = useAppearance()
  const { enabled } = useLandscapeMotion()
  const [period, setPeriod] = useState(() => landscapePeriod(new Date(), timezone))
  const [systemDark, setSystemDark] = useState(() => matchMedia('(prefers-color-scheme: dark)').matches)
  const [reduced, setReduced] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches)
  const [visible, setVisible] = useState(() => !document.hidden)
  useEffect(() => {
    const dark = matchMedia('(prefers-color-scheme: dark)'), motion = matchMedia('(prefers-reduced-motion: reduce)')
    const refresh = () => { setPeriod(landscapePeriod(new Date(), timezone)); setVisible(!document.hidden); setSystemDark(dark.matches); setReduced(motion.matches) }
    window.addEventListener(solarEvent, refresh)
    refresh()
    // Time of day advances independently of the landscape motion preference.
    const timer = window.setInterval(refresh, 5_000)
    document.addEventListener('visibilitychange', refresh); window.addEventListener('focus', refresh)
    dark.addEventListener('change', refresh); motion.addEventListener('change', refresh)
    return () => { window.removeEventListener(solarEvent, refresh); clearInterval(timer); document.removeEventListener('visibilitychange', refresh); window.removeEventListener('focus', refresh); dark.removeEventListener('change', refresh); motion.removeEventListener('change', refresh) }
  }, [timezone])
  const theme = appearance === 'dark' || (appearance === 'system' && systemDark) ? 'dark' : 'light'
  const animated = enabled && !reduced && visible
  const src = `${import.meta.env.BASE_URL}landscape/${period}-${theme}-${animated ? 'animated' : 'static'}.svg`
  const container = useRef<HTMLDivElement>(null)
  const current = useRef<ReturnType<typeof mountScene> | null>(null)
  useEffect(() => {
    const root = container.current!
    const controller = new AbortController()
    let frame = 0
    let clock: number | undefined
    let next: HTMLDivElement | undefined
    async function load() {
      const response = await fetch(src, { signal: controller.signal })
      if (!response.ok) throw new Error('Landscape unavailable')
      const text = await response.text()
      if (controller.signal.aborted) return
      const host = document.createElement('div')
      next = host
      const scene = mountScene(host, text)
      scene.setWeather(weather, animated)
      const previous = current.current
      const position = () => {
        const date = new Date()
        placeAtHour(scene, localHour(date, timezone))
        scene.moon(date, readLocation())
      }
      position()
      window.addEventListener(solarEvent, position, { signal: controller.signal })
      window.addEventListener('focus', position, { signal: controller.signal })
      if (root.closest('.welcome-scene')) {
        host.shadowRoot?.querySelector('svg')?.setAttribute('preserveAspectRatio', 'xMaxYMid slice')
      }
      if (!previous) root.replaceChildren(host)
      else root.append(host)
      const finish = () => {
        previous?.host.remove()
        current.current = scene
        position()
        if (!document.hidden) clock = window.setInterval(position, animated ? 1000 : 60000)
      }
      if (!previous || !animated || previous.night === scene.night && previous.x === scene.x) return finish()
      const start = performance.now()
      let lastSecond = 0
      function draw() {
        const t = Math.min(1, (performance.now() - start) / 8000)
        const second = Math.floor(t * 8)
        if (second !== lastSecond) {
          position()
          lastSecond = second
        }
        scene.host.style.opacity = String(t * t * (3 - 2 * t))
        if (t < 1) frame = requestAnimationFrame(draw)
        else finish()
      }
      draw()
    }
    load().catch(() => {
      if (!controller.signal.aborted && !current.current) {
        const fallback = new Image()
        fallback.src = src
        fallback.alt = ''
        root.replaceChildren(fallback)
      }
    })
    return () => {
      window.clearInterval(clock)
      controller.abort()
      cancelAnimationFrame(frame)
      if (next !== current.current?.host) next?.remove()
    }
  }, [src, animated, timezone, weather])
  return <div ref={container} className="dw-living-landscape" aria-hidden="true" />
}

function mountScene(host: HTMLElement, text: string) {
  const svg = new DOMParser().parseFromString(text, 'image/svg+xml').documentElement
  if (svg.localName !== 'svg') throw new Error('Invalid landscape')
  const body = svg.querySelector<SVGGElement>('#celestial')!
  const reflection = svg.querySelector<SVGGElement>('#lake-light')!
  const x = Number(body.getAttribute('data-x'))
  const y = Number(body.getAttribute('data-y'))
  const [dx, dy] = body.getAttribute('data-offset')!.split(' ').map(Number)
  const night = !!svg.querySelector('#night-stars')
  svg.setAttribute('width', '100%')
  svg.setAttribute('height', '100%')
  svg.setAttribute('style', 'display:block;overflow:visible')
  host.attachShadow({mode:'open'}).append(svg)
  return {host, x, y, night, setWeather: weatherLayer(svg), moon: lunarLayer(svg, night), move(px: number, py: number, strength: number) {
    body.setAttribute('transform', 'translate(' + (dx + px - x) + ' ' + (dy + py - y) + ')')
    reflection.setAttribute('transform', 'translate(' + (px - 695) + ' 0)')
    reflection.style.opacity = String(strength * Number(reflection.getAttribute('opacity')))
  }}
}

function placeAtHour(scene: ReturnType<typeof mountScene>, hour: number) {
  // Unwrap midnight so the moon follows a single continuous 7 PM–5 AM arc.
  const elapsed = scene.night ? (hour + 5) % 24 : hour - 5
  const t = Math.max(0, Math.min(1, elapsed / (scene.night ? 10 : 14)))
  const altitude = Math.sin(Math.PI * t)
  const x = 589 + 216 * t
  // The tallest ridge in this corridor starts at y=185. Reserve the full
  // disc radius plus a gap even at the lowest visible point of the arc.
  const low = scene.night ? 121 : 104
  const y = low - (low - 78) * altitude
  scene.move(x, y, Math.min(1, altitude * 3.5))
}

function lunarLayer(svg: Element, night: boolean) {
  const ns = 'http://www.w3.org/2000/svg'
  const original = svg.querySelector<SVGGElement>('#celestial')!
  const water = svg.querySelector<SVGGElement>('#lake-light')!
  const group = document.createElementNS(ns, 'g')
  const glow = document.createElementNS(ns, 'circle')
  const face = document.createElementNS(ns, 'path')
  group.id = 'live-moon'
  glow.setAttribute('fill', 'url(#moon-halo)')
  glow.setAttribute('r', '156')
  const shadow = document.createElementNS(ns, 'circle')
  shadow.setAttribute('fill', 'url(#moon-shadow)')
  shadow.setAttribute('r', '49')
  const clip = document.createElementNS(ns, 'clipPath')
  clip.id = 'lunar-phase'
  clip.append(face)
  const surface = document.createElementNS(ns, 'use')
  surface.setAttribute('href', '#lunar-surface')
  surface.setAttribute('clip-path', 'url(#lunar-phase)')
  const limb = document.createElementNS(ns, 'g')
  limb.setAttribute('filter', 'url(#moon-soft)')
  limb.append(surface)
  group.append(clip, glow, shadow, limb)
  original.after(group)
  return (date: Date, point: [number, number] | null) => {
    const light = getMoonIllumination(date)
    if (night) original.style.display = 'none'
    const pos = point ? getMoonPosition(date, ...point) : null
    const above = !pos || pos.altitude + .2725 * Math.asin(6378.14 / pos.distance) * 180 / Math.PI + .09 >= 0
    const visible = above && (night || !!point) && light.fraction > .001
    group.style.display = visible ? '' : 'none'
    const rad = Math.PI / 180
    const alt = pos ? Math.max(0, pos.altitude) : 0
    const x = pos ? 695 - 110 * Math.sin(pos.azimuth * rad) * Math.cos(alt * rad) : 0
    const elevation = Math.sin(alt * rad)
    const y = 121 - 43 * elevation
    const tilt = -90 - light.angle + (pos?.parallacticAngle ?? 0)
    const phase = light.fraction
    const brightSide = (1 - phase) * 26 * Math.cos(tilt * rad)
    if (night) {
      // The reflection follows the bright limb, narrowing as the moon wanes.
      const center = pos ? x : 695 + original.transform.baseVal.getItem(0).matrix.e
      const width = .27 + .73 * Math.sqrt(phase)
      water.setAttribute('transform', 'translate(' + (center + brightSide) + ' 0) scale(' + width + ' 1) translate(-695 0)')
      const elevationLight = pos ? Math.min(1, alt / 14) : .86
      water.style.opacity = String(visible ? Math.pow(phase,.8) * elevationLight : 0)
    }
    if (!visible) return
    const transform = pos ? 'translate(' + x + ' ' + y + ')' :
      original.getAttribute('transform') + ' translate(695 100)'
    const scale = pos ? 384400 / pos.distance : 1
    group.setAttribute('transform', transform + ' rotate(' + tilt + ') scale(' + scale + ')')
    group.setAttribute('opacity', night ? '1' : '.51')
    shadow.setAttribute('opacity', night ? '.68' : '0')
    glow.setAttribute('cx', String(26 * (1 - phase)))
    glow.setAttribute('opacity', String(night ? .65 * Math.sqrt(phase) : 0))
    const r = 48
    const k = 1 - 2 * light.fraction
    face.setAttribute('d', 'M0 ' + -r + ' A' + r + ' ' + r + ' 0 0 1 0 ' + r +
      ' A' + Math.abs(k*r) + ' ' + r + ' 0 0 ' + (k < 0 ? 1 : 0) + ' 0 ' + -r + 'Z')
  }
}

// Weather stays inside the artwork so the text and controls remain unobstructed.
function weatherLayer(svg: Element) {
  const ns = 'http://www.w3.org/2000/svg'
  const sky = document.createElementNS(ns,'g')
  const front = document.createElementNS(ns,'g')
  const clouds = svg.querySelector('g[fill="url(#vapor)"]')!
  clouds.after(sky)
  svg.querySelector('rect[fill="url(#fade)"]')!.before(front)
  const night = !!svg.querySelector('#night-stars')
  function add(parent: Element, tag: string, attrs: Record<string, string | number>) {
    const node = document.createElementNS(ns,tag)
    for (const [k,v] of Object.entries(attrs)) node.setAttribute(k,String(v))
    parent.append(node)
    return node
  }
  return (kind: Sky | undefined, moving: boolean) => {
    sky.replaceChildren()
    front.replaceChildren()
    const wet = kind === 'rain' || kind === 'storm'
    const snow = kind === 'snow'
    const thick = wet || snow || kind === 'cloudy' || kind === 'fog'
    const density = !kind ? 0 : kind === 'clear' ? 0 : kind === 'partly' ? .26 : kind === 'storm' ? .93 : wet ? .83 : .68
    clouds.setAttribute('opacity',kind === 'clear' ? '.16' : night ? '.34' : '.56')
    svg.querySelector('#bird-layer')?.setAttribute('opacity', thick ? '0' : '1')
    svg.querySelector('#lake-light')?.setAttribute('filter', thick ? 'saturate(.3) brightness(.8)' : 'none')
    if (!density) return
    const shade = night ? '#192d42' : wet ? '#526978' : '#a2b5bf'
    add(sky,'rect',{x:0,y:-600,width:1000,height:940,fill:shade,opacity:density})
    for(let i=0;i<(thick?4:2);i++){
      const layer = add(sky,'g',{opacity:thick ? .54 : .44,fill:night?'#526576':wet?'#96a7b1':'#edf0eb'})
      const y = (thick ? -40 : 32) + i*49
      for(let j=-1;j<=3;j++){
        const x = j*390 + i*112%300
        add(layer,'path',{transform:'translate('+x+' '+y+')',d:'M-55 8 Q-4 7 24 -6 Q67 -34 99 -21 C128 -61 201 -57 226 -22 Q254 -28 281 -10 Q324 6 385 9 Q252 21 121 13Z'})
      }
      if(moving)add(layer,'animateTransform',{attributeName:'transform',type:'translate',from:'0 0',to:'-390 0',dur:(wet?46:105)-i*7+'s',repeatCount:'indefinite'})
    }
    if(thick)add(front,'rect',{x:0,y:-600,width:1000,height:1560,fill:kind==='fog'?'#c6d2d1':shade,opacity:kind==='fog' ? .47 : .16})
    if(!wet&&!snow)return
    for(let i=0;i<3;i++){
      const group=add(front,'g',{stroke:'#eff8ff','stroke-linecap':'round','stroke-width':snow?2+i:.75+i*.25,opacity:.24+i*.11})
      let marks=''
      for(let n=0;n<(snow?18:39);n++){
        const x=100+(n*139+i*87)%1080,y=(n*83+n*n*7+i*47)%200
        marks+='M'+x+' '+y+(snow?'l.1 .1':'l-3 '+(9+i*3))
      }
      for(let row=-4;row<=4;row++)add(group,'path',{d:marks,transform:'translate('+(-row*44)+' '+(row*200)+')'})
      if(moving)add(group,'animateTransform',{attributeName:'transform',type:'translate',from:'0 0',to:'-44 200',dur:(snow?8-i:1.38-i*.26)+'s',repeatCount:'indefinite'})
    }
  }
}
