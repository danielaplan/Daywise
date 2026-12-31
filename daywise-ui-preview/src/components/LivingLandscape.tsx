import type { Atmosphere } from '../../weather/providers'
import type { Sky } from './LocalWeather'
import { getMoonPosition, getMoonIllumination, getMoonTimes } from 'suncalc'
import { useEffect, useRef, useState } from 'react'
import { useAppearance } from '../lib/appearance'
import './LivingLandscape.css'

// NOAA fractional-year solar equations, east-positive longitude and standard refraction.
// https://gml.noaa.gov/grad/solcalc/solareqns.PDF
export function solarWindow(date: Date, lat: number, lon: number) {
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
export default function LivingLandscape({ timezone, weather, wind, cover, atmosphere }: { atmosphere?: Atmosphere; timezone?: string; weather?: Sky; wind?: number; cover?: number }) {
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
  const weatherMoving = !reduced && visible
  const src = `${import.meta.env.BASE_URL}landscape/${period}-${theme}-${animated ? 'animated' : 'static'}.svg`
  const container = useRef<HTMLDivElement>(null)
  const current = useRef<ReturnType<typeof mountScene> | null>(null)
  // Keep both layers aligned during a crossfade, including on orientation changes.
  useEffect(() => {
    const root = container.current!
    if (!root.closest('.daily-banner')) return
    const frame = () => {
      for (const host of root.children) frameBanner(root, host)
    }
    const observer = new ResizeObserver(frame)
    observer.observe(root)
    window.addEventListener('resize', frame)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', frame)
    }
  }, [])
  useEffect(() => {
    const root = container.current!
    const controller = new AbortController()
    let frame = 0
    let clock: number | undefined
    let next: HTMLDivElement | undefined
    async function load() {
      const text = await sceneSource(src, controller.signal)
      if (controller.signal.aborted) return
      const host = document.createElement('div')
      next = host
      const scene = mountScene(host, text)
      if (weather) scene.setWeather(weather, weatherMoving, wind, cover, atmosphere)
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
      const banner = root.closest<HTMLElement>('.daily-banner')
      if (banner) {
        frameBanner(root, host)
        // Continue the SVG palette to the edges even when the task stack grows.
        const sky = host.shadowRoot?.querySelector('#sky stop')?.getAttribute('stop-color')
        const forest = host.shadowRoot?.querySelector('#west-grove')?.previousElementSibling?.getAttribute('fill')
        if (sky && forest) {
          banner.style.setProperty('--phone-sky', sky)
          banner.style.setProperty('--phone-forest', forest)
        }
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
  }, [src, animated, timezone, weather, weatherMoving, wind, cover, atmosphere])
  return <div ref={container} data-still={!enabled && !weather && (period === 'morning' || period === 'night') ? period : undefined} className="dw-living-landscape" aria-hidden="true" />
}

// Separate compositions share the same animated layers and celestial coordinates.
// The original desktop file includes a horizontal paper wash. Stacked views
// instead fade into the live theme using the banner mask.
const bannerViews = {
  compact: '38 -360 960 1250',
  phone: '78 -330 920 1180',
  // Extend the existing sky and woodland, preserving the lake's scale.
  tablet: '1 -322 998 930',
  landscape: '410 -40 588 476',
  desktop: '0 0 1000 360',
} as const

function frameBanner(root: Element, host: Element) {
  const svg = host.shadowRoot?.querySelector('svg')
  if (!svg) return
  const key = getComputedStyle(root).getPropertyValue('--scene-frame').trim()
  const view = Object.hasOwn(bannerViews, key) ? key as keyof typeof bannerViews : 'desktop'
  if (svg.dataset.frame === view) return
  svg.dataset.frame = view
  const grove = svg.querySelector<SVGGElement>('#west-grove')
  if (grove) {
    // Anchor the trail beside the bridge, clear of the cabin at x=511.
    grove.style.display = ''
    if (view === 'desktop') grove.setAttribute('transform', 'translate(238 134) scale(.59)')
    else if (view === 'landscape') grove.setAttribute('transform', 'translate(344 205) scale(.36)')
    else grove.removeAttribute('transform')
  }
  svg.setAttribute('viewBox', bannerViews[view])
  svg.setAttribute('preserveAspectRatio', view === 'desktop' ? 'xMaxYMid meet' : 'xMidYMid slice')
  svg.style.overflow = view === 'desktop' ? 'visible' : 'hidden'
  const wash = svg.querySelector<SVGRectElement>('rect[fill="url(#fade)"]')
  if (wash) wash.style.display = view === 'desktop' ? '' : 'none'
}

// Reuse the last two SVG sources across page visits, never their live DOM or timers.
const sceneSources = new Map<string, string>()
async function sceneSource(src: string, signal: AbortSignal) {
  const cached = sceneSources.get(src)
  if (cached) return cached
  const response = await fetch(src, { signal })
  if (!response.ok) throw new Error('Landscape unavailable')
  const text = await response.text()
  if (!signal.aborted && /<svg\b/i.test(text)) {
    if (sceneSources.size >= 2) sceneSources.delete(sceneSources.keys().next().value!)
    sceneSources.set(src, text)
  }
  return text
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
  enhanceLandscape(svg, night)
  const cast = finishScenery(svg, night)
  host.attachShadow({mode:'open'}).append(svg)
  return {host, x, y, night, setWeather: weatherLayer(svg), moon: lunarLayer(svg, night), move(px: number, py: number, strength: number) {
    cast(px, py)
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
  return (kind: Sky | undefined, moving: boolean, wind = 10, cover?: number, air?: Atmosphere) => {
    sky.replaceChildren()
    front.replaceChildren()
    const wet = kind === 'rain' || kind === 'storm'
    const snow = kind === 'snow'
    const thick = wet || snow || kind === 'cloudy' || kind === 'fog'
    const breeze = Math.max(.45, Math.min(2, .55 + wind / 22))
    const east = Math.sin((air?.direction ?? 90)*Math.PI/180)
    const drift = Math.round(44 * breeze * east)
    const gust = Math.max(0,Math.min(1,((air?.gust ?? wind)-wind)/45))
    // Scale from the authored wind curves, never from a previous forecast.
    const flex = Math.min(1.5, .54 + breeze * .46 + gust * .24)
    for (const motion of svg.querySelectorAll('animateTransform[type="skewX"]')) {
      const values = motion.getAttribute('values')
      if (!values) continue
      motion.setAttribute('values',values.split(';').map(v => (Number(v)*flex).toFixed(2)).join(';'))
    }
    svg.querySelector('#ground-shadows')?.setAttribute('opacity', thick ? '.38' : '.9')
    const mist = Math.max(0,1-(air?.visibility ?? 20000)/12000)
    const intensity = air?.rain == null ? 1 : Math.min(1.8,.4+air.rain*.4)
    if (mist) add(front,'rect',{x:0,y:-500,width:1000,height:1450,fill:night?'#758997':'#ecf4ed',opacity:mist*.33})
    if (!night && air?.light != null) add(sky,'rect',{x:0,y:-600,width:1000,height:940,fill:'#ffdb89',opacity:Math.min(.13,air.light/7000)})
    const base = !kind ? 0 : kind === 'clear' ? 0 : kind === 'partly' ? .26 : kind === 'storm' ? .93 : wet ? .83 : .68
    const fraction = cover === undefined ? undefined : Math.max(0, Math.min(1, cover / 100))
    const density = fraction === undefined || thick ? base : fraction * .58
    const cloudOpacity = fraction === undefined ? (kind === 'clear' ? .16 : night ? .34 : .56)
      : (.08 + fraction * .65) * (night ? .7 : 1)
    clouds.setAttribute('opacity', String(cloudOpacity))
    svg.querySelector('#bird-layer')?.setAttribute('opacity', thick ? '0' : '1')
    svg.querySelector('#lake-light')?.setAttribute('filter', thick ? 'saturate(.3) brightness(.8)' : 'none')
    if (!density) return
    const shade = night ? '#192d42' : wet ? '#526978' : '#a2b5bf'
    add(sky,'rect',{x:0,y:-600,width:1000,height:940,fill:shade,opacity:density})
    for(let i=0;i<(thick?4:2);i++){
      const depth = (air?.layers?.[Math.min(i,2)] ?? 100)/100
      const layer = add(sky,'g',{opacity:(.2+.8*depth)*(thick ? .54 : Math.min(.44, density * 1.6)),fill:night?'#526576':wet?'#96a7b1':'#edf0eb'})
      const y = (thick ? -40 : 32) + i*49
      for(let j=-2;j<=4;j++){
        const x = j*390 + i*112%300
        add(layer,'path',{transform:'translate('+x+' '+y+')',d:'M-55 8 Q-4 7 24 -6 Q67 -34 99 -21 C128 -61 201 -57 226 -22 Q254 -28 281 -10 Q324 6 385 9 Q252 21 121 13Z'})
      }
      if(moving)add(layer,'animateTransform',{attributeName:'transform',type:'translate',from:'0 0',to:(east<0?390:-390)+' 0',dur:((wet?46:105)-i*7)/(breeze*(.45+.55*Math.abs(east))*(1+gust*.45))+'s',repeatCount:'indefinite'})
    }
    if(thick)add(front,'rect',{x:0,y:-600,width:1000,height:1560,fill:kind==='fog'?'#c6d2d1':shade,opacity:kind==='fog' ? .47 : .16})
    if(!wet&&!snow)return
    for(let i=0;i<3;i++){
      const group=add(front,'g',{stroke:'#eff8ff','stroke-linecap':'round','stroke-width':snow?2+i:.75+i*.25,opacity:.24+i*.11})
      let marks=''
      for(let n=0;n<(snow?18:39)*intensity;n++){
        const x=100+(n*139+i*87)%1080,y=(n*83+n*n*7+i*47)%200
        marks+='M'+x+' '+y+(snow?'l.1 .1':'l'+(-drift*(9+i*3)/200)+' '+(9+i*3))
      }
      for(let row=-4;row<=4;row++)add(group,'path',{d:marks,transform:'translate('+(-row*drift)+' '+(row*200)+')'})
      if(moving)add(group,'animateTransform',{attributeName:'transform',type:'translate',from:'0 0',to:(-drift)+' 200',dur:(snow?8-i:1.38-i*.26)+'s',repeatCount:'indefinite'})
    }
  }
}

// Add depth inside the original scene so the sky, terrain and lake still share
// the same coordinates at every banner height.
function enhanceLandscape(svg: Element, night: boolean) {
  const ridge = svg.querySelector('#low-ridges')
  const bank = svg.querySelector('#far-bank')
  const defs = svg.querySelector('defs')
  if (!ridge || !bank || !defs) return
  const dusk = !!svg.querySelector('#sky stop[stop-color="#616674"]')
  const haze = night ? '#b0cde2' : dusk ? '#ffcb9f' : '#ffe6b8'
  const forest = night ? '#122b36' : '#1c3a36'
  const ns='http://www.w3.org/2000/svg'
  function node(tag:string,attrs:Record<string,string>) {
    const el=document.createElementNS(ns,tag)
    for (const [key,value] of Object.entries(attrs)) el.setAttribute(key,value)
    return el
  }
  const glow=node('radialGradient',{id:'valley-haze'})
  for(const [offset,opacity] of [['0',night?'.19':'.42'],['.48',night?'.09':'.18'],['1','0']]) {
    glow.append(node('stop',{offset,'stop-color':haze,'stop-opacity':opacity}))
  }
  defs.append(glow)
  ridge.before(node('ellipse',{cx:'684',cy:'201',rx:'370',ry:'162',fill:'url(#valley-haze)'}))
  ridge.setAttribute('transform','translate(0 232) scale(1 .40) translate(0 -232)')
  const hills=node('g',{})
  bank.before(hills)
  const profiles=[
    'M240 182Q335 126 397 159T488 172L513 168Q545 174 572 189L603 187L628 198L658 193L696 204L735 186L765 190L817 166L841 169L911 132L1000 173V233H240Z',
    'M250 176L361 156L427 181L471 178L507 193L531 191L560 200L594 203L620 214L675 207L718 216L753 200L792 196L825 180L859 183L932 141L1000 154V232H250Z',
    'M290 168Q411 153 487 198L533 206L574 209L611 221L668 227L725 219L753 214L793 210L821 201L849 197L896 173L1000 153V232H290Z'
  ]
  profiles.forEach((d,i)=>hills.append(node('path',{d,fill:i===0 && dusk?'#695866':forest,opacity:['.18','.25','.36'][i]})))
  hills.append(node('ellipse',{cx:'680',cy:'224',rx:'270',ry:'29',fill:'url(#valley-haze)'}))
  // The wide mobile composition reveals the wooded approach to the cabin.
  const shore = svg.querySelector('path[d^="M0 190Q"]')?.parentElement
  if (shore) {
    const grove = node('g', { id:'west-grove', style:'display:none' })
    shore.after(grove)
    // Borrow the nearest pines' wind curve. Static files contain no sway.
    const wind = shore.querySelector('animateTransform[type="skewX"]')
    function sway(plant: Element, x: number, strength: number) {
      if (!wind) return
      const motion = wind.cloneNode(false) as Element
      const values = wind.getAttribute('values')!.split(';')
      motion.setAttribute('values', values.map(v => (Number(v) * strength).toFixed(2)).join(';'))
      const lead = parseFloat(wind.getAttribute('begin') || '0') + (x - 309) / 290
      motion.setAttribute('begin', lead.toFixed(2) + 's')
      plant.append(motion)
    }
    const moss = night ? '#42736b' : '#688969'
    const needles = night ? '#102f32' : '#153e36'
    const light = night || dusk
    grove.append(node('path', { d:'M0 258Q114 201 188 243T335 286Q383 296 417 312Q286 294 195 318T0 348Z', fill:moss, opacity:'.38' }))
    for (const [x,y,k] of [[13,224,1.06],[43,229,.78],[65,230,1.36],[94,237,.91],[120,248,1.67],[154,254,1.12],[179,260,.8],[212,270,1.22],[238,269,.71],[263,280,1.02],[289,280,.59],[323,294,.72],[348,298,.45]]) {
      const transform = `translate(${x} ${y}) scale(${k})`
      const tree = node('g',{transform})
      tree.append(node('use',{href:'#pine',fill:needles}))
      sway(tree, x, .62 + k * .28)
      grove.append(tree)
      tree.append(node('path',{d:'M0 -99L4 -75L1 -78L7 -62L2 -65L9 -49L3 -53L12 -35L3 -41L15 -21L1 -30Z',fill:moss,opacity:'.34'}))
    }
    // A narrow trail disappears behind the original bridge approach.
    grove.append(node('path',{d:'M-5 312C75 278 118 263 183 282S260 320 373 311L408 313C274 333 246 313 181 293S72 298 -5 312Z',fill:light?'#a6af88':'#d9bd8a',opacity:'.44'}))
    for (const [x,y,k] of [[40,281,1],[89,274,.9],[185,277,.75],[258,302,.65],[360,307,.55],[32,339,1.8],[112,320,1.4],[162,312,1],[217,334,1.5],[304,341,.87]]) {
      const bush=node('g',{transform:`translate(${x} ${y}) scale(${k})`})
      bush.append(node('path',{d:'M-38 1Q-40 -14 -25 -11Q-21 -27 -9 -19Q3 -35 13 -16Q27 -22 28 -9Q43 -10 39 2Q-6 9 -38 1',fill:needles}))
      bush.append(node('path',{d:'M-34 -4Q-28 -17 -19 -10Q-13 -25 -5 -12Q4 -26 13 -14Q24 -17 26 -7Q12 -13 5 -4Q-7 -11 -11 -4Q-21 -9 -34 -4',fill:moss,opacity:'.8'}))
      bush.append(node('path',{d:'M-18 -8l-4 -7 7 5 1 -9 3 9 5 -4 -3 7M8 -9l-2 -8 5 6 5 -5 -2 8',fill:haze,opacity:'.44'}))
      sway(bush, x, 1.8 + .4 * Math.sin(x))
      grove.append(bush)
    }
    for (const [x,y,k] of [[139,296,1],[234,301,.8],[320,326,.64]]) {
      const lamp=node('g',{transform:`translate(${x} ${y}) scale(${k})`})
      lamp.append(node('path',{d:'M-5 0H5L2 -4V-32H-2V-4ZM-6 -32H6L8 -46H-8ZM-10 -46H10L0 -54Z',fill:needles}))
      const flame = node('g',{})
      if (night && wind) {
        // Only the light and its pool breathe. The iron post stays still.
        flame.append(node('animate',{
          attributeName:'opacity', values:'.92;1;.89;.96;.85;.98;.92',
          keyTimes:'0;.22;.31;.45;.68;.86;1', calcMode:'spline',
          keySplines:Array(6).fill('.42 0 .58 1').join(';'),
          dur:(5.4 + k * 2.8).toFixed(2) + 's', begin:-(x % 61) / 10 + 's',
          repeatCount:'indefinite'
        }))
      }
      if (light) {
        flame.append(node('circle',{cy:'-39',r:'32',fill:'url(#window-gleam)'}))
        flame.append(node('ellipse',{rx:'23',ry:'5',fill:'url(#window-gleam)'}))
      }
      flame.append(node('path',{d:'M-5 -44H5L4 -34H-4Z',fill:light?'#ffe6a4':'#acc6ba'}))
      lamp.append(flame)
      grove.append(lamp)
    }
  }
  // Desktop uses "meet" with visible overflow. Tall task stacks reveal
  // the ground below the original path, all the way to the y=960 bleed.
  const trails = svg.querySelector('#cabin-trails')
  const approach = trails?.querySelector('path[d^="M534 378"]')
  const gardens = svg.querySelector('#woodland-gardens')
  if (approach && gardens) {
    // Keep one continuous silhouette so the translucent trail has no seam.
    approach.setAttribute('d', [
      'M534 378C553 404 609 379 606 398C603 417 536 414 478 488',
      'C422 559 611 582 536 671S256 788 174 960H396',
      'C412 838 628 786 638 683C650 559 475 556 518 490',
      'C557 434 630 429 621 393C614 368 563 393 545 372Z'
    ].join(' '))
    const verge = node('g', {id:'lower-verge'})
    gardens.after(verge)
    // Use the active landscape's own foliage, including its motion settings.
    for (const [x,y,k] of [
      [396,504,.65],[350,539,.94],[285,598,1.42],[420,596,.83],
      [930,519,1.28],[858,535,.84],[975,607,1.66],[790,586,.93],
      [727,617,.75],[339,714,1.65],[908,753,2.1],[751,813,1.64]
    ]) {
      verge.append(node('use',{href:'#pine',transform:`translate(${x} ${y}) scale(${k})`}))
    }
    for (const [i,[x,y,k]] of [
      [598,465,.64],[702,476,.81],[795,487,.72],[425,492,.65],
      [391,518,.91],[635,512,.75],[730,526,.98],[558,529,.7],
      [454,553,.73],[839,565,1.2],[377,574,1.18],[685,582,.92],
      [486,603,.9],[753,613,1.16],[440,638,1.3],[956,651,1.51],
      [700,672,1.1],[379,701,1.38],[812,728,1.57],[648,796,1.31]
    ].entries()) {
      const patch = node('g',{transform:`translate(${x} ${y}) scale(${k})`})
      patch.append(node('ellipse',{rx:'32',ry:'4',fill:'#061e1b',opacity:'.28'}))
      patch.append(node('use',{href:'#thicket'+(i%4)}))
      verge.append(patch)
    }
  }
  // Uneven branch fans keep the foreground evergreens distinct at large sizes.
  let outline='M-1 0V-11'
  for (let i=0;i<12;i++) {
    const y=-9-i*7.4, w=(19-i*1.42)*(1+.08*Math.sin(i*5))
    outline+=' L-'+w+' '+y+' l3 -3 -1 0 4 -3 L-'+w*.51+' '+(y-5)
  }
  outline+=' L0 -104'
  for(let i=11;i>=0;i--) {
    const y=-10-i*7.4,w=(19-i*1.42)*(1+.11*Math.cos(i*4))
    outline+=' L'+w*.64+' '+(y-6)+' l-1 2 L'+w+' '+y+' l-4 -1 L'+w*.45+' '+(y-1)
  }
  svg.querySelector('#pine')?.setAttribute('d',outline+' L1 -11V0Z')
  if (!night) {
    const sun=svg.querySelector('#celestial > g')
    if(sun && dusk) {
      sun.setAttribute('filter','brightness(1.14) saturate(1.12)')
      svg.querySelector('#lake-light')?.setAttribute('filter','brightness(1.15)')
    }
    const clouds=svg.querySelector('#clouds1')
    if (clouds) {
      const wisps=node('g',{fill:haze,opacity:dusk?'.22':'.17'})
      for (const transform of ['translate(380 79) scale(1 .8)','translate(730 59) scale(.76 .6)','translate(493 125) scale(.69 .56)']) {
        wisps.append(node('path',{transform,d:'M0 0Q24 0 37 -6Q46 -10 56 -8C73 -28 97 -27 113 -17Q132 -23 148 -10L171 -8Q204 0 238 0Q177 2 127 1T0 0Z'}))
      }
      clouds.before(wisps)
    }
  }
}

// Shared by every period, theme and banner crop. Keep detail in world coordinates.
function finishScenery(svg: Element, night: boolean) {
  const ink = night ? '#071f2a' : '#123634'
  const lit = !!svg.querySelector('#window-gleam')
  const glint = night ? '#d1ebff' : lit ? '#ffda9e' : '#f8f6d4'
  const moving = !!svg.querySelector('animateTransform[type="skewX"]')
  function add(parent: Element, tag: string, attrs: Record<string, string | number>) {
    const child = document.createElementNS(svg.namespaceURI,tag)
    for (const [name,value] of Object.entries(attrs)) child.setAttribute(name,String(value))
    parent.append(child)
    return child
  }
  function breathe(el: Element, attributeName: string, values: string, dur: number, delay: number) {
    if (!moving) return
    add(el,'animate',{attributeName,values,dur:dur+'s',begin:-delay+'s',
      calcMode:'spline',keySplines:'.42 0 .58 1;.42 0 .58 1',repeatCount:'indefinite'})
  }

  const defs = svg.querySelector('defs')!
  for (const [id,color] of [['soft-shade',ink],['lake-mist',glint]]) {
    const gradient = add(defs,'radialGradient',{id})
    for (const [offset,alpha] of [[0,1],[.46,.56],[1,0]]) {
      add(gradient,'stop',{offset,'stop-color':color,'stop-opacity':alpha})
    }
  }

  const current = svg.querySelector('#current')
  if (current) {
    // Let distant banks dissolve into the water in uneven horizontal bands.
    const shore = add(svg,'g',{'clip-path':'url(#lakeBounds)'})
    current.before(shore)
    for (const [x,width] of [[501,113],[885,130]]) {
      add(shore,'ellipse',{cx:x,cy:234,rx:width,ry:24,fill:'url(#soft-shade)',opacity:.33})
      for (let i=0;i<5;i++) {
        const length = width*(1.66-i*.21)
        const line = add(shore,'path',{d:`M${x-length/2} ${235+i*3}h${length}`,
          stroke:ink,'stroke-width':2-i*.25,opacity:.21-i*.032,
          'stroke-dasharray':'14 4 23 6 8 2','stroke-linecap':'round'})
        breathe(line,'stroke-dashoffset','0;9;0',9+i,i*2.7)
      }
    }
    for (const [x,y,rx] of [[601,235,106],[726,237,85]]) {
      const veil = add(shore,'ellipse',{cx:x,cy:y,rx,ry:7,fill:'url(#lake-mist)',opacity:.16})
      breathe(veil,'cx',`${x};${x+16};${x}`,32,x%13)
    }
    // Broken highlights follow the existing celestial reflection and its phase.
    const trail = svg.querySelector('#lake-light')
    if (trail) {
      const flecks = add(trail,'g',{stroke:glint,'stroke-linecap':'round',fill:'none'})
      for (let i=0;i<12;i++) {
        const y = 237+i*5.1
        const x = 695+Math.sin(i*4.3)*(10+i*1.9)
        const ripple = add(flecks,'path',{d:`M${x-10} ${y}q9 -.9 20 0`,
          'stroke-width':.65+i*.06,opacity:.34,'stroke-dasharray':'3 2 9 4'})
        breathe(ripple,'opacity','.12;.57;.12',5+i%4,i*1.63)
      }
    }
  }

  const cabin = svg.querySelector('#cabin')
  const shadow = add(svg,'g',{id:'ground-shadows',opacity:.9})
  if (cabin) {
    cabin.before(shadow)
    add(shadow,'ellipse',{cx:539,cy:310,rx:47,ry:6,fill:'url(#soft-shade)',opacity:.84})
    // Narrow eaves and foundation trim retain their shape at phone scale.
    add(cabin,'path',{d:'M30 -18H61V-15L30 -16ZM0 -18L14 -34L28 -18L14 -31Z',fill:ink,opacity:.48})
    add(cabin,'path',{d:'M1 -1H60M31 -19H63M-3 -18L14 -37',stroke:glint,
      'stroke-width':.75,opacity:night ? .22 : .46,fill:'none'})
    if (lit) {
      const spill = add(cabin,'ellipse',{cx:14,cy:4,rx:14,ry:4,fill:'url(#window-gleam)',opacity:.49})
      breathe(spill,'opacity','.4;.56;.4',8,2)
    }
  }
  const cast = add(shadow,'path',{fill:ink,opacity:night ? .16 : .29})
  const bridge = svg.querySelector('#cedar-bridge')
  if (bridge) {
    const underside = add(svg,'path',{d:'M451 334Q494 332 537 384L530 388Q494 348 451 338Z',
      fill:ink,opacity:.22})
    bridge.before(underside)
    add(bridge,'path',{d:'M455 326Q495 324 532 375',stroke:glint,
      'stroke-width':.8,'stroke-dasharray':'7 2 5 4',fill:'none',opacity:.32})
  }
  const grove = svg.querySelector('#west-grove')
  if (grove) {
    const roots = add(grove,'g',{fill:'url(#soft-shade)',opacity:.65})
    grove.prepend(roots)
    for (const child of grove.querySelectorAll(':scope > g[transform]')) {
      const base = child.getAttribute('transform')!
      const tree = child.querySelector('use')
      add(roots,'ellipse',{transform:base,rx:tree?34:39,ry:tree?6:4,cy:1})
    }
  }
  return (x:number,y:number) => {
    const shift = (540-x)*(.05+Math.max(0,y-75)*.0018)
    cast.setAttribute('d',`M511 307H568L${568+shift} 313L${511+shift} 314Z`)
  }
}
