export type Sky = 'clear' | 'partly' | 'cloudy' | 'rain' | 'snow' | 'fog' | 'storm'
function condition(code: number, cover: number): Sky {
  if (code >= 95) return 'storm'
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow'
  if (code >= 51) return 'rain'
  if (code >= 45) return 'fog'
  if (code === 3 || cover >= 80) return 'cloudy'
  return code === 2 || cover >= 30 ? 'partly' : 'clear'
}

export type Hour = { sky?: Sky; night?: boolean; at: number; temp: number; probability?: number; uv?: number }
export type Day = {date:string; high:number; low:number; sky:Sky; probability?:number}
export type Atmosphere = {direction?:number; gust?:number; rain?:number; visibility?:number; light?:number; layers?:number[]}
export type Conditions = {
  night?: boolean; days: Day[]; zone?: string; atmosphere: Atmosphere
  sky: Sky; label: string; temp: number; humidity: number; wind: number
  cover: number; feelsLike?: number; hours: Hour[]
}

function optional(value: unknown, max = Infinity) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= max ? value : undefined
}

export async function fetchWeather(lat: number, lon: number, signal: AbortSignal): Promise<Conditions> {
  const url = new URL('https://api.open-meteo.com/v1/forecast')
  url.search = new URLSearchParams({
    latitude: lat.toFixed(1), longitude: lon.toFixed(1),
    current: 'temperature_2m,weather_code,cloud_cover,wind_speed_10m,relative_humidity_2m,is_day,apparent_temperature,wind_direction_10m,wind_gusts_10m,precipitation,visibility,shortwave_radiation,cloud_cover_high,cloud_cover_mid,cloud_cover_low',
    hourly: 'temperature_2m,precipitation_probability,uv_index,weather_code,is_day',
    daily: 'temperature_2m_max,temperature_2m_min,precipitation_probability_max,weather_code',
    timeformat: 'unixtime', timezone: 'auto', forecast_days: '7'
  }).toString()
  const response = await fetch(url, {signal, redirect:'error'})
  if (response.status === 429) throw new Error('Open-Meteo request limit reached.')
  if (!response.ok) throw new Error('Open-Meteo unavailable.')
  const {current:c, hourly, daily, timezone} = await response.json() as {
    current: Record<string, number>
    daily: Record<string,number[]>; timezone: string
    hourly?: {weather_code?:number[]; is_day?:number[]; time?: number[]; temperature_2m?: number[]; precipitation_probability?: number[]; uv_index?: number[]}
  }
  const hours: Hour[] = []
  if (Array.isArray(hourly?.time)) {
    hourly.time.forEach((time, i) => {
      const temp = hourly.temperature_2m?.[i]
      if (time * 1000 > Date.now() && hours.length < 22 && Number.isFinite(time) && typeof temp === 'number' && Number.isFinite(temp)) {
        const code = hourly.weather_code?.[i]
        hours.push({ sky: typeof code === 'number' && Number.isFinite(code) ? condition(code,0) : undefined,
          night: hourly.is_day?.[i] === 0, at: time * 1000, temp: Math.round(temp),
          probability: optional(hourly.precipitation_probability?.[i], 100),
          uv: optional(hourly.uv_index?.[i]) })
      }
    })
  }
  if (![c.temperature_2m,c.weather_code,c.cloud_cover,c.wind_speed_10m,c.relative_humidity_2m,c.is_day].every(Number.isFinite)) throw new Error('Incomplete weather')
  const sky = condition(c.weather_code,c.cloud_cover)
  const labels = {clear:c.is_day?'Sunny':'Clear',partly:'Partly cloudy',cloudy:'Cloudy',rain:'Rain',snow:'Snow',fog:'Fog',storm:'Thunderstorms'}
  const dates = new Intl.DateTimeFormat('sv-SE',{timeZone:timezone})
  const days: Day[] = []
  daily?.time?.forEach((time,i) => {
    const high = daily.temperature_2m_max[i], low = daily.temperature_2m_min[i], code = daily.weather_code[i]
    if ([time,high,low,code].every(Number.isFinite)) days.push({
      date:dates.format(time*1000), high:Math.round(high), low:Math.round(low), sky:condition(code,0),
      probability:optional(daily.precipitation_probability_max[i],100)
    })
  })
  const layers = [c.cloud_cover_high,c.cloud_cover_mid,c.cloud_cover_low]
  return {sky, night:c.is_day===0, hours, days, zone:timezone, cover:c.cloud_cover,
    atmosphere:{direction:optional(c.wind_direction_10m,360),gust:optional(c.wind_gusts_10m),
      rain:optional(c.precipitation),visibility:optional(c.visibility),light:optional(c.shortwave_radiation),
      layers:layers.every(Number.isFinite) ? layers : undefined},
    feelsLike: Number.isFinite(c.apparent_temperature) ? Math.round(c.apparent_temperature) : undefined,
    label:labels[sky], temp:Math.round(c.temperature_2m), humidity:c.relative_humidity_2m, wind:Math.round(c.wind_speed_10m)}
}

export async function fetchNorway(lat: number, lon: number, signal: AbortSignal): Promise<Conditions> {
  const url = new URL('https://api.met.no/weatherapi/locationforecast/2.0/compact')
  url.search = new URLSearchParams({lat:lat.toFixed(1), lon:lon.toFixed(1)}).toString()
  const result = await fetch(url,{signal,redirect:'error', headers:{'User-Agent':'Daywise/1.0 (https://github.com/danielaplan/Daywise)'}})
  if (result.status === 429) throw new Error('MET Norway request limit reached.')
  if (!result.ok) throw new Error('MET Norway unavailable.')
  const { properties } = await result.json() as { properties: { timeseries: Array<{
    time: string
    data: { instant: { details: Record<string, number> }; next_1_hours?: { summary?: {symbol_code?: string}; details?: {precipitation_amount?:number} }; next_6_hours?: {summary?: {symbol_code?:string}} }
  }> } }
  const data = properties.timeseries[0].data
  const hours: Hour[] = []
  const days: Day[] = []
  const offset = Math.round(lon / 15)*3600000
  for (const item of properties.timeseries) {
    const at = Date.parse(item.time)
    const temp = item.data?.instant?.details?.air_temperature
    if (!Number.isFinite(at) || !Number.isFinite(temp)) continue
    const date = new Date(at + offset).toISOString().slice(0,10)
    const symbol = item.data.next_1_hours?.summary?.symbol_code ?? item.data.next_6_hours?.summary?.symbol_code ?? ''
    const sky = norwaySky(symbol,item.data.instant.details.cloud_area_fraction)
    if (hours.length < 22) hours.push({at, temp:Math.round(temp), sky:symbol ? sky : undefined, night:symbol.endsWith('_night')})
    const previous = days.at(-1)
    if (previous?.date === date) {
      previous.high = Math.max(previous.high, Math.round(temp))
      previous.low = Math.min(previous.low, Math.round(temp))
      if (['rain','storm','snow'].includes(sky) || new Date(at+offset).getUTCHours() === 12) previous.sky = sky
    } else if (days.length < 7) days.push({date,high:Math.round(temp),low:Math.round(temp),sky})
    if (days.length === 7 && days[6].date !== date) break
  }
  const c = data.instant.details
  const symbol = String(data.next_1_hours?.summary?.symbol_code ?? '')
  if (![c.air_temperature,c.wind_speed,c.relative_humidity,c.cloud_area_fraction].every(Number.isFinite)) throw new Error('Incomplete weather')
  const sky = norwaySky(symbol,c.cloud_area_fraction)
  const labels = {clear:symbol.endsWith('_day')?'Sunny':'Clear',partly:'Partly cloudy',cloudy:'Cloudy',rain:'Rain',snow:'Snow',fog:'Fog',storm:'Thunderstorms'}
  return {sky,night:symbol.endsWith('_night'),hours,days,atmosphere:{direction:optional(c.wind_from_direction,360),
    rain:optional(data.next_1_hours?.details?.precipitation_amount)},cover:c.cloud_area_fraction,label:labels[sky],temp:Math.round(c.air_temperature),humidity:Math.round(c.relative_humidity),wind:Math.round(c.wind_speed*3.6)}
}


function norwaySky(symbol:string, cover:number) {
  if (symbol.startsWith('partlycloudy') || symbol.startsWith('fair')) return 'partly'
  const code = symbol.includes('thunder') ? 95 : /snow|sleet/.test(symbol) ? 71 :
    symbol.includes('rain') ? 61 : symbol.includes('fog') ? 45 : 0
  return condition(code,cover)
}

export type City = {name:string; region:string; point:[number,number]; zone?:string}
export async function lookup(query:string | [number,number], signal:AbortSignal) {
  if (typeof query === 'string') {
    const url = new URL('https://geocoding-api.open-meteo.com/v1/search')
    url.search = new URLSearchParams({name:query,count:'6',language:'en'}).toString()
    const response = await fetch(url,{signal,redirect:'error'})
    if (!response.ok) throw new Error(String(response.status))
    const {results=[]} = await response.json() as {results?:Array<{name:string;admin1?:string;country:string;latitude:number;longitude:number;timezone?:string}>}
    return {cities: results.filter(r=>Number.isFinite(r.latitude)&&Number.isFinite(r.longitude)).map((r):City=>({
      name:r.name, region:[r.admin1,r.country].filter(Boolean).join(', '), zone:r.timezone,
      point:[Math.round(r.latitude*10)/10,Math.round(r.longitude*10)/10]
    }))}
  }
  const url = new URL('https://air-quality-api.open-meteo.com/v1/air-quality')
  url.search = new URLSearchParams({latitude:String(query[0]),longitude:String(query[1]),current:'us_aqi,pm2_5'}).toString()
  const response = await fetch(url,{signal,redirect:'error'})
  if (!response.ok) throw new Error(String(response.status))
  const {current} = await response.json() as {current:Record<string,number>}
  if (![current.us_aqi,current.pm2_5].every(Number.isFinite)) throw new Error('Missing air data')
  return {aqi:Math.round(current.us_aqi), pm:current.pm2_5}
}
