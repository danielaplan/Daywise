import type { Sky } from '../../weather/providers'

type SymbolName = Sky | 'wind' | 'drop' | 'options' | 'sunset' | 'idea'
// Meteocons by Bas Milius, MIT. See public/weather-icons/LICENSE.txt.
const files = {
  clear:'clear-day', partly:'partly-cloudy-day', cloudy:'cloudy', rain:'rain',
  snow:'snow', storm:'thunderstorms', fog:'fog', drop:'humidity', wind:'wind', sunset:'sunset'
}
const shapes = {
  options:'M3 7h3m6 0h9M3 17h9m6 0h3M12 7a3 3 0 1 1-6 0 3 3 0 1 1 6 0M18 17a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  idea:'M9 16c0-3-3-3-3-7a6 6 0 1 1 12 0c0 4-3 4-3 7ZM10 19h4m-3 3h2M1 9h2m18 0h2M3 2l2 2m14 0 2-2'
}
export default function WeatherIcon({name,size=16,night=false}:{name:SymbolName;size?:number;night?:boolean}) {
  if (name==='options' || name==='idea') {
    return <svg className="wx-icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={shapes[name]}/>
    </svg>
  }
  const file = night && name==='clear' ? 'clear-night'
    : night && name==='partly' ? 'partly-cloudy-night' : files[name]
  return <img className="wx-icon wx-symbol" width={size} height={size} alt=""
    src={import.meta.env.BASE_URL+'weather-icons/'+file+'.svg'} />
}
