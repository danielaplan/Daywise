export type Sky = 'clear' | 'partly' | 'cloudy' | 'rain' | 'snow' | 'fog' | 'storm'
function condition(code: number, cover: number): Sky {
  if (code >= 95) return 'storm'
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow'
  if (code >= 51) return 'rain'
  if (code >= 45) return 'fog'
  if (code === 3 || cover >= 80) return 'cloudy'
  return code === 2 || cover >= 30 ? 'partly' : 'clear'
}

export async function fetchWeather(lat: number, lon: number, signal: AbortSignal) {
  const url = new URL('https://api.open-meteo.com/v1/forecast')
  url.search = new URLSearchParams({
    latitude: lat.toFixed(1), longitude: lon.toFixed(1),
    current: 'temperature_2m,weather_code,cloud_cover,wind_speed_10m,relative_humidity_2m,is_day'
  }).toString()
  const response = await fetch(url, {signal, redirect:'error'})
  if (response.status === 429) throw new Error('Open-Meteo request limit reached.')
  if (!response.ok) throw new Error('Open-Meteo unavailable.')
  const {current:c} = await response.json()
  if (![c.temperature_2m,c.weather_code,c.cloud_cover,c.wind_speed_10m,c.relative_humidity_2m,c.is_day].every(Number.isFinite)) throw new Error('Incomplete weather')
  const sky = condition(c.weather_code,c.cloud_cover)
  const labels = {clear:c.is_day?'Sunny':'Clear',partly:'Partly cloudy',cloudy:'Cloudy',rain:'Rain',snow:'Snow',fog:'Fog',storm:'Thunderstorms'}
  return {sky, label:labels[sky], temp:Math.round(c.temperature_2m), humidity:c.relative_humidity_2m, wind:Math.round(c.wind_speed_10m)}
}

export async function fetchNorway(lat: number, lon: number, signal: AbortSignal) {
  const url = new URL('https://api.met.no/weatherapi/locationforecast/2.0/compact')
  url.search = new URLSearchParams({lat:lat.toFixed(1), lon:lon.toFixed(1)}).toString()
  const result = await fetch(url,{signal,redirect:'error', headers:{'User-Agent':'Daywise/1.0 (https://github.com/danielaplan/Daywise)'}})
  if (result.status === 429) throw new Error('MET Norway request limit reached.')
  if (!result.ok) throw new Error('MET Norway unavailable.')
  const data = (await result.json()).properties.timeseries[0].data
  const c = data.instant.details
  const symbol = String(data.next_1_hours?.summary?.symbol_code ?? '')
  if (![c.air_temperature,c.wind_speed,c.relative_humidity,c.cloud_area_fraction].every(Number.isFinite)) throw new Error('Incomplete weather')
  const code = symbol.includes('thunder') ? 95 : /snow|sleet/.test(symbol) ? 71 :
    symbol.includes('rain') ? 61 : symbol.includes('fog') ? 45 : 0
  const sky = condition(code,c.cloud_area_fraction)
  const labels = {clear:symbol.endsWith('_day')?'Sunny':'Clear',partly:'Partly cloudy',cloudy:'Cloudy',rain:'Rain',snow:'Snow',fog:'Fog',storm:'Thunderstorms'}
  return {sky,label:labels[sky],temp:Math.round(c.air_temperature),humidity:Math.round(c.relative_humidity),wind:Math.round(c.wind_speed*3.6)}
}

