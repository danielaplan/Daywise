import { useEffect, useState } from 'react'
import { useAppearance } from '../lib/appearance'
import './LivingLandscape.css'

export function landscapePeriod(date: Date, timezone?: string) {
  let hour: number
  try { hour = Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: timezone }).format(date)) }
  catch { hour = date.getHours() }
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
  return <label className="dw-landscape-toggle"><input type="checkbox" checked={enabled} onChange={e => update(e.target.checked)} /> Landscape animation</label>
}
export default function LivingLandscape({ timezone }: { timezone?: string }) {
  const { appearance } = useAppearance()
  const { enabled } = useLandscapeMotion()
  const [period, setPeriod] = useState(() => landscapePeriod(new Date(), timezone))
  const [systemDark, setSystemDark] = useState(() => matchMedia('(prefers-color-scheme: dark)').matches)
  const [reduced, setReduced] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches)
  const [visible, setVisible] = useState(() => !document.hidden)
  useEffect(() => {
    const dark = matchMedia('(prefers-color-scheme: dark)'), motion = matchMedia('(prefers-reduced-motion: reduce)')
    const refresh = () => { setPeriod(landscapePeriod(new Date(), timezone)); setVisible(!document.hidden); setSystemDark(dark.matches); setReduced(motion.matches) }
    refresh()
    const timer = window.setInterval(refresh, 60_000)
    document.addEventListener('visibilitychange', refresh); window.addEventListener('focus', refresh)
    dark.addEventListener('change', refresh); motion.addEventListener('change', refresh)
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', refresh); window.removeEventListener('focus', refresh); dark.removeEventListener('change', refresh); motion.removeEventListener('change', refresh) }
  }, [timezone])
  const theme = appearance === 'dark' || (appearance === 'system' && systemDark) ? 'dark' : 'light'
  const animated = enabled && !reduced && visible
  return <img className="dw-living-landscape" alt="" aria-hidden="true" draggable={false} src={`${import.meta.env.BASE_URL}landscape/${period}-${theme}-${animated ? 'animated' : 'static'}.svg`} />
}
