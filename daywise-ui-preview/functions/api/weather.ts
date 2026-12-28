import { weather } from '../../weather/service.ts'

type Store = Parameters<typeof weather>[1]
declare const caches: { default: NonNullable<Store['edge']> }

export function onRequest({ request, env }: {request:Request; env:{WEATHER_KV?: Store['kv']; WEATHER_QUOTA?: Store['quota']}}) {
  return weather(request,{
    origin:new URL(request.url).origin,
    client:request.headers.get('CF-Connecting-IP') || 'anonymous',
    kv:env.WEATHER_KV,
    quota:env.WEATHER_QUOTA,
    edge:caches.default,
  })
}
