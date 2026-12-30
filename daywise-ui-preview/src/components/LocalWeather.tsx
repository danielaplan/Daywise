import { localCities, nearestCity } from './weatherCities'
import WeatherIcon from './WeatherIcon'
import { useEffect, useMemo, useRef, useState } from 'react'
import { readLocation, solarWindow } from './LivingLandscape'
import type { fetchWeather, City } from '../../weather/providers'

export type { Sky } from '../../weather/providers'
type Point = [number,number]
type Reading = Awaited<ReturnType<typeof fetchWeather>> & {
  source: 'Open-Meteo' | 'MET Norway'
  at: number
  stale: boolean
}

const maxAge = 7200000
let last: {cell:string; value:Reading} | undefined
const fallback = new Map<string, string>()

// One account-scoped value: hidden, awaiting consent, or a rounded weather cell.
function preference(key: string, motion = false) {
  const defaultValue = key.startsWith('daywise.weather.glass:') ? 'off' : 'on'
  if (fallback.has(key)) return fallback.get(key)!
  try {
    const session = sessionStorage.getItem(key)
    if (session !== null) return session
  } catch { /* Persistent storage may still be available. */ }
  try {
    return localStorage.getItem(key) ??
      (!motion && localStorage.getItem('daywise.showWeather') === 'off' ? 'off' : defaultValue)
  } catch { return defaultValue }
}

function useWeatherPreference(userId: string, motion = false, feature = '') {
  const key = feature ? 'daywise.weather.'+feature+':'+userId : (motion ? 'daywise.weatherMotion:' : 'daywise.weather.v3:') + userId
  const [value, setValue] = useState(() => preference(key, motion))
  useEffect(() => {
    function sync(event: StorageEvent) {
      if (event.key !== key && event.key !== null) return
      fallback.delete(key)
      try { sessionStorage.removeItem(key) } catch { /* Storage unavailable */ }
      if (!motion) clearForecast(key)
      setValue(preference(key, motion))
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [key, motion])
  function save(next: string) {
    if (!motion) clearForecast(key)
    try {
      localStorage.setItem(key, next)
      fallback.delete(key)
      try { sessionStorage.removeItem(key) } catch { /* Storage unavailable */ }
    } catch {
      fallback.set(key, next)
      try { sessionStorage.setItem(key, next) } catch { /* Memory only */ }
    }
    if (!motion) {
      try { sessionStorage.removeItem('daywise.weather.v2') } catch { /* Legacy tab storage */ }
    }
    setValue(next)
  }
  return { key, value, visible: value !== 'off', save }
}

export function WeatherToggle({userId}: {userId: string}) {
  const { visible, save } = useWeatherPreference(userId)
  return <label className="dw-landscape-toggle">
    Show weather on My Day
    <span className="motion-state" aria-hidden="true">{visible ? 'On' : 'Off'}</span>
    <input type="checkbox" role="switch" checked={visible} onChange={e => save(e.target.checked ? 'on' : 'off')} />
  </label>
}

export function WeatherAnimationToggle({userId}: {userId: string}) {
  const { visible: enabled, save } = useWeatherPreference(userId, true)
  return <label className="dw-landscape-toggle">
    Weather animation
    <span className="motion-state" aria-hidden="true">{enabled ? 'On' : 'Off'}</span>
    <input type="checkbox" role="switch" checked={enabled} onChange={e => save(e.target.checked ? 'on' : 'off')} />
  </label>
}

function savedPoint(value: string): Point | null {
  try {
    const raw = JSON.parse(value)
    const pair = raw?.point ?? raw
    return Array.isArray(pair) && pair.length === 2 && pair.every(Number.isFinite) && Math.abs(pair[0]) <= 90 && Math.abs(pair[1]) <= 180 ? [pair[0],pair[1]] : null
  } catch { return null }
}

function clearForecast(key: string) {
  last = undefined
  try { sessionStorage.removeItem(key + ':forecast') } catch { /* Memory only */ }
}

function restoreForecast(key: string, cell: string): Reading | null {
  try {
    const cached = last?.cell === cell ? last :
      JSON.parse(sessionStorage.getItem(key + ':forecast') || 'null') as typeof last
    if (!cached || cached.cell !== cell) return null
    const value = cached.value
    const age = Date.now() - value.at
    if (value.night == null || !Array.isArray(value.days) || !value.atmosphere || !Number.isFinite(age) || age < 0 || age >= maxAge || !Number.isFinite(value.temp)
      || !Array.isArray(value.hours) || value.hours.some(hour => !Number.isFinite(hour?.at))) return null
    return value
  } catch { return null }
}

export function useWeather(userId: string, planner = false) {
  const flags = useWeatherFeatures(userId)
  const [panel,open]=useState<'city'|'options'|null>(null)
  const active = !planner || flags.planner.visible
  const { visible: animateWeather } = useWeatherPreference(userId, true)
  const {key, visible, value: selection, save} = useWeatherPreference(userId)
  const point = useMemo(() => active ? savedPoint(selection) : null, [selection,active])
  const cell = key + ':' + selection
  const [snapshot,setSnapshot] = useState(() => ({cell, data:point ? restoreForecast(key, cell) : null}))
  const reading = snapshot.cell === cell ? snapshot.data : null
  const [status,setStatus] = useState(point && !reading ? 'Updating…' : '')
  const [attempt,retry] = useState(0)
  const city: City | null = point && selection.startsWith('{') ? JSON.parse(selection) : null
  const locating = useRef(0)
  useEffect(()=>()=>{locating.current++},[selection])
  function choose(coords: Point, city?: City) {
    locating.current++
    if (preference(key) === 'off') return
    const rounded = coords.map(n => Math.round(n*10)/10)
    const next = JSON.stringify(city ? {...city,point:rounded} : rounded)
    if (selection === next) { setStatus(''); return }
    setSnapshot({cell,data:null})
    save(next)
    setStatus('Updating…')
  }
  function enable() {
    if (point) { setStatus('Updating…'); retry(n=>n+1); return }
    locate()
  }
  function locate() {
    const location = readLocation()
    if (location) return choose(location)
    const id=++locating.current
    const fail = () => { if(id===locating.current) { locating.current++; setStatus('Location unavailable') } }
    if (!navigator.geolocation) return fail()
    setStatus('Locating…')
    const timeout=window.setTimeout(fail,14000)
    navigator.geolocation.getCurrentPosition(p => {
      clearTimeout(timeout)
      if(id===locating.current) choose([p.coords.latitude,p.coords.longitude])
    },()=>{clearTimeout(timeout);fail()},{timeout:12000,maximumAge:300000})
  }
  useEffect(() => {
    if (!point) {
      setSnapshot({cell,data:null})
      setStatus('')
      return
    }
    const cached = restoreForecast(key, cell)
    setSnapshot({cell,data:cached})
    setStatus(!cached ? 'Updating…' : cached.stale || Date.now()-cached.at >= 1800000 ? 'Showing saved weather' : '')
    let request: AbortController | undefined
    let expiry: number | undefined
    // Reuse a fresh reading across tab changes without another proxy request.
    let next = !attempt && cached && !cached.stale
      ? cached.at + 1800000 : 0
    function expire(value: Reading) {
      clearTimeout(expiry)
      expiry=window.setTimeout(()=>{
        if (last?.value===value) last=undefined
        setSnapshot({cell,data:null})
        setStatus('Weather unavailable')
      },Math.max(0,value.at+maxAge-Date.now()))
    }
    if (cached) expire(cached)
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
        try { sessionStorage.setItem(key + ':forecast', JSON.stringify(last)) } catch { /* Memory only */ }
        setSnapshot({cell,data:value})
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
  },[point,attempt,cell,key])
  return {flags,panel,open,city,choose,locate,point,visible,animateWeather,reading:point ? reading : null,status,enable,off:()=>save('off'),enabled:!!point}
}

function useWeatherFeatures(userId:string) {
  return {
    air:useWeatherPreference(userId,true,'air'),
    forecast:useWeatherPreference(userId,true,'forecast'),
    suggestion:useWeatherPreference(userId,true,'suggestion'),
    planner:useWeatherPreference(userId,true,'planner'),
    glass:useWeatherPreference(userId,true,'glass')
  }
}
type Weather = ReturnType<typeof useWeather>
const options = {air:'Air & sky',forecast:'Forecast chart',suggestion:'Planning suggestion',planner:'Weather in Planner',glass:'Frosted weather card on wide banners'}
function Options({flags}:{flags:Weather['flags']}) {
  return <div className="ds-field wx-options">
    {(Object.keys(options) as Array<keyof typeof options>).map(k=><label className="dw-landscape-toggle" key={k}>
      {options[k]}<span className="motion-state">{flags[k].visible?'On':'Off'}</span>
      <input type="checkbox" role="switch" checked={flags[k].visible} onChange={e=>flags[k].save(e.target.checked?'on':'off')} />
    </label>)}
  </div>
}
export function WeatherPreferences({userId}:{userId:string}) {
  const flags=useWeatherFeatures(userId)
  return <details className="wx-options" open><summary>Weather details and Planner</summary><Options flags={flags}/></details>
}

async function extra(body:unknown,signal:AbortSignal) {
  const res=await fetch('/api/weather',{method:'POST',credentials:'omit',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal})
  if (!res.ok) throw new Error()
  return res.json()
}

function CityPicker({w,close}:{w:Weather;close:()=>void}) {
  const [term,setTerm]=useState('')
  const [cities,setCities]=useState<City[]>([])
  const [message,setMessage]=useState('')
  useEffect(()=>{
    const text=term.trim()
    const controller=new AbortController()
    const timer=setTimeout(async()=>{
      setCities([])
      setMessage('')
      if (text.length<2) return
      const coords=text.split(',').map(Number)
      if (/^-?\d+(?:\.\d+)?\s*,\s*-?\d+(?:\.\d+)?$/.test(text) && Math.abs(coords[0])<=90 && Math.abs(coords[1])<=180) {
        setCities([{name:'Custom location',region:'Rounded to 0.1°',point:[coords[0],coords[1]]}])
        return
      }
      if (/^-?[\d., ]+$/.test(text)) { setMessage('Enter latitude, longitude.'); return }
      setMessage('Searching…')
      try {
        const result=await extra(text,controller.signal).catch(async error=>{
          if(controller.signal.aborted) throw error
          return {cities:await localCities(text)}
        })
        if (!controller.signal.aborted) {
          setCities(result.cities)
          setMessage(result.cities.length?'':'No matching cities.')
        }
      } catch { if (!controller.signal.aborted) setMessage('Search unavailable. Enter coordinates or use your location.') }
    },550)
    return ()=>{clearTimeout(timer); controller.abort()}
  },[term])
  return <>
    <p className="ds-muted">Search with Open-Meteo and <a href="https://www.geonames.org/" target="_blank" rel="noreferrer">GeoNames</a> (<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a>, adapted city list) or enter latitude, longitude. Daywise saves rounded coordinates in this browser and shares them with Open-Meteo and MET Norway for weather.</p>
    <input type="search" aria-label="City or coordinates" placeholder="City or latitude, longitude" maxLength={40} value={term} onChange={e=>{setCities([]); setTerm(e.target.value)}} />
    <div role="status">{message}</div>
    {cities.map((c,i)=><button key={i} className="btn btn-secondary" onClick={()=>{w.choose(c.point,c);close()}}>{c.name} · {c.region}</button>)}
    <button className="btn btn-primary" onClick={()=>{w.locate();close()}}>Use my location</button>
  </>
}

function time(at:number,zone?:string) {
  return new Date(at).toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit',timeZone:zone})
}
function weekday(day:string,weekday:'short'|'long'='short') {
  return new Date(day+'T12:00Z').toLocaleDateString('en-US',{weekday,timeZone:'UTC'})
}

import { usePhone } from '../usePhone'

export function WeatherCard({weather:w}: {weather:Weather}) {
  const r=w.reading
  const [nearby,setNearby]=useState<string>()
  useEffect(()=>{
    let live=true
    setNearby(undefined)
    if(w.point && !w.city) void nearestCity(w.point).then(name=>{if(live)setNearby(name)}).catch(()=>{})
    return ()=>{live=false}
  },[w.point,w.city?.name])
  const modal=useRef<HTMLDialogElement>(null)
  const {panel,open}=w
  const useStripSettings = r && w.flags.suggestion.visible
  useEffect(()=>{
    if (panel) modal.current?.showModal()
  },[panel])
  const day=r?.days[0]
  const phone = usePhone()
  const [more, setMore] = useState(false)
  const compact = phone && !!r && !w.status
  const direction=r?.atmosphere.direction
  const compass=direction==null?'':'N NNE NE ENE E ESE SE SSE S SSW SW WSW W WNW NW NNW'.split(' ')[Math.round(direction/22.5)%16]
  const glass = w.flags.glass
  return <aside data-glass={glass.visible} className="daily-forecast wx-glass" aria-label="Local weather">
    <div className="weather-now">
      {r && <><strong><WeatherIcon name={r.sky} night={r.night} size={31}/> {r.temp}°C</strong> {r.label}</>}
      {(!compact || more) && <button title={nearby ? 'Near '+nearby+' · approximate location' : 'Weather location'} onClick={()=>open('city')}>{w.city?.name || nearby || (w.enabled?'Local':'Choose city')} ▾</button>}
    </div>
    {compact && <button type="button" className="phone-weather" aria-label={more ? "Hide weather details" : "Show weather details"} aria-expanded={more} onClick={()=>setMore(!more)}>{more ? 'Less' : 'Details'}</button>}
    {r && (!compact || more) && <>
      <small>{[r.feelsLike!=null && `Feels ${r.feelsLike}°`,day && `${r?.source==='MET Norway'?'Est. ':''}H ${day.high}°  L ${day.low}°`].filter(Boolean).join(' · ')}</small>
      <small><WeatherIcon name="drop"/> Humidity {r.humidity}% · <WeatherIcon name="wind"/> Wind {compass} {r.wind} km/h</small>
    </>}
    {!w.enabled && <small>Save your rounded location here and share it with Daywise, Open-Meteo and MET Norway for weather.</small>}
    {w.status && <small role="status">{w.status}</small>}
    <div className="weather-actions">
      {r && <span>{(!compact || more) && <>Updated {time(r.at,r.zone ?? w.city?.zone)} · </>}<a href={r.source==='MET Norway'?'https://www.met.no/en':'https://open-meteo.com/'} target="_blank" rel="noreferrer">{r.source} ↗</a></span>}
      {(!r || w.status) && !w.status.endsWith('…') && <button type="button" onClick={w.enable}>{w.status?'Retry':'Enable weather'}</button>}
      {w.enabled && (!compact || more) && <button type="button" onClick={w.off}>Turn off</button>}
      {!phone && <button type="button" className="wx-glass-toggle"
        aria-label="Frosted weather background" aria-pressed={glass.visible}
        title={glass.visible ? 'Make weather transparent' : 'Use frosted glass'}
        onClick={() => glass.save(glass.visible ? 'off' : 'on')}>
        <svg aria-hidden="true" width="17" height="17" viewBox="0 0 20 20" fill="none">
          <circle cx="10" cy="10" r="7.5" stroke="currentColor" strokeWidth="1.6"/>
          <path d="M10 2.5a7.5 7.5 0 0 0 0 15Z" fill="currentColor" opacity={glass.visible ? 1 : .35}/>
        </svg>
      </button>}
      {!useStripSettings && <button aria-label="Weather preferences" onClick={()=>open('options')}><WeatherIcon name="options"/></button>}
    </div>

    <dialog className="wx-dialog" onClose={()=>open(null)} ref={modal} aria-label={panel==='city'?'Weather location':'Weather preferences'}>
      <div className="ds-field">
        <div className="wx-head"><h3>{panel==='city'?'Weather location':'Weather preferences'}</h3><button className="btn btn-secondary" onClick={()=>modal.current?.close()}>Close</button></div>
        {panel && (panel==='city'?<CityPicker w={w} close={()=>modal.current?.close()}/>:<Options flags={w.flags}/>)}
      </div>
    </dialog>
  </aside>
}

function Air({point}:{point:[number,number]}) {
  const [data,setData]=useState<{aqi:number;pm:number}|null|undefined>(undefined)
  useEffect(()=>{
    const controller=new AbortController()
    let until=0
    const load=()=>{
      if(document.hidden || Date.now()<until) return
      until=Date.now()+7200000
      void extra([...point,'air'],controller.signal).then(setData).catch(()=>{ if(!controller.signal.aborted) {until=Date.now()+900000;setData(null)} })
    }
    load()
    document.addEventListener("visibilitychange",load)
    const interval=setInterval(load,60000)
    return ()=>{controller.abort();clearInterval(interval);document.removeEventListener("visibilitychange",load)}
  },[point])
  if (!data) return <div className="wx-air">{data===null?'Air quality unavailable':'Updating air quality…'}</div>
  const {aqi,pm}=data
  const level=[50,100,150,200,300,Infinity].findIndex(limit=>aqi<=limit)
  return <div className="wx-air">
    <i style={{background:['#54ad85','#dcb84d','#ee964b','#dc6058','#b080cf','#aa526b'][level]}}/>
    <strong>AQI {aqi}</strong>
    <span>{['Good','Moderate','Sensitive groups','Unhealthy','Very unhealthy','Hazardous'][level]}</span>
    <a href="https://open-meteo.com/en/docs/air-quality-api" title="CAMS via Open-Meteo · PM2.5 in µg/m³" target="_blank" rel="noreferrer">PM2.5 <b>{pm}</b></a>
    <small className="wx-credit"><a href="https://atmosphere.copernicus.eu/">CAMS</a> via <a href="https://open-meteo.com/">Open-Meteo</a></small>
  </div>
}

function Forecast({r,now,zone}:{r:Reading;now:number;zone?:string}) {
  const [daily,setDaily]=useState(false)
  const hours=r.hours.filter(h=>h.at>now).filter((_,i)=>i%3===0).slice(0,5)
  const temps=hours.map(h=>h.temp)
  const high=Math.max(...temps), low=Math.min(...temps)
  const points=temps.map((t,i)=>[50+100*i,high===low?15:5+20*(high-t)/(high-low)])
  return <section>
    <div className="wx-head"><h3>Forecast</h3><div className="wx-tabs">
      <button aria-pressed={!daily} onClick={()=>setDaily(false)}>Hourly</button>
      <button aria-pressed={daily} onClick={()=>setDaily(true)}>7-Day</button>
    </div></div>
    {daily ? <div className="wx-days">{r.days.map(d=><div key={d.date}>
      {weekday(d.date)}<b><span aria-label={d.sky} role="img"><WeatherIcon name={d.sky} size={20}/></span> {d.high}°</b>
      {d.probability!=null?d.probability+'%':'L '+d.low+'°'}
    </div>)}</div> : <div className="wx-curve">
      {hours.map(h=><div key={h.at}>{time(h.at,zone).replace(':00','')}<b>
        {h.sky && <span role="img" aria-label={h.sky==='partly'?'Partly cloudy':h.sky} title={h.sky==='partly'?'Partly cloudy':h.sky}>
          <WeatherIcon name={h.sky} night={h.night} size={23}/>
        </span>}
        {h.temp}°</b></div>)}
      <svg viewBox={`0 0 ${Math.max(1,hours.length)*100} 30`} preserveAspectRatio="none" aria-hidden="true">
        <defs><linearGradient id="wx-line"><stop stopColor="var(--accent)"/><stop offset="1" stopColor="#dfaa61"/></linearGradient></defs>
        <polyline points={points.map(p=>p.join(',')).join(' ')} fill="none" stroke="url(#wx-line)" strokeWidth="2.5"/>
      </svg>
      {points.map(([x,y],i)=><i key={x} style={{left:x/points.length+'%',top:18+y*22/30+'px',background:i<2?'var(--accent)':'#dfaa61'}}/>)}
    </div>}
  </section>
}

export function WeatherStrip({weather:w}:{weather:Weather}) {
  const [now,setNow]=useState(Date.now)
  useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),60000);return ()=>clearInterval(timer)},[])
  const {reading:r,flags,point}=w
  if (!r || !point || !(flags.air.visible || flags.forecast.visible || flags.suggestion.visible)) return null
  const zone=r.zone ?? w.city?.zone
  const hours=r.hours.filter(h=>h.at>now)
  const next=hours[0]
  const sun=solarWindow(new Date(now),...point)
  const rain=hours.find(h=>(h.probability??0)>=60)
  const peak=r.days.slice(1).sort((a,b)=>(b.probability??0)-(a.probability??0))[0]
  const tip=rain?`Precipitation is likely around ${time(rain.at,zone)}. Leave extra time for errands.`:
    peak && (peak.probability??0)>=60?`Precipitation peaks on ${weekday(peak.date,'long')}. Consider moving outdoor plans to a drier day.`:
    ['rain','storm','snow'].includes(r.sky)?'Wet weather now. Start with an indoor task and check back before heading out.':
    sun.polar ? 'Use the hourly forecast to choose a time for your next outdoor task.':
    r.wind>=25?'Breezy conditions at '+r.wind+' km/h. Leave extra time for outdoor errands.':
    now<sun.rise ? 'Sunrise is at '+time(sun.rise,zone)+'. Plan your first outdoor task for daylight.':
    now>sun.set ? (r.wind<12?'Calm evening':'Evening forecast')+' · '+r.temp+'°C now. '+(r.days[1]?'Tomorrow’s high is '+r.days[1].high+'°C. Plan errands around the cooler hours.':'Check the hourly outlook before heading out.'):
    `Sunset is at ${time(sun.set,zone)}. Plan outdoor tasks while it’s light.`
  return <aside className="wx-strip" aria-label="Weather outlook">
    {flags.air.visible && <section><h3>Air &amp; sky</h3>
      <Air key={String(point)} point={point}/>
      <small className="wx-metrics">
        {next?.probability!=null && <span title="Chance of precipitation"><WeatherIcon name="rain"/> {next.probability}%</span>}
        {next?.uv!=null && <span><WeatherIcon name="clear"/> UV {next.uv.toFixed(1)}</span>}
        {next?.probability==null && <span><WeatherIcon name="drop"/> Humidity {r.humidity}%</span>}
        {!sun.polar && <span><WeatherIcon name="sunset"/> Sunset {time(sun.set,zone)}</span>}
      </small>
    </section>}
    {flags.forecast.visible && <Forecast r={r} now={now} zone={zone}/>}
    {flags.suggestion.visible && <section><div className="wx-head"><h3>Suggestion</h3>
      <button aria-label="Weather preferences" onClick={()=>w.open('options')}><WeatherIcon name="options" size={18}/></button>
    </div><p><WeatherIcon name="idea" size={21}/>{tip}</p></section>}
  </aside>
}
