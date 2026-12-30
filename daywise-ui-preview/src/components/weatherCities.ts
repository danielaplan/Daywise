import type { City } from '../../weather/providers'

// GeoNames cities15000, CC BY 4.0. The browser resolves the closest city locally.
type Row = [string,string,number,number,string]
let index: Promise<Row[]> | undefined
function cities() {
  return index ??= fetch(import.meta.env.BASE_URL+'weather-cities.json')
    .then(async response => {
      if (!response.ok) throw new Error('City index unavailable')
      return await response.json() as Row[]
    }).catch(error=>{ index=undefined; throw error })
}
function city([name,region,lat,lon,zone]:Row):City {
  return {name,region,point:[lat,lon],zone}
}
export async function nearestCity([lat,lon]:[number,number]) {
  const scale=Math.cos(lat*Math.PI/180)
  let best=0.16**2
  let match:Row|undefined
  for (const row of await cities()) {
    const dist=(lat-row[2])**2+((lon-row[3])*scale)**2
    if (dist<best) { best=dist; match=row }
  }
  return match ? city(match).name : undefined
}
export async function localCities(term:string) {
  const normalize=(v:string)=>v.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase()
  const query=normalize(term)
  return (await cities()).filter(row=>normalize(row[0]).startsWith(query)).slice(0,6).map(city)
}
