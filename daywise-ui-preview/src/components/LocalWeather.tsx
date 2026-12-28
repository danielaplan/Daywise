import { useEffect, useState } from 'react'
import { readLocation } from './LivingLandscape'
import type { fetchWeather } from '../../weather/providers'

export type { Sky } from '../../weather/providers'
type Point = [number,number]
type Reading = Awaited<ReturnType<typeof fetchWeather>> & {
  source: 'Open-Meteo' | 'MET Norway'
  at: number
  stale: boolean
}

// A new opt-in covers the shared proxy and both providers.
const key = 'daywise.weather.v2'
const maxAge = 7200000
let last: {cell:string; value:Reading} | undefined
function savedPoint(): Point | null {
  try {
    const pair = JSON.parse(sessionStorage.getItem(key) || 'null')
    return Array.isArray(pair) && pair.length === 2 && pair.every(Number.isFinite) ? [pair[0],pair[1]] : null
  } catch { return null }
}

export function useWeather() {
  const [point,setPoint] = useState(savedPoint)
  const [reading,setReading] = useState<Reading | null>(() =>
    last && last.cell===String(point) && Date.now()-last.value.at<maxAge ? last.value : null)
  const [status,setStatus] = useState(point && !reading ? 'Updating…' : '')
  const [attempt,retry] = useState(0)
  function choose(coords: Point | null) {
    const pair: Point | null = coords && [Math.round(coords[0]*10)/10,Math.round(coords[1]*10)/10]
    try {
      sessionStorage.removeItem('daywise.weatherPoint')
      sessionStorage.removeItem('daywise.weatherSource')
      if (pair) sessionStorage.setItem(key,JSON.stringify(pair))
      else sessionStorage.removeItem(key)
    } catch { /* Keep the choice in memory. */ }
    last = undefined
    setReading(null)
    setPoint(pair)
    setStatus(pair ? 'Updating…' : '')
  }
  function enable() {
    if (point) { setStatus('Updating…'); retry(n=>n+1); return }
    const location = readLocation()
    if (location) return choose(location)
    const fail = () => setStatus('Location unavailable')
    if (!navigator.geolocation) return fail()
    setStatus('Locating…')
    navigator.geolocation.getCurrentPosition(p => choose([p.coords.latitude,p.coords.longitude]),fail,{timeout:12000,maximumAge:300000})
  }
  useEffect(() => {
    if (!point) return
    const cell=String(point)
    let request: AbortController | undefined
    let expiry: number | undefined
    let next=0
    function expire(value: Reading) {
      clearTimeout(expiry)
      expiry=window.setTimeout(()=>{
        if (last?.value===value) last=undefined
        setReading(null)
        setStatus('Weather unavailable')
      },Math.max(0,value.at+maxAge-Date.now()))
    }
    if (last?.cell===cell) expire(last.value)
    async function update() {
      if (document.hidden || Date.now()<next || request) return
      const active=new AbortController()
      request=active
      const timeout=window.setTimeout(()=>active.abort(),15000)
      next=Date.now()+300000
      try {
        const response=await fetch('/api/weather',{
          method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(point),
          credentials:'omit',signal:active.signal,cache:'no-store'
        })
        if (response.status===429) throw new Error('Please wait a minute.')
        if (!response.ok) throw new Error()
        const value:Reading=await response.json()
        if (!Number.isFinite(value.at) || Date.now()-value.at>=maxAge || !Number.isFinite(value.temp)) throw new Error()
        if (request!==active) return
        last={cell,value}
        setReading(value)
        expire(value)
        setStatus(value.stale?'Showing saved weather':'')
        if (!value.stale) next=Math.max(Date.now()+60000,value.at+1800000)
      } catch (error) {
        if (request!==active) return
        setStatus(error instanceof Error && error.message==='Please wait a minute.' ? error.message : 'Weather unavailable')
      } finally {
        clearTimeout(timeout)
        if (request===active) request=undefined
      }
    }
    const initial=setTimeout(update,0)
    const timer=setInterval(update,60000)
    document.addEventListener('visibilitychange',update)
    return ()=>{
      clearTimeout(initial)
      clearTimeout(expiry)
      clearInterval(timer)
      document.removeEventListener('visibilitychange',update)
      request?.abort()
      request=undefined
    }
  },[point,attempt])
  return {reading,status,enable,off:()=>choose(null),enabled:!!point}
}

export function WeatherCard({weather:w}: {weather:ReturnType<typeof useWeather>}) {
  const r=w.reading
  return <aside className="daily-forecast" aria-label="Local weather">
    {r && <>
      <div className="weather-now"><strong>{r.temp}°C</strong> {r.label}</div>
      <small>Humidity {r.humidity}% · Wind {r.wind} km/h</small>
      <small>Updated {new Date(r.at).toLocaleTimeString([], {hour:'numeric',minute:'2-digit'})}</small>
    </>}
    {!w.enabled && <small>Share rounded coordinates with Daywise, Open-Meteo and its backup MET Norway for local weather.</small>}
    {w.status && <small role="status">{w.status}</small>}
    <div className="weather-actions">
      {r && <a href={r.source==='MET Norway'?'https://www.met.no/en':'https://open-meteo.com/'} target="_blank" rel="noreferrer">{r.source} ↗</a>}
      {(!r || w.status) && !w.status.endsWith('…') && <button type="button" onClick={w.enable}>{w.status?'Retry':'Enable weather'}</button>}
      {w.enabled && <button type="button" onClick={w.off} aria-label="Turn off local weather">Turn off</button>}
    </div>
  </aside>
}
